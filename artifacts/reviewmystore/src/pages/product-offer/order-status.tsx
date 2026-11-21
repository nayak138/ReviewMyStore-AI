import { useState } from "react";
import type { ProductOrderStatus } from "@workspace/api-client-react";
import { AlertTriangle, Check, CheckCircle2, Clock, Copy, CreditCard, ExternalLink, Loader2, MailCheck, RefreshCw, XCircle } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { cn } from "@/lib/utils";
import { formatInr } from "./offer-model";
import { reviewUrl } from "@/components/managed-business/form-model";

export const SUCCESS_TEXT =
  "Order confirmed. Your order email includes your campaign link and QR PDF.";

interface OrderStatusPanelProps {
  status: ProductOrderStatus | null;
  loading: boolean;
  loadError: string | null;
  paymentStarted: boolean;
  errorBanner?: string | null;
  lastFailure: string | null;
  checking: boolean;
  resuming: boolean;
  cancelling: boolean;
  onCheck: () => void;
  onResumePayment: () => void;
  onCancelCheckout: () => Promise<boolean>;
  onStartOver: () => void;
}

type Tone = "success" | "pending" | "failed" | "review";

function toneFor(s: ProductOrderStatus): Tone {
  if (s.paymentStatus === "PAID") return "success";
  if (s.paymentStatus === "FAILED") return "failed";
  if (s.paymentStatus === "REFUNDED" || s.paymentStatus === "REVIEW_REQUIRED") return "review";
  return "pending";
}

export function OrderStatusPanel({
  status,
  loading,
  loadError,
  paymentStarted,
  errorBanner,
  lastFailure,
  checking,
  resuming,
  cancelling,
  onCheck,
  onResumePayment,
  onCancelCheckout,
  onStartOver,
}: OrderStatusPanelProps) {
  const [copied, setCopied] = useState(false);
  const [linkCopied, setLinkCopied] = useState(false);
  const [copyError, setCopyError] = useState(false);
  const [cancelOpen, setCancelOpen] = useState(false);
  const [cancelError, setCancelError] = useState<string | null>(null);

  if (!status) {
    return (
      <div className="mx-auto max-w-xl rounded-3xl border border-card-border bg-card p-8" data-testid="panel-order-loading">
        {loadError ? (
          <div role="alert" className="text-center">
            <AlertTriangle className="mx-auto h-8 w-8 text-warning" />
            <p className="mt-3 font-semibold text-foreground">We could not load your order just now.</p>
            <p className="mt-1 text-sm text-muted-foreground">{loadError} If you paid, your payment is safe. Do not pay again.</p>
            <div className="mt-5 flex flex-wrap justify-center gap-2">
              <Button onClick={onCheck} disabled={checking} data-testid="button-retry-status">
                {checking ? <Loader2 className="mr-1.5 h-4 w-4 animate-spin" /> : <RefreshCw className="mr-1.5 h-4 w-4" />} Try again
              </Button>
            </div>
          </div>
        ) : (
          <div className="space-y-3" role="status" aria-label="Loading order">
            <div className="h-6 w-1/2 animate-pulse rounded bg-muted" />
            <div className="h-4 w-3/4 animate-pulse rounded bg-muted" />
            <div className="h-24 w-full animate-pulse rounded-xl bg-muted" />
          </div>
        )}
      </div>
    );
  }

  const tone = toneFor(status);
  const Icon = tone === "success" ? CheckCircle2 : tone === "failed" ? XCircle : tone === "review" ? AlertTriangle : Clock;
  const total = status.amount;
  const link = status.paymentStatus === "PAID" && status.provisioningStatus === "READY" && status.reviewPath
    ? reviewUrl(status.reviewPath) : null;
  const visibleError = cancelError ?? errorBanner ?? loadError;
  const canCancelCheckout = status.paymentStatus === "PENDING" || status.paymentStatus === "FAILED";
  const copyLink = async () => {
    if (!link) return;
    try {
      await navigator.clipboard.writeText(link);
      setLinkCopied(true);
      setCopyError(false);
    } catch {
      setCopyError(true);
    }
  };
  const copyRef = async () => {
    try {
      await navigator.clipboard.writeText(status.id);
      setCopied(true);
      setTimeout(() => setCopied(false), 1600);
    } catch {
      /* clipboard blocked: the reference stays visible to copy by hand */
    }
  };
  const confirmCancelCheckout = async () => {
    setCancelError(null);
    try {
      const cancelled = await onCancelCheckout();
      if (!cancelled) setCancelOpen(false);
    } catch {
      setCancelError("We could not confirm the payment status. Keep this checkout open and check again before paying.");
      setCancelOpen(false);
    }
  };

  return (
    <>
    <div className="mx-auto max-w-2xl overflow-hidden rounded-3xl border border-card-border bg-card shadow-[0_30px_80px_-50px_hsl(var(--primary)/0.45)]" data-testid="panel-order-status">
      <div className="google-spectrum h-1" aria-hidden="true" />
      <div className="p-5 sm:p-7">
        {status.mode === "TEST" && (
          <p className="mb-5 rounded-lg border border-warning/50 bg-warning/15 px-3 py-2 text-xs font-semibold uppercase tracking-[0.14em] text-foreground" data-testid="banner-test-order">
            Test order. No real money was charged.
          </p>
        )}
        <div className="flex items-start gap-4">
          <span
            className={cn(
              "flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl",
              tone === "success" && "bg-success/15 text-success",
              tone === "pending" && "bg-primary/10 text-primary",
              tone === "failed" && "bg-destructive/10 text-destructive",
              tone === "review" && "bg-warning/15 text-warning",
            )}
          >
            <Icon className="h-6 w-6" />
          </span>
          <div className="min-w-0" aria-live="polite">
            <h2 className="font-display text-2xl font-semibold tracking-tight text-foreground sm:text-3xl" data-testid="text-status-heading">
              {tone === "success" ? "Order confirmed" : tone === "failed" ? "Payment not completed" : tone === "review" ? "Our team is checking this order" : "Confirming your payment"}
            </h2>
            <p className="mt-2 text-base text-foreground" data-testid="text-status-message">
              {tone === "success" ? status.message || SUCCESS_TEXT : status.message}
            </p>
            {tone === "failed" && lastFailure && <p className="mt-1 text-sm text-muted-foreground" data-testid="text-last-failure">{lastFailure}</p>}
          </div>
        </div>

        {tone === "success" && (
          <div className="mt-5 flex items-start gap-3 rounded-xl border border-primary/25 bg-primary/5 px-4 py-3" role="note" data-testid="notice-email-folders">
            <MailCheck className="mt-0.5 h-5 w-5 shrink-0 text-primary" aria-hidden="true" />
            <p className="text-sm leading-relaxed text-foreground">
              Check the email address used at checkout. If it is not in your Inbox, look in Spam, Promotions, Updates, or Junk. It may take a few minutes to arrive.
            </p>
          </div>
        )}

        {tone === "success" ? (
          <div className="mt-5 flex items-center justify-between gap-3 rounded-xl border border-border px-4 py-3" data-testid="section-success-reference">
            <div className="min-w-0">
              <p className="text-xs text-muted-foreground">Order reference</p>
              <code className="mt-1 block truncate font-mono text-sm text-foreground" data-testid="text-order-reference">{status.id}</code>
            </div>
            <Button type="button" variant="outline" size="sm" onClick={() => void copyRef()} data-testid="button-copy-reference">
              {copied ? <Check className="mr-1.5 h-3.5 w-3.5" /> : <Copy className="mr-1.5 h-3.5 w-3.5" />}
              {copied ? "Copied" : "Copy"}
            </Button>
          </div>
        ) : (
          <dl className="mt-7 grid gap-px overflow-hidden rounded-2xl border border-border bg-border text-sm sm:grid-cols-2">
            <div className="bg-card p-4">
              <dt className="text-xs uppercase tracking-[0.14em] text-muted-foreground">Product</dt>
              <dd className="mt-1 font-semibold text-foreground" data-testid="text-order-product">{status.productName}</dd>
            </div>
            <div className="bg-card p-4">
              <dt className="text-xs uppercase tracking-[0.14em] text-muted-foreground">Total</dt>
              <dd className="mt-1 font-semibold tabular-nums text-foreground" data-testid="text-order-total">
                {formatInr(total)}
                {status.shippingAmount > 0 && <span className="ml-1 text-xs font-normal text-muted-foreground">incl. {formatInr(status.shippingAmount)} shipping</span>}
              </dd>
            </div>
            <div className="bg-card p-4 sm:col-span-2">
              <dt className="text-xs uppercase tracking-[0.14em] text-muted-foreground">Order reference</dt>
              <dd className="mt-1 flex items-center justify-between gap-3">
                <code className="truncate font-mono text-sm text-foreground" data-testid="text-order-reference">{status.id}</code>
                <Button type="button" variant="outline" size="sm" onClick={() => void copyRef()} data-testid="button-copy-reference">
                  {copied ? <Check className="mr-1.5 h-3.5 w-3.5" /> : <Copy className="mr-1.5 h-3.5 w-3.5" />}
                  {copied ? "Copied" : "Copy"}
                </Button>
              </dd>
            </div>
          </dl>
        )}

        {link && (
          <section className="mt-4 rounded-2xl border border-primary/20 bg-primary/5 p-4" data-testid="panel-review-link">
            <h3 className="font-semibold text-foreground">Your review page</h3>
            <input aria-label="Your review page link" value={link} readOnly
              className="mt-3 w-full rounded-lg border border-border bg-background px-3 py-2 text-xs text-foreground"
              onFocus={event => event.currentTarget.select()} />
            <div className="mt-3 flex flex-wrap gap-2">
              <Button asChild data-testid="link-review-page">
                <a href={link} target="_blank" rel="noreferrer"><ExternalLink className="mr-1.5 h-4 w-4" />Open review page</a>
              </Button>
              <Button variant="outline" onClick={() => void copyLink()} data-testid="button-copy-review-link">
                {linkCopied ? <Check className="mr-1.5 h-4 w-4" /> : <Copy className="mr-1.5 h-4 w-4" />}
                {linkCopied ? "Link copied" : "Copy review link"}
              </Button>
            </div>
            {copyError && <p role="alert" className="mt-2 text-xs text-muted-foreground">Clipboard access is unavailable. Select and copy the link above.</p>}
          </section>
        )}
        <div className="mt-6 flex flex-wrap gap-2">
          {(tone === "pending" || (tone === "success" && status.provisioningStatus !== "READY")) && (
            <Button onClick={onCheck} disabled={checking || loading} variant={paymentStarted ? "default" : "outline"} data-testid="button-check-payment">
              {checking ? <Loader2 className="mr-1.5 h-4 w-4 animate-spin" /> : <RefreshCw className="mr-1.5 h-4 w-4" />}
              {tone === "success" ? "Refresh setup status" : "Check payment status"}
            </Button>
          )}
          {(status.paymentStatus === "PENDING" || tone === "failed") && (
            <Button onClick={onResumePayment} disabled={resuming || checking} variant={paymentStarted && tone === "pending" ? "outline" : "default"} data-testid="button-resume-payment">
              {resuming ? <Loader2 className="mr-1.5 h-4 w-4 animate-spin" /> : <CreditCard className="mr-1.5 h-4 w-4" />}
              {tone === "failed" ? "Try payment again" : paymentStarted ? "Reopen payment window" : "Continue to payment"}
            </Button>
          )}
          {canCancelCheckout && (
            <Button
              type="button"
              variant="ghost"
              onClick={() => {
                setCancelError(null);
                setCancelOpen(true);
              }}
              disabled={checking || resuming || cancelling}
              data-testid="button-cancel-checkout"
            >
              <XCircle className="mr-1.5 h-4 w-4" />
              Cancel checkout
            </Button>
          )}
          {(tone === "success" || tone === "failed") && (
            <Button variant="ghost" onClick={onStartOver} data-testid="button-new-order">Place another order</Button>
          )}
        </div>
        {visibleError && (
          <p className="mt-3 text-sm text-destructive" role="alert" data-testid="text-status-error">{visibleError}</p>
        )}
        {status.paymentStatus === "PAID" && status.provisioningStatus !== "READY" && (
          <p className="mt-3 text-xs text-muted-foreground" data-testid="text-provisioning-pending">
            Payment received. Our team is preparing your setup; this page updates on its own.
          </p>
        )}
        {tone === "pending" && paymentStarted && (
          <p className="mt-3 text-xs text-muted-foreground" data-testid="text-pending-help">
            Some banks take a few minutes to confirm. We check automatically. If money left your account, do not pay again; it will be matched to this order. If you closed the payment window without paying, reopen it: we check first and continue this same order.
          </p>
        )}
      </div>
    </div>
    <AlertDialog open={cancelOpen} onOpenChange={(open) => !cancelling && setCancelOpen(open)}>
      <AlertDialogContent data-testid="dialog-cancel-checkout">
        <AlertDialogHeader>
          <AlertDialogTitle>Cancel this checkout?</AlertDialogTitle>
          <AlertDialogDescription>
            We’ll check the payment status first. If it is still unpaid, we’ll leave this checkout and return to the products. This cannot cancel a payment already submitted to Razorpay or reverse a bank debit. If you paid or your bank app is processing, keep this order open and check its status.
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel disabled={cancelling} data-testid="button-keep-checkout">Keep checkout</AlertDialogCancel>
          <Button
            type="button"
            variant="destructive"
            onClick={() => void confirmCancelCheckout()}
            disabled={cancelling || checking || resuming}
            data-testid="button-confirm-cancel-checkout"
          >
            {cancelling ? <Loader2 className="mr-1.5 h-4 w-4 animate-spin" /> : <XCircle className="mr-1.5 h-4 w-4" />}
            {cancelling ? "Checking status..." : "Cancel checkout"}
          </Button>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
    </>
  );
}
