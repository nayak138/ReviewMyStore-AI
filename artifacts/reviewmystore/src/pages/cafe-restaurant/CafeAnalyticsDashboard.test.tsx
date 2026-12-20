import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { CafeAnalyticsDashboard } from "./CafeAnalyticsDashboard";
import { CafeOffersPage, CafeWifiPage } from "./CafeEngagementPages";
import CafeLocalGames from "./CafeLocalGames";

const mocked = vi.hoisted(() => ({
  useGetCafeRestaurantAnalytics: vi.fn(),
  useUpdateCafeRestaurantAnalyticsSettings: vi.fn(),
  useGetPublicCafeOffers: vi.fn(),
  useGetPublicCafeWifiCredential: vi.fn(),
  recordPublicCafeAnalyticsEvent: vi.fn(),
  toast: vi.fn(),
}));

vi.mock("wouter", () => ({ useParams: () => ({ slug: "saffron-courtyard" }), Link: ({ href, children, ...props }: { href: string; children: React.ReactNode }) => <a href={href} {...props}>{children}</a> }));
vi.mock("@/hooks/use-toast", () => ({ useToast: () => ({ toast: mocked.toast }) }));
vi.mock("@workspace/api-client-react", () => ({
  CafeEngagementKeywordCategory: { PRODUCT_SERVICE: "PRODUCT_SERVICE", EXPERIENCE: "EXPERIENCE" },
  CafeEngagementOfferScheduleType: { IMMEDIATE: "IMMEDIATE", SCHEDULED: "SCHEDULED", ONGOING: "ONGOING" },
  CafeEngagementOfferStatus: { DRAFT: "DRAFT", PUBLISHED: "PUBLISHED", PAUSED: "PAUSED" },
  CafeEngagementManagementInputWifiPasswordAction: { KEEP: "KEEP", SET: "SET", CLEAR: "CLEAR" },
  getGetCafeRestaurantAnalyticsQueryKey: (params: unknown) => ["cafe-analytics", params],
  getGetPublicCafeOffersQueryKey: (slug: string) => ["public-offers", slug],
  getGetPublicCafeWifiCredentialQueryKey: (slug: string) => ["public-wifi", slug],
  getGetPublicCafeEngagementQueryKey: (slug: string) => ["public-engagement", slug],
  getGetPublicCafeReviewSettingsQueryKey: (slug: string) => ["public-reviews", slug],
  getGetCafeEngagementManagementQueryKey: (id: string) => ["management", id],
  useGetCafeRestaurantAnalytics: mocked.useGetCafeRestaurantAnalytics,
  useUpdateCafeRestaurantAnalyticsSettings: mocked.useUpdateCafeRestaurantAnalyticsSettings,
  useGetPublicCafeOffers: mocked.useGetPublicCafeOffers,
  useGetPublicCafeWifiCredential: mocked.useGetPublicCafeWifiCredential,
  useGetPublicCafeEngagement: vi.fn(),
  useGetPublicCafeReviewSettings: vi.fn(),
  useGeneratePublicCafeReviewDraft: vi.fn(),
  useGetCafeEngagementManagement: vi.fn(),
  useUpdateCafeEngagementManagement: vi.fn(),
  recordPublicCafeAnalyticsEvent: mocked.recordPublicCafeAnalyticsEvent,
}));

function renderWithQuery(ui: React.ReactElement) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(<QueryClientProvider client={client}>{ui}</QueryClientProvider>);
}

const partialDashboard = {
  profileId: "profile-1",
  cafeName: "Saffron Courtyard",
  timeZone: "Asia/Kolkata",
  enabled: true,
  retentionDays: 365,
  canManage: true,
  range: { startDate: "2026-12-09", endDate: "2026-12-15", days: 7 },
  coverage: {
    status: "PARTIAL" as const,
    fullDays: 3,
    partialDays: 1,
    uncoveredDays: 3,
    firstCoveredDate: "2026-12-12",
    lastUpdatedAt: "2026-12-15T10:00:00.000Z",
  },
  summary: {
    cafeOpens: 124,
    featureOpens: 86,
    reviewDraftsGenerated: 19,
    googleReviewClicks: 11,
  },
  featureBreakdown: [
    { feature: "menu" as const, label: "Menu", enabled: true, opens: 40 },
    { feature: "surprise_me" as const, label: "Surprise Me", enabled: true, opens: 16 },
    { feature: "wifi" as const, label: "Wi-Fi", enabled: true, opens: 12 },
    { feature: "games" as const, label: "Games", enabled: false, opens: 0 },
    { feature: "google_reviews" as const, label: "Google Reviews", enabled: true, opens: 11 },
    { feature: "offers" as const, label: "Offers & Discounts", enabled: true, opens: 7 },
  ],
  operationalDetails: {
    menuItemViews: 62,
    surpriseResults: 14,
    wifiCopies: 9,
    gameStarts: 4,
    gameCompletes: 2,
    reviewDraftCopies: 8,
    offerDetailViews: 5,
    gamesByType: {
      ticTacToeStarts: 3,
      ticTacToeCompletes: 2,
      memoryMatchStarts: 1,
      memoryMatchCompletes: 0,
    },
  },
  dailySeries: [
    { date: "2026-12-09", coverage: "UNCOVERED" as const, cafeOpens: null, featureOpens: null, googleReviewClicks: null, totalInteractions: null },
    { date: "2026-12-10", coverage: "UNCOVERED" as const, cafeOpens: null, featureOpens: null, googleReviewClicks: null, totalInteractions: null },
    { date: "2026-12-11", coverage: "UNCOVERED" as const, cafeOpens: null, featureOpens: null, googleReviewClicks: null, totalInteractions: null },
    { date: "2026-12-12", coverage: "FULL" as const, cafeOpens: 30, featureOpens: 20, googleReviewClicks: 3, totalInteractions: 60 },
    { date: "2026-12-13", coverage: "FULL" as const, cafeOpens: 34, featureOpens: 22, googleReviewClicks: 2, totalInteractions: 68 },
    { date: "2026-12-14", coverage: "FULL" as const, cafeOpens: 40, featureOpens: 30, googleReviewClicks: 4, totalInteractions: 84 },
    { date: "2026-12-15", coverage: "PARTIAL" as const, cafeOpens: 20, featureOpens: 14, googleReviewClicks: 2, totalInteractions: 42 },
  ],
};

describe("CafeAnalyticsDashboard and event instrumentation", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocked.recordPublicCafeAnalyticsEvent.mockResolvedValue({ accepted: true });
    mocked.useGetCafeRestaurantAnalytics.mockReturnValue({
      data: partialDashboard,
      isLoading: false,
      isError: false,
      refetch: vi.fn(),
    });
    mocked.useUpdateCafeRestaurantAnalyticsSettings.mockReturnValue({
      mutate: vi.fn(),
      isPending: false,
    });
  });

  afterEach(() => cleanup());

  it("renders KPIs, partial coverage semantics, semantic clarifiers, and daily table without turning uncovered days into zero", () => {
    renderWithQuery(<CafeAnalyticsDashboard profileId="profile-1" canManage />);

    expect(screen.getByTestId("value-kpi-cafe-opens").textContent).toBe("124");
    expect(screen.getByTestId("value-kpi-feature-opens").textContent).toBe("86");
    expect(screen.getByTestId("value-kpi-review-drafts").textContent).toBe("19");
    expect(screen.getByTestId("value-kpi-google-review-clicks").textContent).toBe("11");
    expect(screen.getByTestId("row-analytics-feature-surprise_me")).toHaveTextContent("Waiter AI");
    expect(screen.getByText("Waiter AI results")).toBeInTheDocument();
    expect(screen.getByText(/Link clicks, not submitted reviews/i)).toBeTruthy();
    expect(screen.getByText(/Detail views, not redemptions/i)).toBeTruthy();
    expect(screen.getByTestId("banner-cafe-analytics-coverage").getAttribute("data-coverage-status")).toBe("PARTIAL");

    fireEvent.click(screen.getByTestId("button-toggle-analytics-table"));
    const uncoveredRow = screen.getByTestId("row-analytics-day-2026-12-09");
    expect(uncoveredRow.textContent).toContain("Not collected");
    expect(uncoveredRow.textContent).toContain("—");
    const fullRow = screen.getByTestId("row-analytics-day-2026-12-12");
    expect(fullRow.textContent).toContain("Full");
    expect(fullRow.textContent).toContain("30");
  });

  it("enforces read-only VIEW state and shows dashes when entire window is UNCOVERED", () => {
    mocked.useGetCafeRestaurantAnalytics.mockReturnValue({
      data: {
        ...partialDashboard,
        enabled: false,
        canManage: false,
        coverage: {
          status: "UNCOVERED",
          fullDays: 0,
          partialDays: 0,
          uncoveredDays: 7,
          firstCoveredDate: null,
          lastUpdatedAt: null,
        },
        summary: { cafeOpens: 0, featureOpens: 0, reviewDraftsGenerated: 0, googleReviewClicks: 0 },
      },
      isLoading: false,
      isError: false,
      refetch: vi.fn(),
    });

    renderWithQuery(<CafeAnalyticsDashboard profileId="profile-1" canManage={false} />);
    expect(screen.getByTestId("status-cafe-analytics-readonly")).toBeTruthy();
    expect(screen.queryByTestId("button-toggle-cafe-analytics")).toBeNull();
    expect(screen.getByTestId("value-kpi-cafe-opens").textContent).toBe("—");
  });

  it("validates custom date ranges over 90 days on the client", () => {
    renderWithQuery(<CafeAnalyticsDashboard profileId="profile-1" canManage />);
    fireEvent.click(screen.getByTestId("button-analytics-range-custom"));
    fireEvent.change(screen.getByTestId("input-analytics-start-date"), { target: { value: "2026-01-01" } });
    fireEvent.change(screen.getByTestId("input-analytics-end-date"), { target: { value: "2026-06-01" } });
    fireEvent.click(screen.getByTestId("button-apply-analytics-range"));
    expect(screen.getByTestId("error-analytics-range").textContent).toContain("90 days");
  });

  it("fires offer_detail_view only when a guest expands offer details, never on list render", () => {
    mocked.useGetPublicCafeOffers.mockReturnValue({
      data: {
        cafeName: "Saffron Courtyard",
        brandColor: null,
        timeZone: "Asia/Kolkata",
        offers: [
          { id: "offer-1", title: "20% off beverages", summary: "Selected drinks only", terms: "Dine-in only", startsAt: null, endsAt: null },
        ],
      },
      isLoading: false,
      isError: false,
      refetch: vi.fn(),
    });

    render(<CafeOffersPage />);
    expect(mocked.recordPublicCafeAnalyticsEvent).toHaveBeenCalledWith(
      "saffron-courtyard",
      { eventType: "feature_open", dimension: "offers" },
      { keepalive: true },
    );
    expect(mocked.recordPublicCafeAnalyticsEvent).not.toHaveBeenCalledWith(
      "saffron-courtyard",
      { eventType: "offer_detail_view" },
      { keepalive: true },
    );

    fireEvent.click(screen.getByTestId("button-cafe-offer-details-offer-1"));
    expect(screen.getByTestId("panel-cafe-offer-details-offer-1").textContent).toContain("Dine-in only");
    expect(mocked.recordPublicCafeAnalyticsEvent).toHaveBeenCalledWith(
      "saffron-courtyard",
      { eventType: "offer_detail_view" },
      { keepalive: true },
    );
  });

  it("fires wifi_copy only after clipboard copy succeeds, never on clipboard failure", async () => {
    mocked.useGetPublicCafeWifiCredential.mockReturnValue({
      data: { ssid: "Saffron_Guest", networkType: "SECURED", password: "guest-pass" },
      isLoading: false,
      isError: false,
      refetch: vi.fn(),
    });

    const writeText = vi.fn().mockRejectedValueOnce(new Error("denied")).mockResolvedValueOnce(undefined);
    Object.defineProperty(navigator, "clipboard", { configurable: true, value: { writeText } });

    render(<CafeWifiPage />);
    fireEvent.click(screen.getByTestId("button-copy-wifi-primary"));
    await waitFor(() => expect(screen.getByTestId("status-wifi-copy").textContent).toContain("Could not copy automatically"));
    expect(mocked.recordPublicCafeAnalyticsEvent).not.toHaveBeenCalledWith(
      "saffron-courtyard",
      { eventType: "wifi_copy" },
      { keepalive: true },
    );

    fireEvent.click(screen.getByTestId("button-copy-wifi-primary"));
    await waitFor(() => expect(screen.getByTestId("status-wifi-copy").textContent).toBe("Password copied!"));
    expect(mocked.recordPublicCafeAnalyticsEvent).toHaveBeenCalledWith(
      "saffron-courtyard",
      { eventType: "wifi_copy" },
      { keepalive: true },
    );
  });

  it("fires game_start on first move and game_complete on win without firing on intermediate moves", () => {
    const onStart = vi.fn();
    const onComplete = vi.fn();
    render(<CafeLocalGames ticTacToe memoryMatch={false} onGameStart={onStart} onGameComplete={onComplete} />);
    fireEvent.click(screen.getByTestId("button-play-tic-tac-toe"));
    expect(onStart).not.toHaveBeenCalled();
    expect(onComplete).not.toHaveBeenCalled();

    fireEvent.click(screen.getByTestId("button-tic-tac-toe-square-0")); // X
    expect(onStart).toHaveBeenCalledTimes(1);
    expect(onStart).toHaveBeenCalledWith("tic_tac_toe");
    expect(onComplete).not.toHaveBeenCalled();

    fireEvent.click(screen.getByTestId("button-tic-tac-toe-square-3")); // O
    fireEvent.click(screen.getByTestId("button-tic-tac-toe-square-1")); // X
    fireEvent.click(screen.getByTestId("button-tic-tac-toe-square-4")); // O
    expect(onStart).toHaveBeenCalledTimes(1);
    expect(onComplete).not.toHaveBeenCalled();

    fireEvent.click(screen.getByTestId("button-tic-tac-toe-square-2")); // X wins
    expect(onComplete).toHaveBeenCalledTimes(1);
    expect(onComplete).toHaveBeenCalledWith("tic_tac_toe");
  });
});
