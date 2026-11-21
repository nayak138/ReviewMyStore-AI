import { useState } from "react";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { Route, Router, Switch, useLocation } from "wouter";
import { memoryLocation } from "wouter/memory-location";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import Onboarding from "./Onboarding";
import Campaigns from "./Campaigns";
import ShortRedirect from "./ShortRedirect";
import CustomerReview from "./CustomerReview";

const QR_CODE = "qr-fixture-2026";
const GOOGLE_REVIEW_URL =
  "https://search.google.com/local/writereview?placeid=fixture-place-id";

const mocks = vi.hoisted(() => ({
  business: null as null | Record<string, any>,
  campaign: null as null | Record<string, any>,
  generateRequests: [] as Array<Record<string, any>>,
  redirectCodes: [] as string[],
  navigate: undefined as
    | ((path: string, options?: { replace?: boolean }) => void)
    | undefined,
}));

vi.mock("@clerk/react", () => ({
  useAuth: () => ({ isLoaded: true, isSignedIn: true }),
}));

vi.mock("@workspace/api-client-react", () => {
  const placeDetails = {
    placeId: "fixture-place-id",
    name: "Northstar Coffee",
    category: "Cafe",
    formattedAddress: "10 Market Street",
    phone: null,
    website: null,
    latitude: null,
    longitude: null,
    rating: 4.8,
    userRatingCount: 120,
    photoName: null,
  };

  const noMutation = () => ({
    mutate: vi.fn(),
    mutateAsync: vi.fn().mockResolvedValue(undefined),
    isPending: false,
  });
  const emptyQuery = (key: string) => () => ["qr-review-fixture", key];

  return {
    KeywordCategory: {
      PRODUCT_SERVICE: "PRODUCT_SERVICE",
      EXPERIENCE: "EXPERIENCE",
    },
    ReviewTone: {
      ENTHUSIASTIC: "ENTHUSIASTIC",
      SHORT_DIRECT: "SHORT_DIRECT",
      DETAILED: "DETAILED",
      WARM: "WARM",
    },
    getGetDashboardSummaryQueryKey: emptyQuery("dashboard"),
    getGetPlaceDetailsQueryKey: emptyQuery("place-details"),
    getListBusinessesQueryKey: emptyQuery("businesses"),
    getListCampaignsQueryKey: emptyQuery("campaigns"),
    getListCampaignTemplatesQueryKey: emptyQuery("campaign-templates"),
    getListKeywordsQueryKey: emptyQuery("keywords"),
    getGetCampaignQrQueryKey: emptyQuery("campaign-qr"),
    getGetPublicReviewPageQueryKey: emptyQuery("public-review"),
    useGetDashboardSummary: () => ({
      data: { needsOnboarding: true },
      isLoading: false,
    }),
    useGetPlaceDetails: () => ({ data: placeDetails, isLoading: false }),
    useCreateBusiness: () => ({
      mutateAsync: async ({ data }: { data: Record<string, any> }) => {
        mocks.business = {
          ...data,
          id: "business-fixture",
          organizationId: "organization-fixture",
          defaultLanguage: "en",
          status: "ACTIVE",
          subscriptionPeriod: "MONTHLY",
          subscriptionPlan: "STARTER",
          subscriptionStatus: "ACTIVE",
          subscriptionPriceCents: null,
          subscriptionCurrency: "USD",
          renewalDate: null,
          renewalReminderDays: 30,
          archivedAt: null,
          deletedAt: null,
          createdAt: "2026-10-01T00:00:00.000Z",
          updatedAt: "2026-10-01T00:00:00.000Z",
        };
        return mocks.business;
      },
    }),
    useListBusinesses: () => ({
      data: { businesses: mocks.business ? [mocks.business] : [] },
      isLoading: false,
    }),
    useListCampaigns: () => ({
      data: { campaigns: mocks.campaign ? [mocks.campaign] : [] },
      isLoading: false,
    }),
    useListCampaignTemplates: () => ({ data: { templates: [] } }),
    useListKeywords: () => ({ data: { keywords: [] } }),
    useCreateCampaign: () => ({
      mutateAsync: async ({
        data,
      }: {
        data: { businessId: string; name: string; description?: string | null };
      }) => {
        const slug = data.name
          .toLowerCase()
          .replace(/[^a-z0-9]+/g, "-")
          .replace(/(^-|-$)/g, "");
        mocks.campaign = {
          id: "campaign-fixture",
          businessId: data.businessId,
          name: data.name,
          slug,
          description: data.description ?? null,
          type: "REVIEW",
          status: "ACTIVE",
          archivedAt: null,
          deletedAt: null,
          createdAt: "2026-10-01T00:00:00.000Z",
          updatedAt: "2026-10-01T00:00:00.000Z",
        };
        return mocks.campaign;
      },
      isPending: false,
    }),
    useGetCampaignQr: () => ({
      data: {
        code: QR_CODE,
        redirectPath: `/r/${QR_CODE}`,
        campaignId: mocks.campaign?.id ?? "campaign-fixture",
        campaignName: mocks.campaign?.name ?? "QR welcome campaign",
        businessName: mocks.business?.name ?? "Northstar Coffee",
      },
      isLoading: false,
      isFetching: false,
      isError: false,
      refetch: vi.fn(),
    }),
    useCreateKeyword: noMutation,
    useUpdateKeyword: noMutation,
    useDeleteKeyword: noMutation,
    useUpdateCampaign: noMutation,
    useDeleteCampaign: noMutation,
    useArchiveCampaign: noMutation,
    useRestoreCampaign: noMutation,
    useSetCampaignStatus: noMutation,
    useSubmitPrivateFeedback: noMutation,
    useResolveRedirect: ({ mutation }: { mutation: Record<string, any> }) => ({
      mutate: ({ code }: { code: string }) => {
        mocks.redirectCodes.push(code);
        mutation.onSuccess({
          targetPath: `/review/${mocks.business?.slug}/${mocks.campaign?.slug}`,
        });
      },
      isPending: false,
    }),
    useGetPublicReviewPage: () => ({
      data: {
        business: {
          name: mocks.business?.name ?? "Northstar Coffee",
          category: mocks.business?.category ?? "Cafe",
          address: mocks.business?.address ?? "10 Market Street",
          phone: null,
          website: null,
          instagramUrl: null,
          facebookUrl: null,
          whatsappNumber: null,
          googleRating: 4.8,
          googleReviewCount: 120,
          headerImageUrl: null,
          googleVerified: true,
          defaultLanguage: "en",
        },
        campaign: {
          id: mocks.campaign?.id ?? "campaign-fixture",
          name: mocks.campaign?.name ?? "QR welcome campaign",
        },
        keywords: [],
        googleReviewUrl: GOOGLE_REVIEW_URL,
      },
      isLoading: false,
      isError: false,
    }),
    useGeneratePublicReview: ({
      mutation,
    }: {
      mutation: { onSuccess: (result: Record<string, any>) => void };
    }) => {
      const [failed, setFailed] = useState(false);
      return {
        mutate: (variables: Record<string, any>) => {
          mocks.generateRequests.push(variables);
          if (mocks.generateRequests.length === 1) {
            setFailed(true);
            return;
          }
          setFailed(false);
          mutation.onSuccess({
            reviewText:
              "Northstar Coffee made my morning with friendly service and a great latte.",
            remainingGenerations: 2,
            maxGenerations: 3,
          });
        },
        isPending: false,
        isError: failed,
        error: failed
          ? {
              status: 503,
              data: {
                message:
                  "Review generation is temporarily unavailable. Please try again.",
              },
            }
          : null,
      };
    },
  };
});


vi.mock("@/components/business-search", () => ({
  BusinessSearch: ({
    onSelect,
  }: {
    onSelect: (suggestion: { placeId: string }) => void;
  }) => (
    <button
      type="button"
      onClick={() => onSelect({ placeId: "fixture-place-id" })}
    >
      Use Northstar Coffee fixture
    </button>
  ),
}));

vi.mock("@/components/layout/app-layout", () => ({
  AppLayout: ({
    title,
    children,
  }: {
    title: string;
    children: React.ReactNode;
  }) => (
    <div>
      <h1>{title}</h1>
      {children}
    </div>
  ),
}));

vi.mock("@/hooks/use-toast", () => ({
  useToast: () => ({ toast: vi.fn() }),
}));

vi.mock("@/components/business/business-tabs", () => ({
  BusinessTabs: () => null,
}));

vi.mock("@/lib/review-redirect-navigation", () => ({
  navigateToReviewTarget: (targetPath: string) =>
    mocks.navigate?.(targetPath, { replace: true }),
}));

function BusinessCreatedCheckpoint() {
  const [, setLocation] = useLocation();
  return (
    <main>
      <h1>{mocks.business?.name} is ready</h1>
      <button type="button" onClick={() => setLocation("/campaigns")}>
        Continue to campaign setup
      </button>
    </main>
  );
}

function renderOwnerReviewFixture() {
  const location = memoryLocation({ path: "/onboarding", record: true });
  mocks.navigate = location.navigate;
  const queryClient = new QueryClient({
    defaultOptions: {
      queries: { retry: false },
      mutations: { retry: false },
    },
  });

  const view = render(
    <QueryClientProvider client={queryClient}>
      <Router hook={location.hook}>
        <Switch>
          <Route path="/onboarding" component={Onboarding} />
          <Route path="/businesses" component={BusinessCreatedCheckpoint} />
          <Route path="/campaigns" component={Campaigns} />
          <Route path="/r/:code" component={ShortRedirect} />
          <Route
            path="/review/:businessSlug/:campaignSlug"
            component={CustomerReview}
          />
        </Switch>
      </Router>
    </QueryClientProvider>,
  );

  return { ...view, location, queryClient };
}

function renderCustomerReviewFixture() {
  const location = memoryLocation({
    path: "/review/northstar-coffee/qr-welcome-campaign",
    record: true,
  });
  const queryClient = new QueryClient({
    defaultOptions: {
      queries: { retry: false },
      mutations: { retry: false },
    },
  });

  const view = render(
    <QueryClientProvider client={queryClient}>
      <Router hook={location.hook}>
        <Route
          path="/review/:businessSlug/:campaignSlug"
          component={CustomerReview}
        />
      </Router>
    </QueryClientProvider>,
  );

  return { ...view, queryClient };
}

function overrideClipboard(writeText?: (text: string) => Promise<void>) {
  const originalClipboardDescriptor = Object.getOwnPropertyDescriptor(
    navigator,
    "clipboard",
  );
  Object.defineProperty(navigator, "clipboard", {
    configurable: true,
    value: writeText ? { writeText } : undefined,
  });

  return () => {
    if (originalClipboardDescriptor) {
      Object.defineProperty(
        navigator,
        "clipboard",
        originalClipboardDescriptor,
      );
    } else {
      Reflect.deleteProperty(navigator, "clipboard");
    }
  };
}

async function generateAndSubmitCustomerReview() {
  await screen.findByRole("heading", { name: "Northstar Coffee" });
  fireEvent.click(screen.getByRole("radio", { name: /^5 / }));
  fireEvent.click(screen.getByRole("button", { name: /Generate/i }));
  await screen.findByRole("alert");
  fireEvent.click(screen.getByRole("button", { name: /Generate/i }));
  const reviewDraft = await screen.findByLabelText("Your generated review");
  fireEvent.change(reviewDraft, {
    target: { value: "The edited QR review draft." },
  });
  fireEvent.click(
    screen.getByRole("button", { name: "Copy and Review on Google" }),
  );
  return reviewDraft;
}

beforeEach(() => {
  mocks.business = null;
  mocks.campaign = null;
  mocks.generateRequests = [];
  mocks.redirectCodes = [];
  mocks.navigate = undefined;
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe("QR review journey browser test", () => {
  it("sets up a business and campaign, retries review generation, and opens Google", async () => {
    const { location, queryClient } = renderOwnerReviewFixture();
    const clipboardWrite = vi.fn().mockResolvedValue(undefined);
    const restoreClipboard = overrideClipboard(clipboardWrite);
    const openGoogle = vi
      .spyOn(window, "open")
      .mockImplementation(() => null);

    try {
      await screen.findByRole("heading", { name: "Find your business" });
      fireEvent.click(
        screen.getByRole("button", { name: "Use Northstar Coffee fixture" }),
      );
      await screen.findByRole("heading", { name: "Business Details" });
      fireEvent.click(screen.getByRole("button", { name: /Create Business/ }));

      await screen.findByRole("heading", { name: "Northstar Coffee is ready" });
      expect(mocks.business?.googlePlaceId).toBe("fixture-place-id");
      fireEvent.click(
        screen.getByRole("button", { name: "Continue to campaign setup" }),
      );

      await screen.findByRole("heading", { name: "Campaigns" });
      fireEvent.click(
        screen.getAllByRole("button", { name: "New Campaign" })[0],
      );
      fireEvent.change(
        screen.getByPlaceholderText("e.g. Summer 2026 Promo"),
        { target: { value: "QR welcome campaign" } },
      );
      fireEvent.click(screen.getByRole("button", { name: "Create Campaign" }));

      await screen.findByText("QR welcome campaign");
      expect(mocks.campaign?.businessId).toBe("business-fixture");
      fireEvent.click(screen.getByRole("button", { name: /QR Code/ }));
      await screen.findByRole("heading", {
        name: "QR Code — QR welcome campaign",
      });
      expect(screen.getByText(new RegExp(`/r/${QR_CODE}`))).toBeVisible();

      // Simulate a customer scanning the short URL printed in the QR code.
      location.navigate(`/r/${QR_CODE}`);
      await screen.findByRole("heading", { name: "Northstar Coffee" });
      expect(mocks.redirectCodes).toEqual([QR_CODE]);
      expect(location.history).toContain(
        "/review/northstar-coffee/qr-welcome-campaign",
      );

      fireEvent.click(screen.getByRole("radio", { name: /^5 / }));
      fireEvent.click(screen.getByRole("button", { name: /Generate/i }));
      expect(
        await screen.findByRole("alert"),
      ).toHaveTextContent(
        "Review generation is temporarily unavailable. Please try again.",
      );
      expect(screen.getByRole("button", { name: /Generate/i })).toBeEnabled();

      fireEvent.click(screen.getByRole("button", { name: /Generate/i }));
      const reviewDraft = await screen.findByLabelText("Your generated review");
      expect(reviewDraft).toHaveValue(
        "Northstar Coffee made my morning with friendly service and a great latte.",
      );
      expect(mocks.generateRequests).toHaveLength(2);
      expect(mocks.generateRequests[0].data.sessionId).toBe(
        mocks.generateRequests[1].data.sessionId,
      );
      fireEvent.change(reviewDraft, {
        target: { value: "The edited QR review draft." },
      });

      fireEvent.click(
        screen.getByRole("button", { name: "Copy and Review on Google" }),
      );
      expect(await screen.findByRole("status")).toHaveTextContent("Copied!");
      expect(clipboardWrite).toHaveBeenCalledWith("The edited QR review draft.");
      await waitFor(() =>
        expect(openGoogle).toHaveBeenCalledWith(
          GOOGLE_REVIEW_URL,
          "_blank",
          "noopener,noreferrer",
        ),
      );
    } finally {
      queryClient.clear();
      restoreClipboard();
    }
  });

  it("keeps manual-copy recovery usable when clipboard permission is denied and the reserved popup is blocked", async () => {
    const clipboardWrite = vi
      .fn()
      .mockRejectedValue(new Error("clipboard permission denied"));
    const restoreClipboard = overrideClipboard(clipboardWrite);
    const googleTab = {
      opener: null,
      location: { href: GOOGLE_REVIEW_URL },
    } as unknown as Window;
    const openGoogle = vi
      .spyOn(window, "open")
      .mockReturnValueOnce(null)
      .mockReturnValueOnce(googleTab);
    const { queryClient } = renderCustomerReviewFixture();

    try {
      const reviewDraft = await generateAndSubmitCustomerReview();

      expect(await screen.findByRole("alert")).toHaveTextContent(
        "The text is selected above—copy it manually, then continue in the Google tab.",
      );
      expect(reviewDraft.selectionStart).toBe(0);
      expect(reviewDraft.selectionEnd).toBe(reviewDraft.value.length);
      expect(screen.queryByRole("status")).not.toBeInTheDocument();
      expect(clipboardWrite).toHaveBeenCalledWith(
        "The edited QR review draft.",
      );
      expect(openGoogle).toHaveBeenNthCalledWith(1, "", "_blank");
      expect(openGoogle).toHaveBeenNthCalledWith(
        2,
        GOOGLE_REVIEW_URL,
        "_blank",
        "noopener,noreferrer",
      );
      expect(googleTab.location.href).toBe(GOOGLE_REVIEW_URL);
    } finally {
      queryClient.clear();
      restoreClipboard();
    }
  });

  it("shows manual-copy instructions when clipboard access is unavailable", async () => {
    const restoreClipboard = overrideClipboard();
    const openGoogle = vi.spyOn(window, "open").mockReturnValue(null);
    const { queryClient } = renderCustomerReviewFixture();

    try {
      const reviewDraft = await generateAndSubmitCustomerReview();

      expect(await screen.findByRole("alert")).toHaveTextContent(
        "We couldn’t copy the review automatically.",
      );
      expect(reviewDraft.selectionStart).toBe(0);
      expect(reviewDraft.selectionEnd).toBe(reviewDraft.value.length);
      expect(screen.queryByRole("status")).not.toBeInTheDocument();
      expect(openGoogle).toHaveBeenCalledWith(
        GOOGLE_REVIEW_URL,
        "_blank",
        "noopener,noreferrer",
      );
    } finally {
      queryClient.clear();
      restoreClipboard();
    }
  });

  it("announces a successful copy only after the reserved Google tab is navigated", async () => {
    let resolveClipboardWrite!: () => void;
    const clipboardWrite = vi.fn(
      () =>
        new Promise<void>((resolve) => {
          resolveClipboardWrite = resolve;
        }),
    );
    const restoreClipboard = overrideClipboard(clipboardWrite);
    const reservedTab = {
      opener: window,
      location: { href: "about:blank" },
    } as unknown as Window;
    const openGoogle = vi.spyOn(window, "open").mockReturnValue(reservedTab);
    const { queryClient } = renderCustomerReviewFixture();

    try {
      await generateAndSubmitCustomerReview();

      expect(clipboardWrite).toHaveBeenCalledWith(
        "The edited QR review draft.",
      );
      expect(openGoogle).toHaveBeenCalledWith("", "_blank");
      expect(reservedTab.location.href).toBe("about:blank");
      expect(screen.queryByRole("status")).not.toBeInTheDocument();

      resolveClipboardWrite();

      expect(await screen.findByRole("status")).toHaveTextContent("Copied!");
      expect(reservedTab.location.href).toBe(GOOGLE_REVIEW_URL);
    } finally {
      queryClient.clear();
      restoreClipboard();
    }
  });
});