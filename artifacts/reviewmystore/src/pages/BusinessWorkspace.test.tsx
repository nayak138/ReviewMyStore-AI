import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import Businesses from "./Businesses";
import Onboarding from "./Onboarding";
import Campaigns from "./Campaigns";
import Feedback from "./Feedback";
import Reviews from "./Reviews";
import Settings from "./Settings";
import { BusinessTabs } from "@/components/business/business-tabs";

const mocks = vi.hoisted(() => {
  const businesses = [
    {
      id: "business-1",
      name: "Northstar Coffee",
      category: "Cafe",
      slug: "northstar-coffee",
      website: null as string | null,
      instagramUrl: null as string | null,
      facebookUrl: null as string | null,
      status: "ACTIVE",
      archivedAt: null,
      createdAt: "2026-01-15T10:00:00.000Z",
      subscriptionPeriod: "MONTHLY",
      subscriptionPlan: "BASIC",
      subscriptionStatus: "ACTIVE",
      subscriptionPriceCents: null,
      subscriptionCurrency: "USD",
      renewalReminderDays: 30,
    },
  ];

  const campaigns = [
    {
      id: "campaign-1",
      businessId: "business-1",
      name: "Summer launch",
      slug: "summer-launch",
      description: "Summer campaign",
      status: "ACTIVE",
      archivedAt: null,
    },
    {
      id: "campaign-2",
      businessId: "business-1",
      name: "Staff picks",
      slug: "staff-picks",
      description: "Staff campaign",
      status: "DRAFT",
      archivedAt: null,
    },
  ];
  const keywords = [
    {
      id: "keyword-1",
      campaignId: "campaign-1",
      label: "Great Selection",
      category: "PRODUCT_SERVICE",
      enabled: true,
      sortOrder: 0,
      createdAt: new Date("2026-01-01"),
      updatedAt: new Date("2026-01-01"),
    },
    {
      id: "keyword-2",
      campaignId: "campaign-1",
      label: "Good Prices",
      category: "PRODUCT_SERVICE",
      enabled: true,
      sortOrder: 1,
      createdAt: new Date("2026-01-02"),
      updatedAt: new Date("2026-01-02"),
    },
    {
      id: "keyword-3",
      campaignId: "campaign-1",
      label: "Helpful Staff",
      category: "EXPERIENCE",
      enabled: true,
      sortOrder: 0,
      createdAt: new Date("2026-01-03"),
      updatedAt: new Date("2026-01-03"),
    },
  ];
  const keywordMutation = {
    mutate: vi.fn(),
    mutateAsync: vi.fn(() => Promise.resolve()),
    isPending: false,
  };
  const accountDataExportMutation = {
    mutate: vi.fn(),
    isPending: false,
    isError: false,
  };
  const accountDeactivationMutation = {
    mutate: vi.fn(),
    isPending: false,
    isError: false,
  };
  const businessUpdateMutation = {
    mutate: vi.fn((_input: unknown) => undefined),
    isPending: false,
  };
  const businessCreateMutation = {
    mutate: vi.fn((_input: unknown) => undefined),
    mutateAsync: vi.fn((_input: unknown) => Promise.resolve()),
    isPending: false,
  };

  return {
    businesses,
    campaigns,
    keywords,
    keywordMutation,
    accountDataExportMutation,
    accountDeactivationMutation,
    businessUpdateMutation,
    businessCreateMutation,
    pendingPlaceDetails: null as {
      placeId: string;
      name: string;
      category: string | null;
      formattedAddress: string | null;
      phone: string | null;
      website: string | null;
      latitude: number | null;
      longitude: number | null;
      rating: number | null;
      userRatingCount: number | null;
      photoName: string | null;
    } | null,
    teamBusinessQueries: [] as string[],
    navigate: vi.fn(),
    mutation: () => ({ mutate: vi.fn(), isPending: false }),
    qrError: null as Error | null,
    qrRefetch: vi.fn(),
    reviewDashboard: {
      connection: { status: "DISCONNECTED", provider: "BNDLE", lastSyncedAt: null, lastError: null },
      locations: [],
      summary: { totalReviews: 0, needsReply: 0, replied: 0 },
    },
  };
});

vi.mock("@clerk/react", () => ({
  useAuth: () => ({ isLoaded: true, isSignedIn: true }),
  useClerk: () => ({ signOut: vi.fn(), openUserProfile: vi.fn() }),
  useUser: () => ({
    user: {
      fullName: "Morgan Lee",
      imageUrl: "",
      primaryEmailAddress: {
        emailAddress: "morgan@example.com",
        verification: { status: "verified" },
      },
    },
  }),
}));

vi.mock("wouter", () => ({
  Link: ({ href, children, ...props }: { href: string; children: React.ReactNode }) => (
    <a href={href} {...props}>
      {children}
    </a>
  ),
  Redirect: ({ to }: { to: string }) => <div data-testid="redirect">{to}</div>,
  useLocation: () => ["/businesses", mocks.navigate],
}));

vi.mock("@/components/business-search", () => ({
  BusinessSearch: ({
    onSelect,
  }: {
    onSelect: (suggestion: {
      placeId: string;
      mainText: string;
      secondaryText: string | null;
      description: string;
    }) => void;
  }) => (
    <button
      type="button"
      onClick={() =>
        onSelect({
          placeId: "google-place-1",
          mainText: "Northstar Coffee",
          secondaryText: "Market Street",
          description: "Northstar Coffee, Market Street",
        })
      }
    >
      Select Northstar Coffee from Google
    </button>
  ),
}));

vi.mock("@workspace/api-client-react", () => ({
  getGetManagedBusinessAccessQueryKey: () => ["managed-business-access"],
  useGetManagedBusinessAccess: () => ({ data: undefined }),
  getGetDashboardSummaryQueryKey: () => ["dashboard-summary"],
  useGetDashboardSummary: () => ({
    data: { needsOnboarding: true },
    isLoading: false,
  }),
  getGetCurrentUserQueryKey: () => ["current-user"],
  useGetCurrentUser: () => ({
    data: {
      user: {
        id: "user-1",
        organizationId: null,
        name: "Morgan Lee",
        email: "morgan@example.com",
        role: "OWNER",
        status: "ACTIVE",
        lastLoginAt: "2026-01-10T10:00:00.000Z",
        createdAt: "2025-12-01T10:00:00.000Z",
      },
      organization: null,
    },
    isLoading: false,
    isError: false,
    refetch: vi.fn(),
  }),
  getGetEmailPreferencesQueryKey: () => ["email-preferences"],
  useGetEmailPreferences: () => ({
    data: { productUpdates: true, releaseAnnouncements: true },
    isLoading: false,
    isError: false,
    refetch: vi.fn(),
  }),
  useUpdateEmailPreferences: mocks.mutation,
  useRequestAccountDataExport: () => mocks.accountDataExportMutation,
  useRequestAccountDeactivation: () => mocks.accountDeactivationMutation,
  useListBusinesses: () => ({ data: { businesses: mocks.businesses }, isLoading: false }),
  getListBusinessTeamQueryKey: (params: unknown) => ["business-team", params],
  useListBusinessTeam: ({ businessId }: { businessId: string }) => {
    mocks.teamBusinessQueries.push(businessId);
    return {
      data: { seatLimit: 5, seatsUsed: 0, members: [], invitations: [] },
      isLoading: false,
      isError: false,
    };
  },
  useCreateTeamInvitation: mocks.mutation,
  useUpdatePendingTeamInvitation: mocks.mutation,
  useResendTeamInvitation: mocks.mutation,
  useRevokeTeamInvitation: mocks.mutation,
  useUpdateTeamMember: mocks.mutation,
  useRemoveTeamMember: mocks.mutation,
  useListCampaigns: () => ({ data: { campaigns: mocks.campaigns }, isLoading: false }),
  useListCampaignTemplates: () => ({ data: { templates: [] }, isLoading: false }),
  useGetCampaignQr: () => ({
    data: mocks.qrError ? undefined : { redirectPath: "/r/summer" },
    isLoading: false,
    isFetching: false,
    isError: Boolean(mocks.qrError),
    error: mocks.qrError,
    refetch: mocks.qrRefetch,
  }),
   useListKeywords: () => ({ data: { keywords: mocks.keywords }, isLoading: false }),
  useGetPlaceDetails: () => ({ data: mocks.pendingPlaceDetails, isLoading: false }),
  useGetReviewDashboard: () => ({ data: mocks.reviewDashboard, isLoading: false }),
  useStartReviewProviderConnection: mocks.mutation,
  useDisconnectReviewProvider: mocks.mutation,
  useSyncReviewProvider: mocks.mutation,
  useGetReviewProviderLocations: () => ({ data: undefined, isLoading: false, isError: false }),
  useSelectReviewProviderLocation: mocks.mutation,
  useListManagedReviews: () => ({ data: { reviews: [] }, isLoading: false }),
  useGenerateManagedReviewDraft: mocks.mutation,
  usePublishManagedReviewReply: mocks.mutation,
  useDeleteManagedReviewReply: mocks.mutation,
  useListPrivateFeedback: () => ({ data: { feedback: [] }, isLoading: false }),
  useUpdatePrivateFeedbackStatus: mocks.mutation,
  useCreateBusiness: () => mocks.businessCreateMutation,
  useUpdateBusiness: () => mocks.businessUpdateMutation,
  useDeleteBusiness: mocks.mutation,
  useArchiveBusiness: mocks.mutation,
  useRestoreBusiness: mocks.mutation,
  useSetBusinessStatus: mocks.mutation,
  useCreateCampaign: mocks.mutation,
  useUpdateCampaign: mocks.mutation,
  useDeleteCampaign: mocks.mutation,
  useArchiveCampaign: mocks.mutation,
  useRestoreCampaign: mocks.mutation,
  useSetCampaignStatus: mocks.mutation,
  useCreateKeyword: mocks.mutation,
  useUpdateKeyword: () => mocks.keywordMutation,
  useDeleteKeyword: mocks.mutation,
  getListBusinessesQueryKey: (params: unknown) => ["businesses", params],
  getGetPlaceDetailsQueryKey: (id: string) => ["place-details", id],
  getListCampaignsQueryKey: (params: unknown) => ["campaigns", params],
  getListCampaignTemplatesQueryKey: () => ["campaign-templates"],
  getListKeywordsQueryKey: (id: string) => ["keywords", id],
  getGetCampaignQrQueryKey: (id: string) => ["campaign-qr", id],
  getGetReviewDashboardQueryKey: () => ["review-dashboard"],
  getGetReviewProviderLocationsQueryKey: () => ["review-provider-locations"],
  getListManagedReviewsQueryKey: (params: unknown) => ["managed-reviews", params],
  getListPrivateFeedbackQueryKey: (params: unknown) => ["private-feedback", params],
  KeywordCategory: { PRODUCT_SERVICE: "PRODUCT_SERVICE", EXPERIENCE: "EXPERIENCE" },
  ReviewResponseStatus: { PENDING: "PENDING", DRAFT: "DRAFT", PUBLISHED: "PUBLISHED" },
  PrivateFeedbackStatus: { NEW: "NEW", VIEWED: "VIEWED", RESOLVED: "RESOLVED" },
}));

afterEach(() => {
  cleanup();
  mocks.businesses.splice(1);
  mocks.navigate.mockClear();
  mocks.qrError = null;
  mocks.qrRefetch.mockReset();
  mocks.businessUpdateMutation.mutate.mockReset();
  mocks.businessCreateMutation.mutate.mockReset();
  mocks.businessCreateMutation.mutateAsync.mockClear();
  mocks.businesses[0].website = null;
  mocks.businesses[0].instagramUrl = null;
  mocks.businesses[0].facebookUrl = null;
  mocks.pendingPlaceDetails = null;
  mocks.keywordMutation.mutate.mockReset();
  mocks.keywordMutation.mutateAsync.mockClear();
  vi.unstubAllGlobals();
  window.history.replaceState({}, "", "/");
});

function renderWithQueryClient(ui: React.ReactNode) {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });

  return render(<QueryClientProvider client={queryClient}>{ui}</QueryClientProvider>);
}

describe("authenticated business workspace", () => {
  it("creates an onboarding business from Google details without owner-uploaded images", async () => {
    const user = userEvent.setup();
    mocks.pendingPlaceDetails = {
      placeId: "google-place-1",
      name: "Northstar Coffee",
      category: "Cafe",
      formattedAddress: "10 Market Street",
      phone: "+1 555 0100",
      website: "https://northstar.example",
      latitude: 37.7,
      longitude: -122.4,
      rating: 4.8,
      userRatingCount: 120,
      photoName: "places/google-place-1/photos/photo-1",
    };
    renderWithQueryClient(<Onboarding />);

    await user.click(screen.getByRole("button", { name: "Select Northstar Coffee from Google" }));
    expect(await screen.findByRole("heading", { name: "Business Details" })).toBeInTheDocument();
    expect(
      document.querySelector(
        'img[src="/api/v1/places/photo?name=places%2Fgoogle-place-1%2Fphotos%2Fphoto-1&maxWidthPx=96"]',
      ),
    ).toBeInTheDocument();
    expect(screen.queryByLabelText(/logo|cover image/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/upload (a )?(logo|cover)/i)).not.toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Create Business" }));
    await waitFor(() => expect(mocks.businessCreateMutation.mutateAsync).toHaveBeenCalled());
    const [{ data: payload }] = mocks.businessCreateMutation.mutateAsync.mock.calls[0];
    expect(payload).not.toHaveProperty("logoUrl");
    expect(payload).not.toHaveProperty("coverImageUrl");
    expect(payload.placeImageUrl).toBe(
      "/api/v1/places/photo?name=places%2Fgoogle-place-1%2Fphotos%2Fphoto-1&maxWidthPx=800",
    );
  });

  it("opens the selected business workspace from its business card", async () => {
    const user = userEvent.setup();
    renderWithQueryClient(<Businesses />);

    await user.click(screen.getByRole("link", { name: "Open Northstar Coffee workspace" }));

    expect(mocks.navigate).toHaveBeenCalledWith("/campaigns?businessId=business-1");
  });

  it("opens the edit details dialog from a business action menu", async () => {
    const user = userEvent.setup();
    renderWithQueryClient(<Businesses />);

    const businessCard = screen.getByRole("link", { name: "Open Northstar Coffee workspace" });
    await user.click(within(businessCard).getByRole("button"));
    await user.click(await screen.findByRole("menuitem", { name: /Edit Details/i }));

    expect(screen.getByRole("dialog", { name: "Edit Business" })).toBeInTheDocument();
    expect(screen.getByDisplayValue("Northstar Coffee")).toBeInTheDocument();
  });

  it("lets owners replace missing links without reusing unsafe legacy values", async () => {
    const user = userEvent.setup();
    const unsafeWebsite = "javascript:alert('legacy')";
    const unsafeInstagram = "https://instagram.com.evil.test/store";
    mocks.businesses[0].website = unsafeWebsite;
    mocks.businesses[0].instagramUrl = unsafeInstagram;
    renderWithQueryClient(<Businesses />);

    expect(
      screen.queryByRole("heading", { name: "Review missing business links" }),
    ).not.toBeInTheDocument();
    const businessCard = screen.getByRole("link", {
      name: "Open Northstar Coffee workspace",
    });
    await user.click(within(businessCard).getByRole("button"));
    await user.click(await screen.findByRole("menuitem", { name: /Edit Details/i }));

    const dialog = screen.getByRole("dialog", { name: "Edit Business" });
    const websiteInput = within(dialog).getByRole("textbox", { name: "Website" });
    const instagramInput = within(dialog).getByRole("textbox", { name: "Instagram" });
    const facebookInput = within(dialog).getByRole("textbox", { name: "Facebook" });
    expect(websiteInput).toHaveValue("");
    expect(instagramInput).toHaveValue("");
    expect(facebookInput).toHaveValue("");
    expect(document.body.textContent).not.toContain(unsafeWebsite);
    expect(document.body.textContent).not.toContain(unsafeInstagram);

    await user.type(websiteInput, "https://northstar.example");
    await user.type(instagramInput, "https://instagram.com/northstar");
    await user.type(facebookInput, "https://facebook.com/northstar");
    await user.click(within(dialog).getByRole("button", { name: "Save Location" }));

    await waitFor(() => expect(mocks.businessUpdateMutation.mutate).toHaveBeenCalled());
    const [{ data: payload }] = mocks.businessUpdateMutation.mutate.mock.calls[0];
    expect(payload.website).toBe("https://northstar.example");
    expect(payload.instagramUrl).toBe("https://instagram.com/northstar");
    expect(payload.facebookUrl).toBe("https://facebook.com/northstar");
    expect(JSON.stringify(payload)).not.toContain(unsafeWebsite);
    expect(JSON.stringify(payload)).not.toContain(unsafeInstagram);
  });

  it("creates a business from Google Places without owner-uploaded image fields", async () => {
    const user = userEvent.setup();
    mocks.pendingPlaceDetails = {
      placeId: "google-place-1",
      name: "Northstar Coffee",
      category: "Cafe",
      formattedAddress: "10 Market Street",
      phone: "+1 555 0100",
      website: "https://northstar.example",
      latitude: 37.7,
      longitude: -122.4,
      rating: 4.8,
      userRatingCount: 120,
      photoName: "places/google-place-1/photos/photo-1",
    };
    renderWithQueryClient(<Businesses />);

    await user.click(screen.getByRole("button", { name: "Add Business" }));
    await user.click(screen.getByRole("button", { name: "Select Northstar Coffee from Google" }));
    const dialog = await screen.findByRole("dialog", { name: "Confirm Business Details" });
    expect(within(dialog).queryByLabelText(/logo|cover image/i)).not.toBeInTheDocument();
    expect(within(dialog).queryByText(/upload (a )?(logo|cover)/i)).not.toBeInTheDocument();

    await user.click(within(dialog).getByRole("button", { name: "Save Location" }));
    await waitFor(() => expect(mocks.businessCreateMutation.mutate).toHaveBeenCalled());
    const [{ data: payload }] = mocks.businessCreateMutation.mutate.mock.calls[0];
    expect(payload).not.toHaveProperty("logoUrl");
    expect(payload).not.toHaveProperty("coverImageUrl");
    expect(payload.placeImageUrl).toBe(
      "/api/v1/places/photo?name=places%2Fgoogle-place-1%2Fphotos%2Fphoto-1&maxWidthPx=800",
    );
  });

  it("saves business edits without logo or cover fields", async () => {
    const user = userEvent.setup();
    renderWithQueryClient(<Businesses />);

    const businessCard = screen.getByRole("link", { name: "Open Northstar Coffee workspace" });
    await user.click(within(businessCard).getByRole("button", { name: "Actions for Northstar Coffee" }));
    await user.click(await screen.findByRole("menuitem", { name: /Edit Details/i }));
    const dialog = screen.getByRole("dialog", { name: "Edit Business" });
    expect(within(dialog).queryByLabelText(/logo|cover image/i)).not.toBeInTheDocument();
    expect(within(dialog).queryByText(/upload (a )?(logo|cover)/i)).not.toBeInTheDocument();

    await user.click(within(dialog).getByRole("button", { name: "Save Location" }));
    await waitFor(() => expect(mocks.businessUpdateMutation.mutate).toHaveBeenCalled());
    const [{ data: payload }] = mocks.businessUpdateMutation.mutate.mock.calls[0];
    expect(payload).not.toHaveProperty("logoUrl");
    expect(payload).not.toHaveProperty("coverImageUrl");
  });

  it("opens team invitations and permissions from the selected business settings", async () => {
    const user = userEvent.setup();
    mocks.teamBusinessQueries.length = 0;
    renderWithQueryClient(<Businesses />);

    const businessCard = screen.getByRole("link", { name: "Open Northstar Coffee workspace" });
    await user.click(within(businessCard).getByRole("button", { name: "Actions for Northstar Coffee" }));
    await user.click(await screen.findByRole("menuitem", { name: "Settings" }));

    const dialog = await screen.findByRole("dialog", { name: "Settings for Northstar Coffee" });
    expect(within(dialog).getByTestId("business-teams-section")).toBeInTheDocument();
    expect(within(dialog).getByTestId("teams-business-name")).toHaveTextContent("Northstar Coffee");
    expect(within(dialog).queryByTestId("teams-business-selector")).not.toBeInTheDocument();
    expect(mocks.teamBusinessQueries).toContain("business-1");
  });

  it("saves per-business subscription settings and shows the creation date", async () => {
    const user = userEvent.setup();
    renderWithQueryClient(<Businesses />);

    const businessCard = screen.getByRole("link", { name: "Open Northstar Coffee workspace" });
    await user.click(within(businessCard).getByRole("button", { name: "Actions for Northstar Coffee" }));
    await user.click(await screen.findByRole("menuitem", { name: "Settings" }));

    const dialog = await screen.findByRole("dialog", { name: "Settings for Northstar Coffee" });
    expect(within(dialog).getByTestId("business-created-date"))
      .toHaveAttribute("datetime", "2026-01-15T10:00:00.000Z");
    expect(within(dialog).getByRole("heading", { name: "Business teams" })).toBeInTheDocument();
    expect(within(dialog).getByRole("combobox", { name: "Renewal reminder" }))
      .toHaveTextContent("30 days before (default)");

    await user.click(within(dialog).getByRole("combobox", { name: "Subscription period" }));
    await user.click(screen.getByRole("option", { name: "Yearly" }));
    await user.click(within(dialog).getByRole("combobox", { name: "Subscription plan" }));
    await user.click(screen.getByRole("option", { name: "Advanced" }));
    await user.click(within(dialog).getByRole("combobox", { name: "Renewal reminder" }));
    await user.click(screen.getByRole("option", { name: "14 days before" }));
    await user.type(within(dialog).getByLabelText("Custom subscription price"), "89.99");
    await user.clear(within(dialog).getByLabelText("Subscription price currency"));
    await user.type(within(dialog).getByLabelText("Subscription price currency"), "inr");
    await user.type(
      within(dialog).getByLabelText("Agency notes for this business"),
      "Quarterly check-in next month",
    );
    await user.click(within(dialog).getByRole("button", { name: "Save settings" }));

    await waitFor(() => {
      expect(mocks.businessUpdateMutation.mutate).toHaveBeenCalledWith({
        id: "business-1",
        data: {
          subscriptionPeriod: "YEARLY",
          subscriptionPlan: "ADVANCED",
          renewalDate: null,
          subscriptionPriceCents: 8_999,
          subscriptionCurrency: "INR",
          renewalReminderDays: 14,
          agencyNotes: "Quarterly check-in next month",
        },
      });
    });
  });

  it("filters businesses from the filter popover", async () => {
    const user = userEvent.setup();
    mocks.businesses.push({
      ...mocks.businesses[0],
      id: "business-2",
      name: "Harbor Books",
      slug: "harbor-books",
      subscriptionStatus: "EXPIRED",
      subscriptionPlan: "PRO",
    });
    renderWithQueryClient(<Businesses />);

    await user.click(screen.getByRole("button", { name: "Business filters" }));
    await user.click(screen.getByRole("combobox", { name: "Subscription status" }));
    await user.click(screen.getByRole("option", { name: "Expired" }));

    expect(screen.getByRole("link", { name: "Open Harbor Books workspace" })).toBeInTheDocument();
    expect(screen.queryByRole("link", { name: "Open Northstar Coffee workspace" })).not.toBeInTheDocument();
  });

  it("keeps the selected business in every workspace tab", () => {
    render(<BusinessTabs businessId="business-1" businessName="Northstar Coffee" active="campaigns" />);

    expect(screen.getByRole("combobox", { name: "Northstar Coffee workspace" })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /Campaigns/ })).toHaveAttribute(
      "href",
      "/campaigns?businessId=business-1&businessName=Northstar%20Coffee",
    );
    expect(screen.getByRole("link", { name: /Review Inbox/ })).toHaveAttribute(
      "href",
      "/reviews?businessId=business-1&businessName=Northstar%20Coffee",
    );
    expect(screen.getByRole("link", { name: /Feedback/ })).toHaveAttribute(
      "href",
      "/feedback?businessId=business-1&businessName=Northstar%20Coffee",
    );
    expect(screen.queryByText("Northstar Coffee")).not.toBeInTheDocument();
  });

  it("makes the selected business header open the businesses page", async () => {
    window.history.pushState({}, "", "/campaigns?businessId=business-1");
    renderWithQueryClient(<Campaigns />);

    expect(await screen.findByRole("link", { name: "Open Northstar Coffee businesses page" })).toHaveAttribute(
      "href",
      "/businesses",
    );
  });

  it("keeps the selected business after refreshing each tab and navigating back and forward", async () => {
    const workspacePages = [
      { path: "/campaigns?businessId=business-1", Page: Campaigns },
      { path: "/reviews?businessId=business-1", Page: Reviews },
      { path: "/feedback?businessId=business-1", Page: Feedback },
    ];

    for (const { path, Page } of workspacePages) {
      window.history.replaceState({}, "", path);
      const firstRender = renderWithQueryClient(<Page />);
      expect(await screen.findByRole("navigation", { name: "Northstar Coffee workspace" })).toBeInTheDocument();
      firstRender.unmount();

      // A refresh remounts the page at the same URL. The workspace must still
      // resolve to the business encoded in the query string.
      const refreshedRender = renderWithQueryClient(<Page />);
      expect(await screen.findByRole("navigation", { name: "Northstar Coffee workspace" })).toBeInTheDocument();
      refreshedRender.unmount();
    }

    window.history.replaceState({}, "", "/campaigns?businessId=business-1");
    window.history.pushState({}, "", "/reviews?businessId=business-1");

    window.history.back();
    await waitFor(() => expect(window.location.pathname).toBe("/campaigns"));
    expect(new URLSearchParams(window.location.search).get("businessId")).toBe("business-1");

    window.history.forward();
    await waitFor(() => expect(window.location.pathname).toBe("/reviews"));
    expect(new URLSearchParams(window.location.search).get("businessId")).toBe("business-1");
  });

  it("exposes campaign management and QR actions for every campaign", async () => {
    const user = userEvent.setup();
    window.history.pushState({}, "", "/campaigns?businessId=business-1");
    renderWithQueryClient(<Campaigns />);

    expect(await screen.findByText("Summer launch")).toBeInTheDocument();
    expect(screen.getAllByText("Northstar Coffee")).toHaveLength(1);
    expect(screen.getAllByRole("button", { name: "Keywords" })).toHaveLength(mocks.campaigns.length);
    const qrButtons = screen.getAllByRole("button", { name: "QR Code" });
    expect(qrButtons).toHaveLength(mocks.campaigns.length);

    await user.click(qrButtons[0]);

    expect(screen.getByRole("dialog", { name: "QR Code — Summer launch" })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /PNG/ })).toHaveAttribute(
      "href",
      "/api/v1/campaigns/campaign-1/qr/download/png",
    );
    expect(screen.getByRole("link", { name: /SVG/ })).toHaveAttribute(
      "href",
      "/api/v1/campaigns/campaign-1/qr/download/svg",
    );
    expect(screen.getByRole("link", { name: /PDF/ })).toHaveAttribute(
      "href",
      "/api/v1/campaigns/campaign-1/qr/download/pdf",
    );
  });

  it("reorders keywords within their category and persists each new position", async () => {
    const user = userEvent.setup();
    window.history.pushState({}, "", "/campaigns?businessId=business-1");
    renderWithQueryClient(<Campaigns />);

    expect(await screen.findByText("Summer launch")).toBeInTheDocument();
    await user.click(screen.getAllByRole("button", { name: "Keywords" })[0]);

    const dialog = await screen.findByRole("dialog", { name: "Keywords — Summer launch" });
    const dataTransfer = {
      effectAllowed: "",
      dropEffect: "",
      setData: vi.fn(),
    };
    fireEvent.dragStart(within(dialog).getByRole("button", { name: "Drag Good Prices to reorder" }), { dataTransfer });
    fireEvent.dragOver(within(dialog).getByRole("button", { name: "Drag Great Selection to reorder" }), { dataTransfer });
    fireEvent.drop(within(dialog).getByRole("button", { name: "Drag Great Selection to reorder" }), { dataTransfer });

    await waitFor(() => expect(mocks.keywordMutation.mutateAsync).toHaveBeenCalledTimes(2));
    expect(mocks.keywordMutation.mutateAsync.mock.calls.map(([input]) => input)).toEqual([
      { id: "keyword-2", data: { sortOrder: 0 } },
      { id: "keyword-1", data: { sortOrder: 1 } },
    ]);
  });

  it("shows a QR download error and lets the owner retry inside the dialog", async () => {
    const user = userEvent.setup();
    const fetchMock = vi.fn().mockResolvedValue({
      ok: false,
      json: async () => ({ message: "The QR file could not be generated. Please try again." }),
    });
    vi.stubGlobal("fetch", fetchMock);
    window.history.pushState({}, "", "/campaigns?businessId=business-1");
    renderWithQueryClient(<Campaigns />);

    await user.click((await screen.findAllByRole("button", { name: "QR Code" }))[0]);
    await user.click(screen.getByRole("link", { name: /PNG/ }));

    expect(await screen.findByRole("alert")).toHaveTextContent(
      "The QR file could not be generated. Please try again.",
    );

    await user.click(screen.getByRole("button", { name: "Try again" }));
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it("keeps the settings page and only the top-level four-item owner sidebar visible", () => {
    renderWithQueryClient(<Settings />);

    expect(screen.queryByTestId("settings-page")).not.toBeInTheDocument();
    expect(screen.queryByTestId("settings-profile-avatar")).not.toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Businesses" })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Insights" })).toHaveAttribute("href", "/insights");
    expect(screen.getByRole("link", { name: "Settings" })).toBeInTheDocument();
    expect(screen.queryByTestId("business-teams-section")).not.toBeInTheDocument();

    const sidebar = screen.getByRole("navigation");
    expect(within(sidebar).getAllByRole("link")).toHaveLength(4);
    expect(within(sidebar).getByRole("link", { name: "Cafe/Restaurant" }))
      .toHaveAttribute("href", "/cafe-restaurant");
    expect(within(sidebar).queryByRole("link", { name: /Campaigns|Review Inbox|Feedback/ })).not.toBeInTheDocument();
    expect(screen.queryByText("Location workspace")).not.toBeInTheDocument();
  });

  it("keeps privacy actions account-scoped and requires explicit deactivation confirmation", async () => {
    const user = userEvent.setup();
    mocks.accountDataExportMutation.mutate.mockClear();
    mocks.accountDeactivationMutation.mutate.mockClear();
    renderWithQueryClient(<Settings />);

    await user.click(screen.getByTestId("settings-export-button"));
    expect(mocks.accountDataExportMutation.mutate).toHaveBeenCalledWith(
      undefined,
      expect.any(Object),
    );

    await user.click(screen.getByTestId("settings-deactivation-button"));
    expect(screen.getByRole("dialog")).toHaveTextContent(
      "does not delete or change business, workspace, team, connection, campaign, or review data",
    );
    const confirmButton = screen.getByTestId("button-confirm-deactivation");
    expect(confirmButton).toBeDisabled();

    await user.type(screen.getByTestId("input-deactivation-confirmation"), "DEACTIVATE");
    expect(confirmButton).toBeEnabled();
    await user.click(confirmButton);

    expect(mocks.accountDeactivationMutation.mutate).toHaveBeenCalledWith(
      { data: { confirmation: "DEACTIVATE" } },
      expect.any(Object),
    );
  });
});