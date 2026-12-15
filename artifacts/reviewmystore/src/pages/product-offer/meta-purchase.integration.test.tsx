import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import OfferIsland from "./offer-island";
import { saveAttempt } from "./offer-model";

const api = vi.hoisted(() => ({
  read: vi.fn(),
  reconcile: vi.fn(),
  create: vi.fn(),
  verify: vi.fn(),
  resumeRecovery: vi.fn(),
  requestRecovery: vi.fn(),
  verifyRecovery: vi.fn(),
  trackEvent: vi.fn(),
}));

vi.mock("@/lib/analytics", () => ({ trackEvent: api.trackEvent }));
vi.mock("@/components/app-providers", () => ({
  AppProviders: ({ children }: { children: React.ReactNode }) => <>{children}</>,
}));
vi.mock("./checkout-dialog", () => ({ CheckoutDialog: () => null }));
vi.mock("./razorpay", () => ({ loadRazorpay: vi.fn() }));
vi.mock("@workspace/api-client-react", () => ({
  getGetProductOfferQueryKey: () => ["product-offer"],
  useGetProductOffer: () => ({ data: undefined, isError: false }),
  useCreateProductOrder: () => ({ mutateAsync: api.create, isPending: false }),
  useReadProductOrder: () => ({ mutateAsync: api.read, isPending: false }),
  useReconcileProductPayment: () => ({ mutateAsync: api.reconcile, isPending: false }),
  useResumeRecoveredProductOrder: () => ({ mutateAsync: api.resumeRecovery, isPending: false }),
  useRequestProductOrderRecovery: () => ({ mutateAsync: api.requestRecovery, isPending: false }),
  useVerifyProductOrderRecovery: () => ({ mutateAsync: api.verifyRecovery, isPending: false }),
  useVerifyProductPayment: () => ({ mutateAsync: api.verify, isPending: false }),
}));

let fixtureCounter = 0;
let orderId = "";

const paymentOrder = (
  paymentStatus: string,
  mode = "LIVE",
  amount = 123_450,
  productId = "NFC_STANDEE",
) => ({
  id: orderId,
  productId,
  productName: productId === "QR_PDF" ? "Standard QR PDF" : "NFC Standee",
  amount,
  shippingAmount: 0,
  currency: "INR",
  mode,
  paymentStatus,
  provisioningStatus: "PENDING",
  fulfilmentStatus: "CONFIGURATION_PENDING",
  reviewPath: null,
  message: "Mock server-confirmed order status",
  createdAt: "2025-01-01T00:00:00Z",
});

const attempt = {
  requestId: "meta-purchase-integration-request",
  accessToken: "a".repeat(64),
  fingerprint: "test-only-fingerprint",
  orderId: "",
  razorpayOrderId: "razorpay-order-fixture",
  paymentStarted: true,
  input: {
    productId: "NFC_STANDEE" as const,
    buyerEmail: "buyer@example.invalid",
    business: { name: "Fixture", category: "Restaurant", phone: "+910000000000" },
    acceptedTerms: true as const,
  },
};

const props = {
  view: "status" as const,
  productId: "NFC_STANDEE" as const,
  checkoutOpen: false,
  recoveryOpen: false,
  onCheckoutOpenChange: vi.fn(),
  onRecoveryOpenChange: vi.fn(),
  onCatalog: vi.fn(),
  onViewChange: vi.fn(),
};

function purchaseEvents() {
  const layer = (window as Window & { dataLayer?: Array<Record<string, unknown>> }).dataLayer ?? [];
  return layer.filter((item) => item.event === "purchase");
}

describe("isolated Meta Purchase integration", () => {
  beforeEach(() => {
    orderId = `po_meta_purchase_integration_fixture_${++fixtureCounter}`;
    sessionStorage.clear();
    localStorage.clear();
    (window as Window & { dataLayer?: Array<Record<string, unknown>> }).dataLayer = [];
    Object.values(api).forEach((mock) => mock.mockReset());
    saveAttempt({ ...attempt, orderId });
  });

  it("sends one GTM Purchase event from a mocked server-confirmed LIVE PAID response", async () => {
    api.read.mockResolvedValue(paymentOrder("PAID"));

    render(<OfferIsland {...props} />);

    await waitFor(() => expect(purchaseEvents()).toHaveLength(1));
    expect(purchaseEvents()).toEqual([{
      event: "purchase",
      eventModel: {
        value: 1234.5,
        currency: "INR",
        transaction_id: orderId,
        items: [{
          item_id: "NFC_STANDEE",
          item_name: "NFC Standee",
          price: 1234.5,
          quantity: 1,
        }],
      },
    }]);
    expect(api.read).toHaveBeenCalledWith({
      id: orderId,
      data: { accessToken: attempt.accessToken },
    });

    // This is the exact eventModel shape mapped by the existing GTM Meta tag:
    // value, currency, transaction_id, and items.
    const event = purchaseEvents()[0];
    expect(Object.keys(event.eventModel as object).sort()).toEqual([
      "currency",
      "items",
      "transaction_id",
      "value",
    ]);

    // The test has no GTM/Pixel script, fbq function, or live Meta request.
    expect((window as Window & { fbq?: unknown }).fbq).toBeUndefined();
    expect(api.trackEvent).not.toHaveBeenCalledWith("qr_order_ready", expect.anything());
  });

  it.each([
    ["QR_PDF", 79_900],
    ["NFC_STANDEE", 129_900],
  ])("reports the server-confirmed paid amount for %s", async (productId, amount) => {
    api.read.mockResolvedValue(paymentOrder("PAID", "LIVE", amount, productId));
    render(<OfferIsland {...props} />);
    await waitFor(() => expect(purchaseEvents()).toHaveLength(1));
    const event = purchaseEvents()[0].eventModel as { value: number; items: Array<{ price: number; item_id: string }> };
    expect(event.value).toBe(amount / 100);
    expect(event.items[0]).toMatchObject({ item_id: productId, price: amount / 100 });
  });

  it.each([
    ["PENDING", "LIVE"],
    ["FAILED", "LIVE"],
    ["PAID", "TEST"],
  ])("does not enqueue a production Purchase for %s payment in %s mode", async (paymentStatus, mode) => {
    api.read.mockResolvedValue(paymentOrder(paymentStatus, mode));

    render(<OfferIsland {...props} />);

    await waitFor(() => expect(api.read).toHaveBeenCalledOnce());
    expect(purchaseEvents()).toHaveLength(0);
    expect((window as Window & { fbq?: unknown }).fbq).toBeUndefined();
  });

  it("deduplicates repeated server status checks and a status-page remount", async () => {
    api.read.mockResolvedValue(paymentOrder("PAID"));

    const firstRender = render(<OfferIsland {...props} />);
    await waitFor(() => expect(purchaseEvents()).toHaveLength(1));

    await userEvent.click(await screen.findByTestId("button-check-payment"));
    await waitFor(() => expect(api.read).toHaveBeenCalledTimes(2));
    expect(purchaseEvents()).toHaveLength(1);

    firstRender.unmount();
    render(<OfferIsland {...props} />);
    await waitFor(() => expect(api.read).toHaveBeenCalledTimes(3));
    expect(purchaseEvents()).toHaveLength(1);
    expect(localStorage.getItem(`5star.meta-purchase.v1:${orderId}`)).toBe("1");
  });
});
