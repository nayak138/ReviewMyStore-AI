import { act, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import OfferIsland from "./offer-island";
import { saveAttempt } from "./offer-model";

const m = vi.hoisted(() => ({
  read: vi.fn(),
  reconcile: vi.fn(),
  create: vi.fn(),
  verify: vi.fn(),
  open: vi.fn(),
  ctor: vi.fn(),
  trackEvent: vi.fn(),
}));

vi.mock("@/lib/analytics", () => ({ trackEvent: m.trackEvent }));
vi.mock("@/components/app-providers", () => ({ AppProviders: ({ children }: { children: React.ReactNode }) => <>{children}</> }));
vi.mock("./checkout-dialog", () => ({ CheckoutDialog: () => null }));
vi.mock("./razorpay", () => ({
  loadRazorpay: async () =>
    function Razorpay(this: unknown, opts: unknown) {
      m.ctor(opts);
      return { open: m.open, on: vi.fn() };
    },
}));
vi.mock("@workspace/api-client-react", () => ({
  getGetProductOfferQueryKey: () => ["offer"],
  useGetProductOffer: () => ({ data: undefined, isError: false }),
  useCreateProductOrder: () => ({ mutateAsync: m.create, isPending: false }),
  useReadProductOrder: () => ({ mutateAsync: m.read, isPending: false }),
  useReconcileProductPayment: () => ({ mutateAsync: m.reconcile, isPending: false }),
  useVerifyProductPayment: () => ({ mutateAsync: m.verify, isPending: false }),
}));

const order = (paymentStatus: string, mode = "TEST", provisioningStatus = "PENDING", id = "po_9") => ({
  id, productId: "QR_PDF", productName: "QR Code PDF", amount: 99900, shippingAmount: 0, currency: "INR", mode,
  paymentStatus, provisioningStatus, fulfilmentStatus: "CONFIGURATION_PENDING", reviewPath: null, message: "Awaiting payment", createdAt: "2025-01-01T00:00:00Z",
});
const attempt = {
  requestId: "req-1", accessToken: "a".repeat(64), fingerprint: "f", orderId: "po_9", razorpayOrderId: "order_ABC", paymentStarted: true,
  input: { productId: "QR_PDF" as const, buyerEmail: "o@s.in", business: { name: "S", category: "C", phone: "+919829012345" }, acceptedTerms: true as const },
};
const props = { view: "status" as const, productId: "QR_PDF" as const, checkoutOpen: false, onCheckoutOpenChange: vi.fn(), onCatalog: vi.fn(), onViewChange: vi.fn() };

describe("cancelled payment recovery", () => {
  beforeEach(() => {
    sessionStorage.clear();
    localStorage.clear();
    (window as Window & { dataLayer?: unknown }).dataLayer = [];
    Object.values(m).forEach((f) => f.mockReset());
    saveAttempt(attempt);
    m.read.mockResolvedValue(order("PENDING"));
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
    expect(m.ctor.mock.calls[0][0]).toMatchObject({ order_id: "order_ABC", prefill: { contact: "+919829012345" } });
    expect(m.ctor.mock.calls[0][0].readonly).toBeUndefined();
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
});
