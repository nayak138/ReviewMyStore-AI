import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import CustomerReview from "./CustomerReview";
import { storeReviewTrackingTokenFromRedirect } from "@/lib/public-review-tracking";

const mocks = vi.hoisted(() => ({
  business: {
    name: "Northstar Coffee",
    category: "Cafe",
    address: "10 Market Street",
    phone: null,
    website: null as string | null,
    instagramUrl: null as string | null,
    facebookUrl: null as string | null,
    whatsappNumber: null as string | null,
    googleRating: 4.8,
    googleReviewCount: 120,
    headerImageUrl:
      "/api/v1/places/photo?name=places%2Fgoogle-place-1%2Fphotos%2Fphoto-1&maxWidthPx=1200",
    googleVerified: true,
    defaultLanguage: "en",
  },
  googleReviewUrl: null as string | null,
}));

vi.mock("wouter", () => ({
  useParams: () => ({ businessSlug: "northstar-coffee", campaignSlug: "main" }),
}));

vi.mock("@workspace/api-client-react", () => ({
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
  getGetPublicReviewPageQueryKey: () => ["public-review-page"],
  useGetPublicReviewPage: () => ({
    data: {
      business: mocks.business,
      campaign: { id: "campaign-1", name: "Main" },
      keywords: [],
      googleReviewUrl: mocks.googleReviewUrl,
    },
    isLoading: false,
    isError: false,
  }),
  useGeneratePublicReview: ({ mutation }: {
    mutation: {
      onSuccess: (result: {
        reviewText: string;
        remainingGenerations: number;
        maxGenerations: number;
      }) => void;
    };
  }) => ({
    mutate: vi.fn(() => mutation.onSuccess({
      reviewText: "A thoughtful, excellent visit.",
      remainingGenerations: 2,
      maxGenerations: 3,
    })),
    isPending: false,
    isError: false,
  }),
}));

afterEach(() => {
  cleanup();
  mocks.business.website = null;
  mocks.business.instagramUrl = null;
  mocks.business.facebookUrl = null;
  mocks.business.whatsappNumber = null;
  mocks.googleReviewUrl = null;
  sessionStorage.clear();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe("public customer review page", () => {
  it("continues to render the Google Places photo from the public response", () => {
    render(<CustomerReview />);

    expect(
      screen.getByRole("img", { name: "Northstar Coffee Google Places photo" }),
    ).toHaveAttribute(
      "src",
      "/api/v1/places/photo?name=places%2Fgoogle-place-1%2Fphotos%2Fphoto-1&maxWidthPx=1200",
    );
  });

  it("shows WhatsApp only for an international number with an explicit country code", () => {
    mocks.business.whatsappNumber = "+1 (415) 555-0123";
    const { unmount } = render(<CustomerReview />);

    expect(screen.getByRole("link", { name: "WhatsApp" })).toHaveAttribute(
      "href",
      "https://wa.me/14155550123",
    );

    unmount();
    mocks.business.whatsappNumber = "4155550123";
    render(<CustomerReview />);

    expect(screen.queryByRole("link", { name: "WhatsApp" })).not.toBeInTheDocument();
  });

  it("does not render invalid legacy contact URLs as public destinations", () => {
    mocks.business.website = "javascript:alert('legacy')";
    mocks.business.instagramUrl = "https://instagram.com.evil.test/store";
    mocks.business.facebookUrl = "//facebook.com/store";

    render(<CustomerReview />);

    expect(document.querySelector('a[href^="javascript:"]')).toBeNull();
    expect(document.querySelector('a[href*="evil.test"]')).toBeNull();
    expect(document.querySelector('a[href^="//facebook.com"]')).toBeNull();
  });

  it("opens Google and copies the review when click-through tracking fails", async () => {
    const googleUrl = "https://search.google.com/local/writereview?placeid=place-1";
    mocks.googleReviewUrl = googleUrl;
    storeReviewTrackingTokenFromRedirect(
      "/review/northstar-coffee/main",
      "opaque-qr-token",
    );

    const open = vi.spyOn(window, "open").mockReturnValue(null);
    const sendBeacon = vi.fn().mockReturnValue(false);
    Object.defineProperty(navigator, "sendBeacon", {
      configurable: true,
      value: sendBeacon,
    });
    const clipboardWrite = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, "clipboard", {
      configurable: true,
      value: { writeText: clipboardWrite },
    });
    const fetchMock = vi.fn().mockRejectedValue(new Error("tracking offline"));
    vi.stubGlobal("fetch", fetchMock);

    render(<CustomerReview />);
    fireEvent.click(screen.getAllByRole("radio")[4]);
    fireEvent.click(
      screen.getByRole("button", { name: "Generate Instant Google Review" }),
    );
    await screen.findByLabelText("Your generated review");

    fireEvent.click(
      screen.getByRole("button", { name: "Copy and Review on Google" }),
    );

    await waitFor(() => {
      expect(clipboardWrite).toHaveBeenCalledWith(
        "A thoughtful, excellent visit.",
      );
    });
    expect(open).toHaveBeenCalledWith(googleUrl, "_blank", "noopener,noreferrer");
    expect(sendBeacon).toHaveBeenCalledWith(
      expect.stringContaining("/track-redirect"),
      expect.any(Blob),
    );
    expect(fetchMock).toHaveBeenCalledWith(
      expect.stringContaining("/track-redirect"),
      expect.objectContaining({
        method: "POST",
        body: JSON.stringify({ trackingToken: "opaque-qr-token" }),
      }),
    );
    expect(sessionStorage.getItem(
      "rms_google_tracking_token_northstar-coffee_main",
    )).toBeNull();
  });

  it("does not attach a tracking token to a direct review-page URL", () => {
    storeReviewTrackingTokenFromRedirect(
      "/review/northstar-coffee/main",
      undefined,
    );
    expect(
      sessionStorage.getItem(
        "rms_google_tracking_token_northstar-coffee_main",
      ),
    ).toBeNull();
  });
});
