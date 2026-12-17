import { useCallback, useEffect, useRef, useState } from "react";
import {
  getGetProductOfferQueryKey,
  useCreateProductOrder,
  useGetProductOffer,
  useReadProductOrder,
  useReconcileProductPayment,
  useResumeRecoveredProductOrder,
  useVerifyProductPayment,
  type ProductCheckout,
  type ProductOffer,
  type ProductOrderRecoveryOrder,
  type ProductOrderStatus,
} from "@workspace/api-client-react";
import { AppProviders } from "@/components/app-providers";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { CheckoutDialog } from "./checkout-dialog";
import { OrderStatusPanel } from "./order-status";
import { trackEvent } from "@/lib/analytics";
import { emitCheckoutInitiated } from "./checkout-analytics";
import { emitVerifiedMetaPurchase } from "./meta-purchase";
import {
  apiErrorMessage,
  attemptFor,
  clearAttempt,
  checkoutErrorMessage,
  emptyDraft,
  isNetworkError,
  loadAttempt,
  saveAttempt,
  validateDraft,
  type CheckoutDraft,
  type FieldErrors,
  type ProductId,
  type StoredAttempt,
} from "./offer-model";
import { loadRazorpay } from "./razorpay";
import { OrderRecoveryDialog } from "./order-recovery-dialog";

export type IslandView = "offer" | "status";

export interface OfferIslandProps {
  view: IslandView;
  productId: ProductId;
  initialCatalog?: ProductOffer;
  initialCatalogUpdatedAt?: number;
  checkoutOpen: boolean;
  recoveryOpen: boolean;
  onCheckoutOpenChange: (open: boolean) => void;
  onRecoveryOpenChange: (open: boolean) => void;
  onCatalog: (catalog: ProductOffer | null, failed: boolean) => void;
  onViewChange: (view: IslandView) => void;
}

const POLL_MS = 5000;
const DIALOG_CLOSE_MS = 320;
const POLL_LIMIT = 36;

function Island({
  view,
  productId,
  initialCatalog,
  initialCatalogUpdatedAt,
  checkoutOpen,
  recoveryOpen,
  onCheckoutOpenChange,
  onRecoveryOpenChange,
  onCatalog,
  onViewChange,
}: OfferIslandProps) {
  const catalog = useGetProductOffer({
    query: {
      queryKey: getGetProductOfferQueryKey(),
      retry: 2,
      staleTime: 30_000,
      ...(initialCatalog
        ? {
            initialData: initialCatalog,
            initialDataUpdatedAt: initialCatalogUpdatedAt,
          }
        : {}),
    },
  });
  const create = useCreateProductOrder();
  const read = useReadProductOrder();
  const verify = useVerifyProductPayment();
  const reconcile = useReconcileProductPayment();
  const resumeRecovered = useResumeRecoveredProductOrder();

  const [draft, setDraftState] = useState<CheckoutDraft>(emptyDraft);
  const [errors, setErrors] = useState<FieldErrors>({});
  const [validationSeq, setValidationSeq] = useState(0);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [status, setStatus] = useState<ProductOrderStatus | null>(null);
  const [statusError, setStatusError] = useState<string | null>(null);
  const [lastFailure, setLastFailure] = useState<string | null>(null);
  const [resuming, setResuming] = useState(false);
  const [cancelling, setCancelling] = useState(false);
  const [conflict, setConflict] = useState<StoredAttempt | null>(null);
  const attemptRef = useRef<StoredAttempt | null>(null);
  const busyRef = useRef(false);
  const pollCount = useRef(0);

  const cbRef = useRef({ onCatalog, onViewChange, onCheckoutOpenChange });
  cbRef.current = { onCatalog, onViewChange, onCheckoutOpenChange };

  useEffect(() => {
    if (catalog.data) cbRef.current.onCatalog(catalog.data, false);
    else if (catalog.isError) cbRef.current.onCatalog(null, true);
  }, [catalog.data, catalog.isError]);

  const setDraft = useCallback((updater: (d: CheckoutDraft) => CheckoutDraft) => setDraftState(updater), []);

  const clearFieldError = useCallback((field: string) => {
    setErrors((prev) => {
      if (!(field in prev)) return prev;
      const next = { ...prev };
      delete next[field];
      if (Object.keys(next).length === 0) {
        setSubmitError((current) => (current === "Please fix the highlighted fields." ? null : current));
      }
      return next;
    });
  }, []);

  const persist = (patch: Partial<StoredAttempt>) => {
    if (!attemptRef.current) return;
    attemptRef.current = { ...attemptRef.current, ...patch };
    saveAttempt(attemptRef.current);
  };

  const recordServerStatus = (next: ProductOrderStatus) => {
    setStatus(next);
    const attempt = attemptRef.current;
    if (next.paymentStatus === "PAID" && attempt?.buyerPhone) {
      const scrubbed = { ...attempt, buyerPhone: undefined };
      attemptRef.current = scrubbed;
      saveAttempt(scrubbed);
    }
    if (attempt?.orderId && attempt.orderId === next.id) {
      // Purchase is based only on the server-returned payment status, not the
      // Razorpay callback, checkout dismissal, or provisioning completion.
      emitVerifiedMetaPurchase(next);
    }
    if (
      next.mode !== "LIVE" ||
      next.paymentStatus !== "PAID" ||
      next.provisioningStatus !== "READY" ||
      !attempt?.orderId ||
      attempt.orderId !== next.id ||
      attempt.analyticsReadyTracked
    ) {
      return;
    }

    // Store only a boolean locally; never include order or guest identifiers in analytics.
    attemptRef.current = { ...(attemptRef.current ?? attempt), analyticsReadyTracked: true };
    saveAttempt(attemptRef.current);
    trackEvent("qr_order_ready", { product_id: next.productId });
  };

  /** Close our Radix dialog fully (incl. exit animation, focus trap, body pointer lock) before Razorpay opens. */
  const closeDialogForPayment = () =>
    new Promise<void>((resolve) => {
      cbRef.current.onCheckoutOpenChange(false);
      window.setTimeout(() => {
        if (document.body.style.pointerEvents === "none") document.body.style.pointerEvents = "";
        if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
        resolve();
      }, DIALOG_CLOSE_MS);
    });

  const readFn = useRef(read.mutateAsync);
  readFn.current = read.mutateAsync;
  const reconcileFn = useRef(reconcile.mutateAsync);
  reconcileFn.current = reconcile.mutateAsync;

  const refreshStatus = useCallback(async (useReconcile: boolean): Promise<ProductOrderStatus | null> => {
    const a = attemptRef.current;
    if (!a?.orderId) return null;
    try {
      const fn = useReconcile ? reconcileFn.current : readFn.current;
      const next = await fn({ id: a.orderId, data: { accessToken: a.accessToken } });
      recordServerStatus(next);
      setStatusError(null);
      return next;
    } catch (err) {
      setStatusError(isNetworkError(err) ? "The connection dropped." : apiErrorMessage(err, "Please try again shortly."));
      return null;
    }
  }, []);

  // Restore an order from this tab's session (reload or returning view).
  useEffect(() => {
    if (view !== "status") return;
    if (!attemptRef.current) attemptRef.current = loadAttempt();
    if (!attemptRef.current?.orderId) {
      cbRef.current.onViewChange("offer");
      return;
    }
    pollCount.current = 0;
    void refreshStatus(false);
  }, [view, refreshStatus]);

  // Freshness polling while the payment is still unsettled.
  const paymentUnsettled =
    !!status && (status.paymentStatus === "AUTHORIZED" || (status.paymentStatus === "PENDING" && !!attemptRef.current?.paymentStarted));
  const provisioningUnsettled = !!status && status.paymentStatus === "PAID" && status.provisioningStatus !== "READY";
  const shouldPoll = paymentUnsettled || provisioningUnsettled;
  useEffect(() => {
    if (view !== "status" || !shouldPoll) return;
    const t = window.setInterval(() => {
      pollCount.current += 1;
      if (pollCount.current > POLL_LIMIT) return window.clearInterval(t);
      // Paid orders only need read-only polling to see provisioning recover.
      void refreshStatus(paymentUnsettled && pollCount.current % 4 === 0);
    }, POLL_MS);
    return () => window.clearInterval(t);
  }, [view, shouldPoll, paymentUnsettled, refreshStatus]);

  const openPayment = async (checkout: ProductCheckout) => {
    const a = attemptRef.current!;
    const buyerPhone = a.buyerPhone;
    if (!buyerPhone && !a.recoveryGrant) {
      throw new Error("The buyer’s phone number is missing. Contact support before making this payment.");
    }
    let Razorpay;
    try {
      Razorpay = await loadRazorpay();
    } catch {
      throw new Error("The secure payment window could not load. Check your connection and try again. You have not been charged.");
    }
    persist({ paymentStarted: true, razorpayOrderId: checkout.razorpayOrderId });
    await closeDialogForPayment();
    let paymentResultReceived = false;
    const rzp = new Razorpay({
      key: checkout.keyId,
      amount: checkout.order.amount - checkout.order.shippingAmount,
      currency: checkout.order.currency,
      order_id: checkout.razorpayOrderId,
      name: "5-STAR.AI",
      description: checkout.order.productName,
      ...(checkout.magicCheckout ? { one_click_checkout: true, show_coupons: true } : {}),
      prefill: {
        ...(a.input.buyerEmail || a.legacyBuyerEmail
          ? { email: a.input.buyerEmail ?? a.legacyBuyerEmail }
          : {}),
        ...(buyerPhone ? { contact: buyerPhone } : {}),
      },
      theme: { color: "#2a62de" },
      handler: (res) => {
        paymentResultReceived = true;
        setStatus((s) => s ?? checkout.order);
        cbRef.current.onCheckoutOpenChange(false);
        cbRef.current.onViewChange("status");
        verify
          .mutateAsync({
            id: checkout.order.id,
            data: {
              accessToken: a.accessToken,
              razorpayOrderId: res.razorpay_order_id,
              razorpayPaymentId: res.razorpay_payment_id,
              razorpaySignature: res.razorpay_signature,
            },
          })
          .then(recordServerStatus)
          .catch(() => void refreshStatus(true));
      },
      modal: {
        escape: true,
        confirm_close: true,
        ondismiss: () => {
          cbRef.current.onCheckoutOpenChange(false);
          cbRef.current.onViewChange("status");
          if (!paymentResultReceived && checkout.order.mode === "LIVE") {
            trackEvent("qr_payment_window_cancelled", { product_id: checkout.order.productId });
          }
          void refreshStatus(false);
        },
      },
    });
    rzp.on("payment.failed", (res) => {
      paymentResultReceived = true;
      setLastFailure(res.error?.description ?? "The bank declined the payment.");
    });
    setStatus(checkout.order);
    cbRef.current.onViewChange("status");
    rzp.open();
  };

  const runCheckout = async (attempt: StoredAttempt) => {
    if (busyRef.current) return;
    busyRef.current = true;
    setSubmitting(true);
    setSubmitError(null);
    // Persisted before the request so a retry or reload reuses the IDs. Without
    // storage the buyer could lose access to a paid order, so stop here.
    if (!saveAttempt(attempt)) {
      busyRef.current = false;
      setSubmitting(false);
      setSubmitError(
        "Your browser blocked temporary storage, which we need to keep your order safe if the page reloads. Turn off private browsing or allow site storage, then try again. No order was created.",
      );
      return;
    }
    attemptRef.current = attempt;
    const selectedProduct = catalog.data?.products.find((p) => p.id === attempt.input.productId);
    if (selectedProduct) {
      const discountAmount = catalog.data?.affordabilityOffer?.discountAmount ?? 0;
      const netAmountPaise = discountAmount > 0
        ? Math.max(0, selectedProduct.total - discountAmount)
        : selectedProduct.total;
      emitCheckoutInitiated({
        requestId: attempt.requestId,
        productId: selectedProduct.id,
        productName: selectedProduct.name,
        amountPaise: netAmountPaise,
      });
    }
    try {
      const checkout = await create.mutateAsync({
        data: {
          ...attempt.input,
        ...(attempt.buyerPhone ? { buyerPhone: attempt.buyerPhone } : {}),
          ...(attempt.orderId && attempt.legacyBuyerEmail ? { buyerEmail: attempt.legacyBuyerEmail } : {}),
          requestId: attempt.requestId,
          accessToken: attempt.accessToken,
        },
      });
      persist({ orderId: checkout.order.id });
      recordServerStatus(checkout.order);
      if (checkout.order.paymentStatus !== "PENDING" && checkout.order.paymentStatus !== "FAILED") {
        cbRef.current.onCheckoutOpenChange(false);
        cbRef.current.onViewChange("status");
        return;
      }
      await openPayment(checkout);
    } catch (err) {
      setSubmitError(checkoutErrorMessage(err));
    } finally {
      busyRef.current = false;
      setSubmitting(false);
    }
  };

  const submit = (acceptedTerms: boolean) => {
    if (busyRef.current) return;
    const result = validateDraft(draft);
    const nextErrors = { ...result.errors };
    if (!acceptedTerms) nextErrors.acceptedTerms = "Please accept the terms to continue";
    setErrors(nextErrors);
    if (Object.keys(nextErrors).length || !result.business) {
      setValidationSeq((seq) => seq + 1);
      setSubmitError("Please fix the highlighted fields.");
      return;
    }
    setSubmitError(null);
    const input: StoredAttempt["input"] = {
      productId,
      buyerEmail: result.buyerEmail!,
      business: result.business,
      acceptedTerms: true,
    };
    const existing = attemptRef.current ?? loadAttempt();
    const next = attemptFor(input, existing, result.buyerPhone!);
    if (existing?.orderId && next.requestId !== existing.requestId) {
      setConflict(next);
      return;
    }
    void runCheckout(next);
  };

  const resumePayment = async () => {
    const a = attemptRef.current;
    if (!a?.orderId || busyRef.current) return;
    busyRef.current = true;
    setResuming(true);
    setLastFailure(null);
    try {
      if (a.recoveryGrant) {
        const checkout = await resumeRecovered.mutateAsync({
          id: a.orderId,
          data: { recoveryToken: a.accessToken },
        });
        if (checkout.order.id !== a.orderId) {
          setStatusError("This order changed on our side. Please contact us with your order reference instead of paying again.");
          return;
        }
        recordServerStatus(checkout.order);
        if (checkout.order.paymentStatus === "PENDING" || checkout.order.paymentStatus === "FAILED") {
          await openPayment(checkout);
        }
        return;
      }
      // Reconcile first: a payment may have succeeded after the window closed.
      const latest = await reconcileFn.current({ id: a.orderId!, data: { accessToken: a.accessToken } });
      recordServerStatus(latest);
      if (latest.paymentStatus !== "PENDING" && latest.paymentStatus !== "FAILED") return;
      if (!a.buyerPhone) {
        setStatusError("This saved checkout needs the buyer’s phone number before payment can reopen. Contact support with your order reference; do not pay again.");
        return;
      }
      // Same requestId + accessToken: the server returns the existing order, never a new one.
      const checkout = await create.mutateAsync({
        data: {
          ...a.input,
          buyerPhone: a.buyerPhone,
          ...(a.legacyBuyerEmail ? { buyerEmail: a.legacyBuyerEmail } : {}),
          requestId: a.requestId,
          accessToken: a.accessToken,
        },
      });
      if (checkout.order.id !== a.orderId || (a.razorpayOrderId && checkout.razorpayOrderId !== a.razorpayOrderId)) {
        setStatusError("This order changed on our side. Please contact us with your order reference instead of paying again.");
        return;
      }
      recordServerStatus(checkout.order);
      if (checkout.order.paymentStatus === "PENDING" || checkout.order.paymentStatus === "FAILED") await openPayment(checkout);
    } catch (err) {
      setStatusError(err instanceof Error && !("status" in err) ? err.message : apiErrorMessage(err, "Payment could not restart."));
    } finally {
      busyRef.current = false;
      setResuming(false);
    }
  };

  const startOver = () => {
    clearAttempt();
    attemptRef.current = null;
    setStatus(null);
    setStatusError(null);
    setLastFailure(null);
    setDraftState(emptyDraft());
    setErrors({});
    setSubmitError(null);
    cbRef.current.onViewChange("offer");
  };

  const cancelCheckout = async () => {
    const attempt = attemptRef.current;
    if (!attempt?.orderId || busyRef.current) {
      setStatusError("We could not confirm this order. Keep this checkout open and check its status.");
      return false;
    }
    busyRef.current = true;
    setCancelling(true);
    setStatusError(null);
    try {
      const latest = await reconcileFn.current({
        id: attempt.orderId,
        data: { accessToken: attempt.accessToken },
      });
      recordServerStatus(latest);
      if (latest.paymentStatus !== "PENDING" && latest.paymentStatus !== "FAILED") {
        setStatusError(
          latest.paymentStatus === "AUTHORIZED"
            ? "A payment is still being confirmed. Keep this order open and do not pay again."
            : latest.paymentStatus === "PAID"
              ? "A payment has been confirmed. We kept this order open."
              : "This order needs a status check from support. We kept it open.",
        );
        return false;
      }
      startOver();
      return true;
    } catch (err) {
      setStatusError(
        isNetworkError(err)
          ? "We could not confirm the payment status. Keep this checkout open and check again before paying."
          : apiErrorMessage(err, "We could not confirm the payment status. Keep this checkout open and check again before paying."),
      );
      return false;
    } finally {
      busyRef.current = false;
      setCancelling(false);
    }
  };

  const selectRecoveredOrder = (order: ProductOrderRecoveryOrder): boolean => {
    const input: StoredAttempt["input"] = {
      productId: order.productId,
      buyerEmail: "",
      business: {
        name: "",
        category: "",
        phone: "",
        googlePlaceId: "",
        address: "",
        website: "",
        instagramUrl: "",
        facebookUrl: "",
        whatsappNumber: "",
        latitude: null,
        longitude: null,
        googleRating: null,
        googleReviewCount: null,
      },
      acceptedTerms: true,
    };
    const recoveredAttempt: StoredAttempt = {
      requestId: crypto.randomUUID(),
      accessToken: order.recoveryToken,
      fingerprint: JSON.stringify(input),
      input,
      orderId: order.id,
      recoveryGrant: true,
    };
    if (!saveAttempt(recoveredAttempt)) return false;
    attemptRef.current = recoveredAttempt;
    setStatus(null);
    setStatusError(null);
    setLastFailure(null);
    cbRef.current.onCheckoutOpenChange(false);
    cbRef.current.onViewChange("status");
    return true;
  };

  const product = catalog.data?.products.find((p) => p.id === productId);

  return (
    <>
      {view === "status" && (
        <OrderStatusPanel
          status={status}
          loading={read.isPending}
          loadError={statusError}
          paymentStarted={!!attemptRef.current?.paymentStarted}
          errorBanner={status ? statusError : null}
          lastFailure={lastFailure}
          checking={reconcile.isPending || read.isPending}
          resuming={resuming}
          cancelling={cancelling}
          onCheck={() => void refreshStatus(status?.paymentStatus !== "PAID")}
          onResumePayment={() => void resumePayment()}
          onCancelCheckout={cancelCheckout}
          onStartOver={startOver}
        />
      )}
      {product && view === "offer" && (
        <CheckoutDialog
          open={checkoutOpen}
          onOpenChange={onCheckoutOpenChange}
          product={product}
          affordabilityOffer={catalog.data?.affordabilityOffer}
          draft={draft}
          setDraft={setDraft}
          errors={errors}
          onClearError={clearFieldError}
          validationSeq={validationSeq}
          submitting={submitting}
          submitLabel="Pay Now"
          submitError={submitError}
          checkoutEnabled={!!catalog.data?.checkoutEnabled}
          onSubmit={submit}
        />
      )}
      <OrderRecoveryDialog
        open={recoveryOpen}
        onOpenChange={onRecoveryOpenChange}
        onSelectOrder={selectRecoveredOrder}
      />
      <AlertDialog open={!!conflict} onOpenChange={(o) => !o && setConflict(null)}>
        <AlertDialogContent data-testid="dialog-pending-conflict">
          <AlertDialogHeader>
            <AlertDialogTitle>Start a separate order?</AlertDialogTitle>
            <AlertDialogDescription>
              You already started an order in this tab with different details. If you paid for it, do not continue; check that order first. Continuing creates a new, separate order with the details you just entered.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel
              onClick={() => {
                setConflict(null);
                onCheckoutOpenChange(false);
                onViewChange("status");
              }}
              data-testid="button-view-existing-order"
            >
              View earlier order
            </AlertDialogCancel>
            <AlertDialogAction
              onClick={() => {
                const next = conflict;
                setConflict(null);
                if (next) void runCheckout(next);
              }}
              data-testid="button-confirm-new-order"
            >
              Create new order
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}

export default function OfferIsland(props: OfferIslandProps) {
  return (
    <AppProviders>
      <Island {...props} />
    </AppProviders>
  );
}
