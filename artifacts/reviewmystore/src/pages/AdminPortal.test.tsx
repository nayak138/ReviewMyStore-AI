import type { ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import AdminPortal from "./AdminPortal";

const mocks = vi.hoisted(() => ({
  updatePricing: vi.fn(),
  pricingOptions: undefined as { mutation?: { onSuccess?: () => void; onError?: () => void } } | undefined,
  portalData: undefined as any,
  portalLoading: false,
  portalError: false,
  portalFetching: false,
  refetchPortal: vi.fn(),
  analyticsData: undefined as any,
  analyticsLoading: false,
  analyticsError: false,
  analyticsFetching: false,
  analyticsParams: undefined as { businessId?: string } | undefined,
  refetchAnalytics: vi.fn(),
}));

vi.mock("@workspace/api-client-react", () => ({
  getGetAdminProductAnalyticsQueryKey: (params?: { businessId?: string }) => ["/api/admin/product-analytics", params],
  getGetAdminPortalQueryKey: () => ["/api/admin/portal"],
  getGetCurrentUserQueryKey: () => ["/api/auth/me"],
  getListAdminDeactivationRequestsQueryKey: () => ["/api/admin/deactivation-requests"],
  getListAdminSharedReviewImportsQueryKey: () => ["/api/admin/shared-review-imports"],
  useGetCurrentUser: () => ({ data: { user: { role: "SUPER_ADMIN" } }, isLoading: false }),
  useGetAdminPortal: () => ({
    data: mocks.portalData,
    isLoading: mocks.portalLoading,
    isError: mocks.portalError,
    isFetching: mocks.portalFetching,
    refetch: mocks.refetchPortal,
  }),
  useGetAdminProductAnalytics: (params?: { businessId?: string }) => {
    mocks.analyticsParams = params;
    return {
      data: mocks.analyticsData,
      isLoading: mocks.analyticsLoading,
      isError: mocks.analyticsError,
      isFetching: mocks.analyticsFetching,
      refetch: mocks.refetchAnalytics,
    };
  },
  useListAdminDeactivationRequests: () => ({ data: { requests: [], pendingCount: 0 }, isLoading: false, refetch: vi.fn() }),
  useListAdminSharedReviewImports: () => ({ data: { attempts: [] }, isLoading: false }),
  useUpdateAdminBusinessUsagePricing: (options?: typeof mocks.pricingOptions) => {
    mocks.pricingOptions = options;
    return { mutate: mocks.updatePricing, isPending: false };
  },
  useCheckAdminSharedReviewImport: () => ({ mutate: vi.fn(), isPending: false }),
  useCreateAdminAgency: () => ({ mutate: vi.fn(), isPending: false }),
  useCreateAdminAgencyInvitation: () => ({ mutate: vi.fn(), isPending: false }),
  useResetAdminPlatformData: () => ({ mutate: vi.fn(), isPending: false }),
  useRevokeAdminAgencyInvitation: () => ({ mutate: vi.fn(), isPending: false }),
  useReviewAdminDeactivationRequest: () => ({ mutate: vi.fn(), isPending: false }),
  useUpdateAdminAgency: () => ({ mutate: vi.fn(), isPending: false }),
}));

function createAdminPortalData() {
  return {
    overview: {
      totalOrganizations: 1,
      totalOwners: 1,
      totalSuperAdmins: 1,
      totalSuspendedOrganizations: 0,
      totalBusinesses: 1,
      pendingInvitations: 0,
    },
    agencies: [],
    businesses: [{
      id: "business-1",
      organizationId: "org-1",
      organizationName: "Northstar Digital",
      organizationSlug: "northstar",
      name: "Juniper House",
      slug: "juniper-house",
      category: "Hospitality",
      ownerName: "Maya Chen",
      ownerEmail: "maya@northstar.example",
      status: "ACTIVE",
      archivedAt: null,
      createdAt: "2026-09-01T00:00:00Z",
      usageBilling: {
        quotedMonthlyBaseAmountCents: 8750,
        currency: "USD",
        highestMultiplier: 2,
        manualInvoiceTotalCents: 17500,
        categories: [{ metric: "SOCIAL_POSTS_MONTHLY", label: "Monthly social posts", used: 75, baseLimit: 50, multiplier: 2 }],
      },
    }],
    usageTierAlerts: [{
      businessId: "business-1",
      businessName: "Juniper House",
      organizationName: "Northstar Digital",
      ownerName: "Maya Chen",
      ownerEmail: "maya@northstar.example",
      category: "Monthly social posts",
      used: 75,
      baseLimit: 50,
      multiplier: 2,
      quotedMonthlyBaseAmountCents: 8750,
      manualInvoiceTotalCents: 17500,
      currency: "USD",
    }],
  };
}

function createProductAnalyticsData() {
  return {
    businesses: [
      { id: "business-1", name: "Juniper House" },
      { id: "business-2", name: "Mirchi Masala" },
    ],
    selectedBusinessId: "business-1",
    summary: {
      businessId: "business-1",
      periodStart: "2026-10-20T00:00:00.000Z",
      periodEnd: "2026-11-18T00:00:00.000Z",
      estimatedQrScans: 120,
      googleClickThroughs: 35,
      reviewsGenerated: 22,
      calls: 8,
      contactsSaved: 4,
      privateFeedback: 3,
    },
    recentFeedback: [{
      id: "feedback-1",
      businessId: "business-1",
      businessName: "Juniper House",
      campaignName: "Front desk QR",
      rating: 2,
      message: "The wait was longer than expected.",
      status: "NEW",
      createdAt: "2026-11-17T14:30:00.000Z",
    }],
  };
}

vi.mock("@clerk/react", () => ({
  useAuth: () => ({ isLoaded: true, isSignedIn: true }),
}));

vi.mock("@/hooks/use-toast", () => ({
  useToast: () => ({ toast: vi.fn() }),
}));

vi.mock("@/components/layout/app-layout", () => ({
  AppLayout: ({ children }: { children: ReactNode }) => <div>{children}</div>,
}));

function renderAdmin() {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const renderTree = () => (
    <QueryClientProvider client={queryClient}>
      <AdminPortal />
    </QueryClientProvider>
  );
  const result = render(renderTree());
  return { rerender: () => result.rerender(renderTree()) };
}

beforeEach(() => {
  mocks.updatePricing.mockClear();
  mocks.pricingOptions = undefined;
  mocks.portalData = createAdminPortalData();
  mocks.portalLoading = false;
  mocks.portalError = false;
  mocks.portalFetching = false;
  mocks.refetchPortal.mockReset();
  mocks.analyticsData = createProductAnalyticsData();
  mocks.analyticsLoading = false;
  mocks.analyticsError = false;
  mocks.analyticsFetching = false;
  mocks.analyticsParams = undefined;
  mocks.refetchAnalytics.mockReset();
});

afterEach(() => cleanup());

describe("AdminPortal usage billing", () => {
  it("shows tier alerts, manual estimates, and saves an edited quote", async () => {
    const user = userEvent.setup();
    renderAdmin();

    await user.click(screen.getByRole("button", { name: /all businesses/i }));

    expect(screen.getByTestId("usage-tier-alerts")).toBeInTheDocument();
    expect(screen.getAllByText("Juniper House").length).toBeGreaterThanOrEqual(2);
    expect(screen.getByText("Maya Chen")).toBeInTheDocument();
    expect(screen.getByText("$175.00")).toBeInTheDocument();

    await user.clear(screen.getByTestId("input-usage-quote-business-1"));
    await user.type(screen.getByTestId("input-usage-quote-business-1"), "100");
    await user.clear(screen.getByTestId("input-usage-currency-business-1"));
    await user.type(screen.getByTestId("input-usage-currency-business-1"), "eur");
    await user.click(screen.getByTestId("button-save-usage-business-1"));

    expect(mocks.updatePricing).toHaveBeenCalledWith({
      businessId: "business-1",
      data: { quotedMonthlyBaseAmountCents: 10000, currency: "EUR" },
    });
  });
});

describe("AdminPortal product business analytics", () => {
  it("shows only the six requested metrics and a compact private feedback list", async () => {
    const user = userEvent.setup();
    renderAdmin();
    await user.click(screen.getByRole("button", { name: "Analytics" }));

    const metricGrid = screen.getByTestId("admin-product-analytics-metrics");
    expect(metricGrid.children).toHaveLength(6);
    expect(within(metricGrid).getByText("Estimated QR scans")).toBeInTheDocument();
    expect(within(metricGrid).getByText("Google click-throughs")).toBeInTheDocument();
    expect(within(metricGrid).getByText("Reviews generated")).toBeInTheDocument();
    expect(within(metricGrid).getByText("Calls")).toBeInTheDocument();
    expect(within(metricGrid).getByText("Contacts saved")).toBeInTheDocument();
    expect(within(metricGrid).getByText("Private feedback")).toBeInTheDocument();
    expect(within(metricGrid).getByText("120")).toBeInTheDocument();
    expect(screen.getByText("The wait was longer than expected.")).toBeInTheDocument();
    expect(screen.getByText("Front desk QR")).toBeInTheDocument();
    expect(screen.getByText("New")).toBeInTheDocument();
  });

  it("requests analytics for the business selected in the dashboard", async () => {
    const user = userEvent.setup();
    renderAdmin();
    await user.click(screen.getByRole("button", { name: "Analytics" }));
    await user.click(screen.getByRole("combobox", { name: "Select product business" }));
    await user.click(screen.getByRole("option", { name: "Mirchi Masala" }));

    expect(mocks.analyticsParams).toEqual({ businessId: "business-2" });
  });
});

describe("AdminPortal overview loading", () => {
  it("keeps the loading state separate from errors and zero totals", () => {
    mocks.portalData = undefined;
    mocks.portalLoading = true;
    renderAdmin();

    expect(screen.getAllByText("—")).toHaveLength(6);
    expect(screen.queryByTestId("status-admin-overview-error")).not.toBeInTheDocument();
    expect(screen.queryByText(/^0$/)).not.toBeInTheDocument();
  });

  it("shows an error and retry action instead of zero totals when the request fails", () => {
    mocks.portalData = undefined;
    mocks.portalError = true;
    renderAdmin();

    expect(screen.getByTestId("status-admin-overview-error")).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Admin dashboard could not be loaded" })).toBeInTheDocument();
    expect(screen.getByTestId("button-retry-admin-overview")).toBeEnabled();
    expect(screen.queryByText(/^0$/)).not.toBeInTheDocument();
  });

  it("refetches the overview and restores it after a successful retry", async () => {
    const user = userEvent.setup();
    mocks.portalData = undefined;
    mocks.portalError = true;
    const { rerender } = renderAdmin();

    await user.click(screen.getByTestId("button-retry-admin-overview"));
    expect(mocks.refetchPortal).toHaveBeenCalledOnce();

    mocks.portalData = createAdminPortalData();
    mocks.portalError = false;
    rerender();

    expect(screen.queryByTestId("status-admin-overview-error")).not.toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: /all businesses/i }));
    expect(screen.getByText("Northstar Digital")).toBeInTheDocument();
    expect(screen.getAllByText("Juniper House").length).toBeGreaterThan(0);
  });

  it("shows genuine zero totals after a successful empty overview response", () => {
    mocks.portalData = {
      ...createAdminPortalData(),
      overview: {
        totalOrganizations: 0,
        totalOwners: 0,
        totalSuperAdmins: 0,
        totalSuspendedOrganizations: 0,
        totalBusinesses: 0,
        pendingInvitations: 0,
      },
      businesses: [],
      usageTierAlerts: [],
    };
    renderAdmin();

    expect(screen.queryByTestId("status-admin-overview-error")).not.toBeInTheDocument();
    expect(screen.getAllByText(/^0$/)).toHaveLength(6);
    expect(screen.getByText("No agencies match your search.")).toBeInTheDocument();
  });
});