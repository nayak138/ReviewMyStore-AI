import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import CustomerReview from "./CustomerReview";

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
      googleReviewUrl: null,
    },
    isLoading: false,
    isError: false,
  }),
  useGeneratePublicReview: () => ({
    mutate: vi.fn(),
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
});
