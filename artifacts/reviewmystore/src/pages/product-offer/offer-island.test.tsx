import { act, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import OfferIsland from "./offer-island";
import { clearAttempt, saveAttempt, type CheckoutDraft } from "./offer-model";

const m = vi.hoisted(() => ({
  read: vi.fn(),
  reconcile: vi.fn(),
  resumeRecovery: vi.fn(),
  requestRecovery: vi.fn(),
  verifyRecovery: vi.fn(),
  create: vi.fn(),
  verify: vi.fn(),
  open: vi.fn(),
  ctor: vi.fn(),
  trackEvent: vi.fn(),
  catalog: vi.fn(),
}));

vi.mock("@/lib/analytics", () => ({ trackEvent: m.trackEvent }));
vi.mock("@/components/app-providers", () => ({ AppProviders: ({ children }: { children: React.ReactNode }) => <>{children}</> }));
vi.mock("./checkout-dialog", () => ({
  CheckoutDialog: ({ open, setDraft, onSubmit, submitError, submitting }: {
    open: boolean;
    setDraft: (update: (draft: CheckoutDraft) => CheckoutDraft) => void;
    onSubmit: (accepted: boolean) => void;
    submitError: string | null;
    submitting: boolean;
  }) => open ? (
    <div>
      <button onClick={() => setDraft((draft) => ({
        ...draft, buyerEmail: "buyer@example.com", buyerPhone: "+91911112222",
        business: {
          ...draft.business, name: "Fixture shop", category: "Cafe", phone: "+919876543210", googlePlaceId: "place-fixture",
          // Checkout requires a Google listing address and a valid review profile.
          address: "1 Fixture Road, Jaipur", businessCategory: "Other", businessSubcategory: "",
        },
      }))}>Fill fixture details</button>
      <button disabled={submitting} onClick={() => onSubmit(true)}>Submit fixture checkout</button>
      {submitError && <p role="alert">{submitError}</p>}
    </div>
  ) : null,
}));
vi.mock("./razorpay", () => ({
  loadRazorpay: async () =>
    function Razorpay(this: unknown, opts: unknown) {
      m.ctor(opts);
      return { open: m.open, on: vi.fn() };
    },
}));
vi.mock("@workspace/api-client-react", () => ({
  getGetProductOfferQueryKey: () => ["offer"],
  useGetProductOffer: () => m.catalog() ?? { data: undefined, isError: false },
  useCreateProductOrder: () => ({ mutateAsync: m.create, isPending: false }),
  useReadProductOrder: () => ({ mutateAsync: m.read, isPending: false }),
  useReconcileProductPayment: () => ({ mutateAsync: m.reconcile, isPending: false }),
  useResumeRecoveredProductOrder: () => ({ mutateAsync: m.resumeRecovery, isPending: false }),
  useRequestProductOrderRecovery: () => ({ mutateAsync: m.requestRecovery, isPending: false }),
  useVerifyProductOrderRecovery: () => ({ mutateAsync: m.verifyRecovery, isPending: false }),
  useVerifyProductPayment: () => ({ mutateAsync: m.verify, isPending: false }),
}));

const order = (paymentStatus: string, mode = "TEST", provisioningStatus = "PENDING", id = "po_9") => ({
  id, productId: "QR_PDF", productName: "QR Code PDF", amount: 99900, shippingAmount: 0, currency: "INR", mode,
  paymentStatus, provisioningStatus, fulfilmentStatus: "CONFIGURATION_PENDING", reviewPath: null, message: "Awaiting payment", createdAt: "2025-01-01T00:00:00Z",
});
const attempt = {
  requestId: "req-1", accessToken: "a".repeat(64), fingerprint: "f", orderId: "po_9", razorpayOrderId: "order_ABC", paymentStarted: true,
  buyerPhone: "+91911112222",
  input: { productId: "QR_PDF" as const, buyerEmail: "o@s.in", business: { name: "S", category: "C", phone: "+919829012345" }, acceptedTerms: true as const },
};
const props = {
  view: "status" as const,
  productId: "QR_PDF" as const,
  checkoutOpen: false,
  recoveryOpen: false,
  onCheckoutOpenChange: vi.fn(),
  onRecoveryOpenChange: vi.fn(),
  onCatalog: vi.fn(),
  onViewChange: vi.fn(),
};

describe("cancelled payment recovery", () => {
  beforeEach(() => {
    sessionStorage.clear();
    localStorage.clear();
    (window as Window & { dataLayer?: unknown }).dataLayer = [];
    Object.values(m).forEach((f) => f.mockReset());
    saveAttempt(attempt);
    m.read.mockResolvedValue(order("PENDING"));
  });

  it("sends the required buyer email and phone to Razorpay without using the business phone", async () => {
    clearAttempt();
    m.catalog.mockReturnValue({
      data: { checkoutEnabled: true, products: [{ id: "QR_PDF", name: "QR PDF", price: 99900, shipping: 0, total: 99900 }] },
      isError: false,
    });
    m.create.mockResolvedValue({ order: order("PENDING", "LIVE"), keyId: "rzp_live_key", razorpayOrderId: "order_ABC" });
    render(<OfferIsland {...props} view="offer" checkoutOpen />);
    await userEvent.click(screen.getByText("Fill fixture details"));
    await userEvent.click(screen.getByText("Submit fixture checkout"));
    await waitFor(() => expect(m.open).toHaveBeenCalled(), { timeout: 2000 });
    expect(m.create.mock.calls[0][0].data).toMatchObject({
      buyerEmail: "buyer@example.com",
      buyerPhone: "+91911112222",
    });
    expect(m.ctor.mock.calls[0][0]).toMatchObject({
      prefill: { email: "buyer@example.com", contact: "+91911112222" },
    });
    expect(m.ctor.mock.calls[0][0].prefill.contact).not.toBe("+919876543210");
  });

  it("reconciles first, then reopens the SAME order without creating a new one", async () => {
    m.reconcile.mockResolvedValue(order("PENDING"));
    m.create.mockResolvedValue({ order: order("PENDING"), keyId: "rzp_test_x", razorpayOrderId: "order_ABC" });
    render(<OfferIsland {...props} />);
    await userEvent.click(await screen.findByTestId("button-resume-payment"));
    await waitFor(() => expect(m.open).toHaveBeenCalled(), { timeout: 2000 });
    expect(m.reconcile).toHaveBeenCalledBefore(m.create);
    expect(m.create.mock.calls[0][0].data).toMatchObject({ requestId: "req-1", accessToken: "a".repeat(64) });
    expect(m.create.mock.calls[0][0].data.buyerEmail).toBe("o@s.in");
    expect(m.create.mock.calls[0][0].data.buyerPhone).toBe("+91911112222");
    expect(m.ctor.mock.calls[0][0]).toMatchObject({ order_id: "order_ABC", prefill: { email: "o@s.in", contact: "+91911112222" } });
    expect(m.ctor.mock.calls[0][0].readonly).toBeUndefined();
  });

  it("verifies the email before revealing eligible orders and stores only the scoped recovery grant", async () => {
    const onViewChange = vi.fn();
    m.requestRecovery.mockResolvedValue({
      challengeId: "challenge-1",
      message: "If eligible orders match this email, a recovery code will arrive shortly.",
    });
    m.verifyRecovery.mockResolvedValue({
      orders: [{
        id: "po_recovered",
        productId: "QR_PDF",
        productName: "QR Code PDF",
        amount: 99900,
        shippingAmount: 0,
        currency: "INR",
        paymentStatus: "PENDING",
        createdAt: "2026-01-01T00:00:00Z",
        recoveryToken: "c".repeat(64),
      }],
    });
    render(<OfferIsland {...props} view="offer" recoveryOpen onViewChange={onViewChange} />);

    expect(screen.queryByTestId("list-recovered-orders")).not.toBeInTheDocument();
    await userEvent.type(screen.getByTestId("input-recovery-email"), "buyer@example.com");
    await userEvent.click(screen.getByTestId("button-request-recovery-code"));
    expect(await screen.findByTestId("text-recovery-code-sent")).toHaveTextContent("a recovery code will arrive shortly");

    await userEvent.type(screen.getByTestId("input-recovery-code"), "123456");
    await userEvent.click(screen.getByTestId("button-verify-recovery-code"));
    expect(await screen.findByTestId("list-recovered-orders")).toHaveTextContent("QR Code PDF");
    expect(m.verifyRecovery).toHaveBeenCalledWith({ challengeId: "challenge-1", data: { code: "123456" } });

    await userEvent.click(screen.getByTestId("button-recovered-order-po_recovered"));
    expect(onViewChange).toHaveBeenCalledWith("status");
    const saved = JSON.parse(sessionStorage.getItem("5star.productOrderAttempt") ?? "{}");
    expect(saved).toMatchObject({
      orderId: "po_recovered",
      accessToken: "c".repeat(64),
      recoveryGrant: true,
    });
    expect(m.create).not.toHaveBeenCalled();
  });

  it("resumes a recovered order only through the reconciliation endpoint and the existing Razorpay order", async () => {
    const recovered = {
      ...attempt,
      accessToken: "d".repeat(64),
      recoveryGrant: true,
      buyerPhone: undefined,
    };
    saveAttempt(recovered);
    m.read.mockResolvedValue(order("PENDING"));
    m.resumeRecovery.mockResolvedValue({
      order: order("PENDING"),
      keyId: "rzp_test_x",
      razorpayOrderId: "order_ABC",
      magicCheckout: false,
    });
    render(<OfferIsland {...props} />);
    await userEvent.click(await screen.findByTestId("button-resume-payment"));
    await waitFor(() => expect(m.open).toHaveBeenCalled(), { timeout: 2000 });

    expect(m.resumeRecovery).toHaveBeenCalledWith({
      id: "po_9",
      data: { recoveryToken: "d".repeat(64) },
    });
    expect(m.create).not.toHaveBeenCalled();
    expect(m.ctor.mock.calls[0][0]).toMatchObject({
      order_id: "order_ABC",
      prefill: {},
    });
  });

  it("does not reopen checkout when reconcile finds the payment authorized", async () => {
    m.reconcile.mockResolvedValue(order("AUTHORIZED"));
    render(<OfferIsland {...props} />);
    await userEvent.click(await screen.findByTestId("button-resume-payment"));
    await waitFor(() => expect(m.reconcile).toHaveBeenCalled());
    expect(m.create).not.toHaveBeenCalled();
    expect(m.open).not.toHaveBeenCalled();
  });

  it("returns to products and clears the attempt only after reconcile confirms unpaid", async () => {
    m.reconcile.mockResolvedValue(order("PENDING"));
    const onViewChange = vi.fn();
    render(<OfferIsland {...props} onViewChange={onViewChange} />);
    await userEvent.click(await screen.findByTestId("button-cancel-checkout"));
    await userEvent.click(await screen.findByTestId("button-confirm-cancel-checkout"));
    await waitFor(() => expect(onViewChange).toHaveBeenCalledWith("offer"));
    expect(m.reconcile).toHaveBeenCalledOnce();
    expect(sessionStorage.getItem("5star.productOrderAttempt")).toBeNull();
  });

  it("keeps the attempt when reconciliation finds an authorized payment", async () => {
    m.reconcile.mockResolvedValue(order("AUTHORIZED"));
    const onViewChange = vi.fn();
    render(<OfferIsland {...props} onViewChange={onViewChange} />);
    await userEvent.click(await screen.findByTestId("button-cancel-checkout"));
    await userEvent.click(await screen.findByTestId("button-confirm-cancel-checkout"));
    expect(await screen.findByTestId("text-status-error")).toHaveTextContent("payment is still being confirmed");
    expect(onViewChange).not.toHaveBeenCalledWith("offer");
    expect(sessionStorage.getItem("5star.productOrderAttempt")).not.toBeNull();
  });

  it("refuses to pay if the server returns a different Razorpay order", async () => {
    m.reconcile.mockResolvedValue(order("PENDING"));
    m.create.mockResolvedValue({ order: order("PENDING"), keyId: "k", razorpayOrderId: "order_OTHER" });
    render(<OfferIsland {...props} />);
    await userEvent.click(await screen.findByTestId("button-resume-payment"));
    expect(await screen.findByTestId("text-status-error")).toBeInTheDocument();
    expect(m.open).not.toHaveBeenCalled();
  });

  it("tracks only a LIVE payment-window dismissal", async () => {
    m.reconcile.mockResolvedValue(order("PENDING", "LIVE"));
    m.create.mockResolvedValue({ order: order("PENDING", "LIVE"), keyId: "rzp_live_key", razorpayOrderId: "order_ABC" });
    render(<OfferIsland {...props} />);
    await userEvent.click(await screen.findByTestId("button-resume-payment"));
    await waitFor(() => expect(m.open).toHaveBeenCalled(), { timeout: 2000 });

    const options = m.ctor.mock.calls[0][0] as { modal: { ondismiss: () => void } };
    options.modal.ondismiss();
    expect(m.trackEvent).toHaveBeenCalledWith("qr_payment_window_cancelled", { product_id: "QR_PDF" });
    expect(m.trackEvent).toHaveBeenCalledTimes(1);
  });

  it("does not track payment-window dismissal in TEST mode", async () => {
    m.reconcile.mockResolvedValue(order("PENDING", "TEST"));
    m.create.mockResolvedValue({ order: order("PENDING", "TEST"), keyId: "rzp_test_key", razorpayOrderId: "order_ABC" });
    render(<OfferIsland {...props} />);
    await userEvent.click(await screen.findByTestId("button-resume-payment"));
    await waitFor(() => expect(m.open).toHaveBeenCalled(), { timeout: 2000 });

    const options = m.ctor.mock.calls[0][0] as { modal: { ondismiss: () => void } };
    options.modal.ondismiss();
    expect(m.trackEvent).not.toHaveBeenCalled();
  });

  it("sends a Purchase for server-confirmed payment once across refreshes, before provisioning is ready", async () => {
    m.read.mockResolvedValue(order("PAID", "LIVE", "PENDING"));
    const first = render(<OfferIsland {...props} />);
    await waitFor(() => {
      const layer = (window as Window & { dataLayer?: Array<Record<string, unknown>> }).dataLayer ?? [];
      expect(layer.filter((item) => item.event === "purchase")).toHaveLength(1);
    });
    expect(m.trackEvent).not.toHaveBeenCalledWith("qr_order_ready", expect.anything());
    first.unmount();

    render(<OfferIsland {...props} />);
    await waitFor(() => expect(m.read).toHaveBeenCalledTimes(2));
    const layer = (window as Window & { dataLayer?: Array<Record<string, unknown>> }).dataLayer ?? [];
    expect(layer.filter((item) => item.event === "purchase")).toHaveLength(1);
    expect(layer.find((item) => item.event === "purchase")).toMatchObject({
      eventModel: { value: 999, currency: "INR", transaction_id: "po_9" },
    });
  });

  it("emits Purchase only after the payment verification API reports PAID and deduplicates callbacks", async () => {
    const paidOrderId = "paid-callback-order";
    saveAttempt({ ...attempt, orderId: paidOrderId });
    m.read.mockResolvedValue(order("PENDING", "LIVE", "PENDING", paidOrderId));
    m.reconcile.mockResolvedValue(order("PENDING", "LIVE", "PENDING", paidOrderId));
    m.create.mockResolvedValue({ order: order("PENDING", "LIVE", "PENDING", paidOrderId), keyId: "rzp_live_key", razorpayOrderId: "order_ABC" });
    render(<OfferIsland {...props} />);
    await userEvent.click(await screen.findByTestId("button-resume-payment"));
    await waitFor(() => expect(m.open).toHaveBeenCalled(), { timeout: 2000 });

    const options = m.ctor.mock.calls[0][0] as {
      handler: (response: { razorpay_order_id: string; razorpay_payment_id: string; razorpay_signature: string }) => void;
    };
    const callbackResponse = {
      razorpay_order_id: "order_ABC",
      razorpay_payment_id: "pay_fixture",
      razorpay_signature: "signature-fixture",
    };
    m.verify.mockResolvedValueOnce(order("PENDING", "LIVE"));
    await act(async () => { options.handler(callbackResponse); });
    await waitFor(() => expect(m.verify).toHaveBeenCalledTimes(1));
    expect(((window as Window & { dataLayer?: Array<Record<string, unknown>> }).dataLayer ?? [])
      .filter((item) => item.event === "purchase")).toHaveLength(0);

    m.verify.mockResolvedValue(order("PAID", "LIVE", "PENDING", paidOrderId));
    await act(async () => { options.handler(callbackResponse); });
    await waitFor(() => {
      const layer = (window as Window & { dataLayer?: Array<Record<string, unknown>> }).dataLayer ?? [];
      expect(layer.filter((item) => item.event === "purchase")).toHaveLength(1);
    });
    await act(async () => { options.handler(callbackResponse); });
    await waitFor(() => expect(m.verify).toHaveBeenCalledTimes(3));
    expect(((window as Window & { dataLayer?: Array<Record<string, unknown>> }).dataLayer ?? [])
      .filter((item) => item.event === "purchase")).toHaveLength(1);
  });

  it("does not track a TEST ready order", async () => {
    m.read.mockResolvedValue(order("PAID", "TEST", "READY"));
    render(<OfferIsland {...props} />);
    await waitFor(() => expect(m.read).toHaveBeenCalled());
    expect(m.trackEvent).not.toHaveBeenCalled();
  });

  it.each([
    { status: 502, data: { code: "PAYMENT_ORDER_MISMATCH", message: "The payment order could not be confirmed." } },
    { status: 502, data: { code: "PAYMENT_OFFER_MISMATCH", message: "The Razorpay offer could not be confirmed." } },
    { status: 503, data: { code: "PAYMENT_PROVIDER_UNAVAILABLE", message: "Razorpay could not complete this request." } },
  ])("shows the server's $data.code failure and preserves retry identity", async (error) => {
    sessionStorage.clear();
    m.catalog.mockReturnValue({
      data: { checkoutEnabled: true, products: [{ id: "QR_PDF", name: "QR PDF", price: 99900, shipping: 0, total: 99900 }] },
      isError: false,
    });
    m.create.mockRejectedValue(error);
    render(<OfferIsland {...props} view="offer" checkoutOpen />);
    await userEvent.click(screen.getByText("Fill fixture details"));
    await userEvent.click(screen.getByText("Submit fixture checkout"));
    expect(await screen.findByRole("alert")).toHaveTextContent(error.data.message);
    expect(screen.getByRole("alert")).not.toHaveTextContent("could not reach the server");
    if (error.status === 502) expect(screen.getByRole("alert")).toHaveTextContent(error.data.code);
    await userEvent.click(screen.getByText("Submit fixture checkout"));
    await waitFor(() => expect(m.create).toHaveBeenCalledTimes(2));
    expect(m.create.mock.calls[1][0].data).toEqual(m.create.mock.calls[0][0].data);
    expect(m.open).not.toHaveBeenCalled();
    expect(m.verify).not.toHaveBeenCalled();
    expect(m.trackEvent).not.toHaveBeenCalled();
    const layer = (window as Window & { dataLayer?: Array<Record<string, unknown>> }).dataLayer ?? [];
    expect(layer.filter((item) => item.event === "purchase")).toHaveLength(0);
    // Retrying the same attempt (same requestId) emits begin_checkout only once.
    expect(layer.filter((item) => item.event === "begin_checkout")).toHaveLength(1);
  });

  it("does not emit begin_checkout on invalid taps, guards rapid Pay Now taps, and emits discounted values for QR PDF (₹799) and NFC Standee (₹1,299)", async () => {
    clearAttempt();
    let resolveCreate!: (value: unknown) => void;
    m.create.mockImplementation(() => new Promise((resolve) => { resolveCreate = resolve; }));
    m.catalog.mockReturnValue({
      data: {
        checkoutEnabled: true,
        affordabilityOffer: { offerId: "offer_200", discountAmount: 20_000 },
        products: [
          { id: "QR_PDF", name: "QR Code PDF", price: 99900, shipping: 0, total: 99900 },
          { id: "NFC_STANDEE", name: "NFC Standee", price: 149900, shipping: 0, total: 149900 },
        ],
      },
      isError: false,
    });

    const { rerender } = render(<OfferIsland {...props} view="offer" productId="QR_PDF" checkoutOpen />);

    // Submitting with empty invalid fields must not call API or emit begin_checkout.
    await userEvent.click(screen.getByText("Submit fixture checkout"));
    await userEvent.click(screen.getByText("Submit fixture checkout"));
    expect(m.create).not.toHaveBeenCalled();
    expect((window as Window & { dataLayer?: unknown[] }).dataLayer).toEqual([]);

    // Fill valid details and fire rapid double-tap; only 1 order creation & 1 begin_checkout fire.
    await userEvent.click(screen.getByText("Fill fixture details"));
    const submitBtn = screen.getByText("Submit fixture checkout");
    act(() => {
      submitBtn.click();
      submitBtn.click();
    });
    await waitFor(() => expect(m.create).toHaveBeenCalledTimes(1));

    const layerAfterQr = (window as Window & { dataLayer?: Array<Record<string, unknown>> }).dataLayer ?? [];
    expect(layerAfterQr.filter((e) => e.event === "begin_checkout")).toHaveLength(1);
    expect(layerAfterQr[0]).toMatchObject({
      event: "begin_checkout",
      eventModel: {
        value: 799,
        currency: "INR",
        items: [{ item_id: "QR_PDF", item_name: "QR Code PDF", price: 799, quantity: 1 }],
      },
    });
    expect(JSON.stringify(layerAfterQr)).not.toMatch(/buyer@example|911112222|accessToken/i);

    await act(async () => {
      resolveCreate({ order: order("PENDING", "LIVE"), keyId: "rzp_live_key", razorpayOrderId: "order_QR" });
    });
    await waitFor(() => expect(m.open).toHaveBeenCalledTimes(1), { timeout: 2000 });

    // Start a fresh NFC Standee checkout session: confirming the new order emits its own begin_checkout (₹1,299).
    m.create.mockResolvedValueOnce({
      order: { ...order("PENDING", "LIVE", "PENDING", "po_standee"), productId: "NFC_STANDEE", productName: "NFC Standee", amount: 129900 },
      keyId: "rzp_live_key",
      razorpayOrderId: "order_NFC",
    });
    rerender(<OfferIsland {...props} view="offer" productId="NFC_STANDEE" checkoutOpen />);
    await userEvent.click(screen.getByText("Submit fixture checkout"));
    await userEvent.click(await screen.findByTestId("button-confirm-new-order"));
    await waitFor(() => expect(m.create).toHaveBeenCalledTimes(2));

    const layerAfterNfc = (window as Window & { dataLayer?: Array<Record<string, unknown>> }).dataLayer ?? [];
    const beginEvents = layerAfterNfc.filter((e) => e.event === "begin_checkout");
    expect(beginEvents).toHaveLength(2);
    expect(beginEvents[1]).toMatchObject({
      event: "begin_checkout",
      eventModel: {
        value: 1299,
        currency: "INR",
        items: [{ item_id: "NFC_STANDEE", item_name: "NFC Standee", price: 1299, quantity: 1 }],
      },
    });
  });
});
