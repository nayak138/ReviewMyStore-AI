import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { beforeEach, describe, expect, it, vi } from "vitest";
import AdminProductOrders from "./AdminProductOrders";

const m = vi.hoisted(() => ({
  access: { canManageBusinesses: true, canManageStaff: false },
  orders: [] as unknown[],
  listParams: [] as unknown[],
  retry: vi.fn(),
  resend: vi.fn(),
}));

vi.mock("@clerk/react", () => ({ useAuth: () => ({ isLoaded: true, isSignedIn: true }) }));
vi.mock("@/components/layout/app-layout", () => ({ AppLayout: ({ children }: { children: React.ReactNode }) => <div>{children}</div> }));
vi.mock("@/hooks/use-toast", () => ({ useToast: () => ({ toast: vi.fn() }) }));
vi.mock("@workspace/api-client-react", () => ({
  getGetManagedBusinessAccessQueryKey: () => ["access"],
  getListProductOrdersQueryKey: (p?: unknown) => ["orders", p],
  useGetManagedBusinessAccess: () => ({ data: m.access, isLoading: false, isError: false }),
  useListProductOrders: (params: unknown) => {
    m.listParams.push(params);
    return { data: { orders: m.orders, total: m.orders.length, pageSize: 20 }, isLoading: false, isError: false, isFetching: false, refetch: vi.fn() };
  },
  useUpdateProductFulfilment: () => ({ mutate: vi.fn(), isPending: false }),
  useRetryProductProvisioning: () => ({ mutate: m.retry, isPending: false }),
  useResendProductOrderEmail: () => ({ mutate: m.resend, isPending: false }),
}));

const order = {
  id: "po_1", orderReference: "AB234567CDE", productId: "QR_PDF", productName: "QR Code PDF", amount: 99900, shippingAmount: 0, currency: "INR", mode: "LIVE",
  paymentStatus: "PAID", provisioningStatus: "NEEDS_REVIEW", fulfilmentStatus: "CONFIGURATION_PENDING", reviewPath: null, buyerPhone: "+91911112222",
  message: "Needs review", createdAt: "2025-01-01T00:00:00Z", buyerEmail: "owner@sharmasweets.in", paymentEmail: null,
  businessDetails: { name: "Sharma Sweets", category: "Sweet shop", phone: "+919829012345" }, shipping: null,
  personalDataScrubbedAt: null, businessId: null,
  campaignId: null, razorpayOrderId: "order_1", paymentId: "pay_1", issue: "DUPLICATE_GOOGLE_PLACE", fulfilmentNotes: "",
  emailStatus: "DEFERRED", emailSentAt: null, emailErrorCode: null, emailAttempts: 0, emailRecipientOverride: null,
};

const renderPage = () =>
  render(<QueryClientProvider client={new QueryClient()}><AdminProductOrders /></QueryClientProvider>);

describe("AdminProductOrders", () => {
  beforeEach(() => {
    m.access = { canManageBusinesses: true, canManageStaff: false };
    m.orders = [order];
    m.listParams = [];
    m.retry.mockReset();
    m.resend.mockReset();
  });

  it("denies users without managed-business access", () => {
    m.access = { canManageBusinesses: false, canManageStaff: false };
    renderPage();
    expect(screen.getByTestId("status-access-denied")).toBeInTheDocument();
  });

  it("explains that stale unpaid orders are hidden but retained", () => {
    renderPage();
    expect(screen.getByTestId("text-stale-order-policy")).toHaveTextContent(
      "older than 24 hours are hidden from this active list but retained for payment reconciliation",
    );
  });

  it("shows a green product type badge for PDF and standee orders", () => {
    m.orders = [
      order,
      { ...order, id: "po_2", productId: "NFC_STANDEE", productName: "NFC Standee" },
    ];
    renderPage();
    expect(screen.getByTestId("badge-product-type-po_1")).toHaveTextContent("PDF");
    expect(screen.getByTestId("badge-product-type-po_2")).toHaveTextContent("STANDEE");
  });

  it("shows order details and only a safe retry without staff rights", async () => {
    renderPage();
    await userEvent.click(screen.getByTestId("button-toggle-order-po_1"));
    expect(screen.getByTestId("text-buyer-email-po_1")).toHaveTextContent("owner@sharmasweets.in");
    expect(screen.queryByTestId("button-separate-business-po_1")).toBeNull();
    await userEvent.click(screen.getByTestId("button-retry-po_1"));
    expect(m.retry).toHaveBeenCalledWith({ id: "po_1", data: { allowSeparateBusiness: false } });
  });

  it("shows the short reference on order and shipping details and the buyer phone", async () => {
    m.orders = [{
      ...order,
      productId: "NFC_STANDEE",
      shipping: {
        recipient: "Buyer Name",
        phone: "+91933334444",
        line1: "1 Test Road",
        city: "Patiala",
        state: "Punjab",
        postalCode: "147001",
        country: "IN",
      },
    }];
    renderPage();
    await userEvent.click(screen.getByTestId("button-toggle-order-po_1"));
    expect(screen.getByTestId("text-order-reference-po_1")).toHaveTextContent("AB234567CDE");
    expect(screen.getByTestId("text-buyer-phone-po_1")).toHaveTextContent("+91911112222");
    expect(screen.getByTestId("text-shipping-order-reference-po_1")).toHaveTextContent("AB234567CDE");
  });

  it("sends the product filter and search term to the server query", async () => {
    const user = userEvent.setup();
    renderPage();
    await user.click(screen.getByTestId("select-product-filter"));
    await user.click(screen.getByRole("option", { name: "NFC standees" }));
    await waitFor(() => expect(m.listParams.at(-1)).toEqual({ page: 1, productId: "NFC_STANDEE" }));

    await user.type(screen.getByTestId("input-search-orders"), "147001");
    await waitFor(() => expect(m.listParams.at(-1)).toEqual({
      page: 1,
      search: "147001",
      productId: "NFC_STANDEE",
    }));
  });

  it("explains when abandoned checkout details have been removed", async () => {
    m.orders = [{
      ...order,
      paymentStatus: "PENDING",
      provisioningStatus: "PENDING",
      buyerEmail: null,
      businessDetails: null,
      shipping: null,
      paymentId: null,
      personalDataScrubbedAt: "2026-11-10T00:00:00.000Z",
    }];
    renderPage();
    expect(screen.getByText("Checkout details removed")).toBeInTheDocument();
    await userEvent.click(screen.getByTestId("button-toggle-order-po_1"));
    expect(screen.getByText("Personal details were removed after the checkout retention period.")).toBeInTheDocument();
    expect(screen.getByTestId("text-buyer-email-po_1")).toHaveTextContent("Removed by retention policy");
    expect(screen.queryByText("Standee order without shipping details. Contact the buyer.")).toBeNull();
  });

  it("locks fulfilment while a paid order is not provisioned", async () => {
    renderPage();
    await userEvent.click(screen.getByTestId("button-toggle-order-po_1"));
    expect(screen.getByTestId("button-save-fulfilment-po_1")).toBeDisabled();
    expect(screen.getByTestId("text-fulfilment-locked-po_1")).toHaveTextContent("provisioning is READY");
  });

  it("lets the platform team retry a failed campaign email", async () => {
    m.orders = [{
      ...order,
      paymentStatus: "PAID",
      provisioningStatus: "READY",
      emailStatus: "FAILED",
      emailErrorCode: "RESEND_HTTP_403",
      businessId: "business_1",
      campaignId: "campaign_1",
    }];
    renderPage();
    await userEvent.click(screen.getByTestId("button-toggle-order-po_1"));
    expect(screen.getByTestId("text-email-status-po_1")).toHaveTextContent("Failed · RESEND_HTTP_403");
    await userEvent.click(screen.getByTestId("button-retry-email-po_1"));
    expect(m.retry).toHaveBeenCalledWith({ id: "po_1", data: { allowSeparateBusiness: false } });
  });

  it("requires customer confirmation before resending to an alternate order email", async () => {
    m.orders = [{
      ...order,
      paymentStatus: "PAID",
      provisioningStatus: "READY",
      emailStatus: "BOUNCED",
      emailErrorCode: "RESEND_EMAIL_BOUNCED",
      businessId: "business_1",
      campaignId: "campaign_1",
      emailRecipientOverride: "old-address@example.com",
    }];
    renderPage();
    await userEvent.click(screen.getByTestId("button-toggle-order-po_1"));
    expect(screen.getByTestId("text-email-status-po_1")).toHaveTextContent("Bounced");
    const submit = screen.getByTestId("button-resend-order-email-po_1");
    expect(submit).toBeDisabled();
    await userEvent.clear(screen.getByTestId("input-order-email-recipient-po_1"));
    await userEvent.type(screen.getByTestId("input-order-email-recipient-po_1"), "new-address@example.com");
    await userEvent.click(screen.getByTestId("checkbox-customer-email-confirmed-po_1"));
    expect(submit).toBeEnabled();
    await userEvent.click(submit);
    expect(m.resend).toHaveBeenCalledWith({
      id: "po_1",
      data: { recipientEmail: "new-address@example.com", customerConfirmed: true },
    });
  });

  it("requires explicit confirmation for the separate-business override", async () => {
    m.access = { canManageBusinesses: true, canManageStaff: true };
    renderPage();
    await userEvent.click(screen.getByTestId("button-toggle-order-po_1"));
    await userEvent.click(screen.getByTestId("button-separate-business-po_1"));
    expect(m.retry).not.toHaveBeenCalled();
    await userEvent.click(screen.getByTestId("button-confirm-separate-po_1"));
    expect(m.retry).toHaveBeenCalledWith({ id: "po_1", data: { allowSeparateBusiness: true } });
  });
});
