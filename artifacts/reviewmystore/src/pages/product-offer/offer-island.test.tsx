import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import OfferIsland from "./offer-island";
import { saveAttempt } from "./offer-model";

const m = vi.hoisted(() => ({
  read: vi.fn(),
  reconcile: vi.fn(),
  create: vi.fn(),
  open: vi.fn(),
  ctor: vi.fn(),
}));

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
  useVerifyProductPayment: () => ({ mutateAsync: vi.fn(), isPending: false }),
}));

const order = (paymentStatus: string) => ({
  id: "po_9", productId: "QR_PDF", productName: "QR Code PDF", amount: 99900, shippingAmount: 0, currency: "INR", mode: "TEST",
  paymentStatus, provisioningStatus: "PENDING", fulfilmentStatus: "CONFIGURATION_PENDING", reviewPath: null, message: "Awaiting payment", createdAt: "2025-01-01T00:00:00Z",
});
const attempt = {
  requestId: "req-1", accessToken: "a".repeat(64), fingerprint: "f", orderId: "po_9", razorpayOrderId: "order_ABC", paymentStarted: true,
  input: { productId: "QR_PDF" as const, buyerEmail: "o@s.in", business: { name: "S", category: "C", phone: "+919829012345" }, acceptedTerms: true as const },
};
const props = { view: "status" as const, productId: "QR_PDF" as const, checkoutOpen: false, onCheckoutOpenChange: vi.fn(), onCatalog: vi.fn(), onViewChange: vi.fn() };

describe("cancelled payment recovery", () => {
  beforeEach(() => {
    sessionStorage.clear();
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
    expect(m.ctor.mock.calls[0][0]).toMatchObject({ order_id: "order_ABC", readonly: { email: true } });
  });

  it("does not reopen checkout when reconcile finds the payment authorized", async () => {
    m.reconcile.mockResolvedValue(order("AUTHORIZED"));
    render(<OfferIsland {...props} />);
    await userEvent.click(await screen.findByTestId("button-resume-payment"));
    await waitFor(() => expect(m.reconcile).toHaveBeenCalled());
    expect(m.create).not.toHaveBeenCalled();
    expect(m.open).not.toHaveBeenCalled();
  });

  it("refuses to pay if the server returns a different Razorpay order", async () => {
    m.reconcile.mockResolvedValue(order("PENDING"));
    m.create.mockResolvedValue({ order: order("PENDING"), keyId: "k", razorpayOrderId: "order_OTHER" });
    render(<OfferIsland {...props} />);
    await userEvent.click(await screen.findByTestId("button-resume-payment"));
    expect(await screen.findByTestId("text-status-error")).toBeInTheDocument();
    expect(m.open).not.toHaveBeenCalled();
  });
});
