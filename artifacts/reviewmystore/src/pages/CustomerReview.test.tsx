import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import CustomerReview from "./CustomerReview";
import { storeReviewTrackingTokenFromRedirect } from "@/lib/public-review-tracking";
import { getReviewPageStrings } from "@/lib/reviewPageTranslations";
import { LANGUAGES } from "@/lib/languages";
import userEvent from "@testing-library/user-event";

const mocks = vi.hoisted(() => ({
  business: {
    name: "Northstar Coffee",
    category: "Cafe",
    address: "10 Market Street",
    phone: null as string | null,
    website: null as string | null,
    instagramUrl: null as string | null,
    facebookUrl: null as string | null,
    whatsappNumber: null as string | null,
    googleRating: 4.8,
    googleReviewCount: 120,
    headerImageUrl:
      "/api/v1/places/photo?name=places%2Fgoogle-place-1%2Fphotos%2Fphoto-1&maxWidthPx=1200" as string | null,
    googleVerified: true,
    defaultLanguage: "en",
  },
  googleReviewUrl: null as string | null,
  keywords: [] as Array<{ id: string; label: string; category: "PRODUCT_SERVICE" | "EXPERIENCE" }>,
  generateRequest: vi.fn(),
  feedbackRequest: vi.fn(),
  remainingGenerations: 2,
}));

const originalClipboardDescriptor = Object.getOwnPropertyDescriptor(navigator, "clipboard");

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
      keywords: mocks.keywords,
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
    mutate: vi.fn((request, options?: { onSuccess?: () => void }) => {
      mocks.generateRequest(request);
      mutation.onSuccess({
        reviewText: "A thoughtful, excellent visit.",
        remainingGenerations: mocks.remainingGenerations,
        maxGenerations: 3,
      });
      options?.onSuccess?.();
    }),
    isPending: false,
    isError: false,
  }),
  useSubmitPrivateFeedback: ({ mutation }: {
    mutation: { onSuccess: () => void };
  }) => ({
    mutate: (request: unknown) => {
      mocks.feedbackRequest(request);
      mutation.onSuccess();
    },
    isPending: false,
    isError: false,
  }),
}));

afterEach(() => {
  cleanup();
  mocks.business.defaultLanguage = "en";
  mocks.business.googleVerified = true;
  mocks.business.phone = null;
  mocks.business.headerImageUrl = "/api/v1/places/photo?name=places%2Fgoogle-place-1%2Fphotos%2Fphoto-1&maxWidthPx=1200";
  mocks.business.website = null;
  mocks.business.instagramUrl = null;
  mocks.business.facebookUrl = null;
  mocks.business.whatsappNumber = null;
  mocks.googleReviewUrl = null;
  mocks.keywords = [];
  mocks.generateRequest.mockClear();
  mocks.feedbackRequest.mockClear();
  mocks.remainingGenerations = 2;
  sessionStorage.clear();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  if (originalClipboardDescriptor) {
    Object.defineProperty(navigator, "clipboard", originalClipboardDescriptor);
  } else {
    Reflect.deleteProperty(navigator, "clipboard");
  }
});

describe("customer interface language and keyboard focus", () => {
  it.each(LANGUAGES)("marks translated passages as $code without relabelling English content", ({ code }) => {
    mocks.business.defaultLanguage = code;
    render(<CustomerReview />);
    const strings = getReviewPageStrings(code);
    expect(screen.getByRole("radiogroup").closest("[lang]")).toHaveAttribute("lang", code);
    expect(screen.getByRole("button", { name: strings.generateButton }).closest("[lang]")).toHaveAttribute("lang", code);
    expect(screen.getByText("Google Verified").closest("[lang]")).toHaveAttribute("lang", "en");
    expect(screen.getByRole("heading", { name: mocks.business.name }).closest("[lang]")).toHaveAttribute("lang", "en");
    expect(screen.getByText("Powered by").closest("[lang]")).toHaveAttribute("lang", "en");
  });

  it("updates language and direction when the visitor changes language", async () => {
    const user = userEvent.setup();
    render(<CustomerReview />);
    await user.click(screen.getByRole("button", { name: getReviewPageStrings("en").chooseLanguage }));
    await user.click(screen.getByRole("option", { name: /اردو/ }));
    const group = screen.getByRole("radiogroup");
    expect(group.closest("[lang]")).toHaveAttribute("lang", "ur");
    expect(group.closest("[dir]")).toHaveAttribute("dir", "rtl");
  });

  it("moves focus from a low rating into feedback and back on Escape", async () => {
    const user = userEvent.setup();
    mocks.business.defaultLanguage = "hi";
    render(<CustomerReview />);
    const rating = screen.getAllByRole("radio")[1];
    await user.click(rating);
    const dialog = screen.getByRole("dialog");
    expect(dialog).toHaveAttribute("lang", "hi");
    expect(dialog).toContainElement(document.activeElement as HTMLElement);
    await user.keyboard("{Escape}");
    await waitFor(() => expect(rating).toHaveFocus());
  });

  it("identifies unsupported-language English fallback as English", () => {
    mocks.business.defaultLanguage = "unsupported";
    render(<CustomerReview />);
    expect(screen.getByRole("radiogroup").closest("[lang]")).toHaveAttribute("lang", "en");
  });
});

describe("public customer review page", () => {
  it("shows both existing verification indicators when the API marks the business verified", () => {
    render(<CustomerReview />);
    expect(screen.getByText("Google Verified")).toBeInTheDocument();
    expect(within(screen.getByRole("heading", { level: 1 })).getByTitle("Verified business")).toBeInTheDocument();
  });

  it("hides both verification indicators when the API does not mark the business verified", () => {
    mocks.business.googleVerified = false;
    render(<CustomerReview />);
    expect(screen.queryByText("Google Verified")).not.toBeInTheDocument();
    expect(screen.queryByTitle("Verified business")).not.toBeInTheDocument();
  });

  it("preserves keyword details and language through generation and rewrites", async () => {
    mocks.keywords = [
      { id: "quality", label: "Good quality", category: "PRODUCT_SERVICE" },
    ];
    mocks.business.defaultLanguage = "hi";
    const strings = getReviewPageStrings("hi");
    render(<CustomerReview />);
    fireEvent.click(screen.getAllByRole("radio")[3]);
    fireEvent.click(screen.getByRole("button", { name: "Good quality" }));
    fireEvent.change(screen.getByLabelText(strings.addDetailLabel), {
      target: { value: "Fresh food" },
    });
    fireEvent.click(screen.getByRole("button", { name: strings.addDetailButton }));
    fireEvent.click(screen.getByRole("button", { name: strings.generateButton }));
    await screen.findByLabelText(strings.generatedReviewLabel);
    expect(mocks.generateRequest).toHaveBeenLastCalledWith(expect.objectContaining({
      businessSlug: "northstar-coffee",
      campaignSlug: "main",
      data: expect.objectContaining({
        rating: 4, language: "hi", keywords: ["Good quality", "Fresh food"],
      }),
    }));
    fireEvent.click(screen.getByRole("button", { name: strings.changeDetails }));
    fireEvent.click(screen.getByRole("button", { name: "Good quality" }));
    fireEvent.click(screen.getByRole("button", { name: strings.regenerateButton }));
    expect(mocks.generateRequest).toHaveBeenCalledTimes(2);
    expect(mocks.generateRequest).toHaveBeenLastCalledWith(expect.objectContaining({
      data: expect.objectContaining({ rating: 4, language: "hi", keywords: ["Fresh food"] }),
    }));
    expect(screen.queryByRole("button", { name: strings.regenerateButton })).not.toBeInTheDocument();
  });

  it("keeps exhausted drafts editable and copyable without offering more rewrites", async () => {
    mocks.remainingGenerations = 0;
    render(<CustomerReview />);
    fireEvent.click(screen.getAllByRole("radio")[4]);
    fireEvent.click(screen.getByRole("button", { name: "Generate Instant Google Review" }));
    const draft = await screen.findByLabelText("Your generated review");
    fireEvent.change(draft, { target: { value: "My own final wording." } });
    expect(draft).toHaveValue("My own final wording.");
    const strings = getReviewPageStrings("en");
    expect(screen.getByText(strings.rewritesExhausted)).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: strings.changeDetails })).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: strings.copyAndReviewButton })).toBeEnabled();
  });

  it("submits optional private feedback without blocking a public draft afterward", async () => {
    render(<CustomerReview />);
    fireEvent.click(screen.getAllByRole("radio")[0]);
    const strings = getReviewPageStrings("en");
    const dialog = screen.getByRole("dialog");
    fireEvent.change(within(dialog).getByLabelText(strings.feedbackPlaceholder), {
      target: { value: "Test feedback: service could improve." },
    });
    fireEvent.click(within(dialog).getByRole("button", { name: strings.feedbackSubmit }));
    expect(mocks.feedbackRequest).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({ rating: 1, language: "en", message: "Test feedback: service could improve." }),
    }));
    fireEvent.click(within(dialog).getByRole("button", { name: strings.feedbackClose }));
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: strings.generateButton }));
    expect(await screen.findByLabelText(strings.generatedReviewLabel)).toBeInTheDocument();
  });

  it("uses a gradient after an unavailable Google photo without retrying the provider", () => {
    const { rerender } = render(<CustomerReview />);
    expect(screen.queryByTestId("review-cover-fallback")).not.toBeInTheDocument();
    fireEvent.error(screen.getByRole("img", { name: "Northstar Coffee Google Places photo" }));
    expect(screen.getByTestId("review-cover-fallback")).toBeInTheDocument();
    expect(screen.queryByRole("img", { name: "Northstar Coffee Google Places photo" })).not.toBeInTheDocument();
    expect(screen.getAllByRole("radio")).toHaveLength(5);

    mocks.business.headerImageUrl = "/api/v1/places/photo?name=places%2Fnew%2Fphotos%2Fnew";
    rerender(<CustomerReview />);
    expect(screen.getByRole("img", { name: "Northstar Coffee Google Places photo" })).toHaveAttribute("src", mocks.business.headerImageUrl);
    expect(screen.queryByTestId("review-cover-fallback")).not.toBeInTheDocument();
  });

  it("uses the same fallback when there is no business photo", () => {
    mocks.business.headerImageUrl = null;
    render(<CustomerReview />);
    expect(screen.getByTestId("review-cover-fallback")).toBeInTheDocument();
    expect(screen.queryByRole("img", { name: /Google Places photo/ })).not.toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Northstar Coffee" })).toBeInTheDocument();
  });

  it("lets customers write directly on Google and consumes the existing analytics token", () => {
    mocks.googleReviewUrl = "https://search.google.com/local/writereview?placeid=place-1";
    storeReviewTrackingTokenFromRedirect("/review/northstar-coffee/main", "manual-review-token");
    const open = vi.spyOn(window, "open").mockReturnValue(null);
    const fetchMock = vi.fn().mockResolvedValue({});
    vi.stubGlobal("fetch", fetchMock);
    Object.defineProperty(navigator, "sendBeacon", { configurable: true, value: vi.fn().mockReturnValue(false) });
    render(<CustomerReview />);
    fireEvent.click(screen.getByRole("button", { name: "Write Your Own Review" }));
    expect(open).toHaveBeenCalledWith(mocks.googleReviewUrl, "_blank", "noopener,noreferrer");
    expect(fetchMock).toHaveBeenCalledWith(expect.stringContaining("/track-redirect"), expect.objectContaining({
      body: JSON.stringify({ trackingToken: "manual-review-token" }),
    }));
    expect(mocks.generateRequest).not.toHaveBeenCalled();
  });

  it("preserves low-rating private feedback and access to both Google review choices", () => {
    mocks.googleReviewUrl = "https://search.google.com/local/writereview?placeid=place-1";
    render(<CustomerReview />);
    fireEvent.click(screen.getAllByRole("radio")[0]);
    expect(screen.getByRole("dialog")).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText("Tell us what went wrong..."), { target: { value: "Please improve service." } });
    fireEvent.click(screen.getByRole("button", { name: "Send Private Message to Management" }));
    expect(mocks.feedbackRequest).toHaveBeenCalledWith(expect.objectContaining({
      businessSlug: "northstar-coffee", campaignSlug: "main",
      data: expect.objectContaining({ rating: 1, message: "Please improve service.", language: "en" }),
    }));
    fireEvent.click(screen.getByRole("button", { name: "Close" }));
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Write Your Own Review" })).toBeEnabled();
    fireEvent.click(screen.getByRole("button", { name: "Generate Instant Google Review" }));
    expect(mocks.generateRequest).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({ rating: 1 }),
    }));
  });

  it("supports keyboard star selection", () => {
    render(<CustomerReview />);
    const radios = screen.getAllByRole("radio");
    fireEvent.keyDown(radios[3], { key: "ArrowRight" });
    expect(radios[4]).toHaveAttribute("aria-checked", "true");
    expect(radios[4]).toHaveFocus();
  });

  it("shows real social destinations and keeps call analytics", () => {
    mocks.business.phone = "+919876543210";
    mocks.business.website = "https://example.com";
    mocks.business.instagramUrl = "https://www.instagram.com/northstar";
    mocks.business.facebookUrl = "https://www.facebook.com/northstar";
    const fetchMock = vi.fn().mockResolvedValue({});
    vi.stubGlobal("fetch", fetchMock);
    render(<CustomerReview />);
    const contactTiles = screen.getByRole("region", { name: "Business contact links" }).firstElementChild?.firstElementChild;
    expect(contactTiles).toHaveClass("flex", "min-w-full", "justify-center", "snap-x");
    expect(contactTiles).not.toHaveClass("grid", "grid-cols-3");
    expect(Array.from(contactTiles?.children ?? []).every((tile) => tile.classList.contains("shrink-0"))).toBe(true);
    expect(screen.getByRole("link", { name: "Website" })).toHaveAttribute("href", "https://example.com/");
    expect(screen.getByRole("link", { name: "Instagram" })).toHaveAttribute("href", mocks.business.instagramUrl);
    expect(screen.getByRole("link", { name: "Facebook" })).toHaveAttribute("href", mocks.business.facebookUrl);
    expect(screen.queryByRole("link", { name: "5-Star.AI on Facebook" })).not.toBeInTheDocument();
    expect(screen.queryByRole("link", { name: "5-Star.AI on Instagram" })).not.toBeInTheDocument();
    expect(screen.queryByRole("link", { name: "5-Star.AI on WhatsApp" })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("link", { name: "Call" }));
    expect(fetchMock).toHaveBeenCalledWith(expect.stringContaining("/track-action"), expect.objectContaining({
      body: JSON.stringify({ action: "CALL_CLICK" }),
    }));
  });

  it("opens business-specific Google Maps directions using the existing Place ID", () => {
    mocks.googleReviewUrl = "https://search.google.com/local/writereview?placeid=ChIJ123Example";
    render(<CustomerReview />);

    const directions = screen.getByRole("link", { name: "Directions" });
    const destination = new URL(directions.getAttribute("href")!);
    expect(destination.origin).toBe("https://www.google.com");
    expect(destination.pathname).toBe("/maps/dir/");
    expect(destination.searchParams.get("api")).toBe("1");
    expect(destination.searchParams.get("destination")).toBe(mocks.business.address);
    expect(destination.searchParams.get("destination_place_id")).toBe("ChIJ123Example");
  });

  it("keeps address-based directions when no Google Place ID is available", () => {
    render(<CustomerReview />);

    const directions = new URL(screen.getByRole("link", { name: "Directions" }).getAttribute("href")!);
    expect(directions.pathname).toBe("/maps/dir/");
    expect(directions.searchParams.get("destination")).toBe(mocks.business.address);
    expect(directions.searchParams.has("destination_place_id")).toBe(false);
  });

  it("localizes contact actions, review helpers, and long draft labels", async () => {
    const strings = getReviewPageStrings("hi");
    mocks.business.defaultLanguage = "hi";
    mocks.business.phone = "+919876543210";
    render(<CustomerReview />);

    expect(screen.getByRole("link", { name: strings.call })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: strings.directions })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: strings.saveContact })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: strings.share })).toBeInTheDocument();
    expect(screen.getByText((text) => text.includes(strings.reviewsCountSuffix))).toBeInTheDocument();

    fireEvent.click(screen.getAllByRole("radio")[4]);
    expect(screen.getByText(strings.ratingHelper)).toBeInTheDocument();
    expect(screen.getByText(strings.noTalkingPoints)).toBeInTheDocument();
    expect(screen.getByText(strings.addYourOwn)).toBeInTheDocument();
    expect(screen.getByPlaceholderText(strings.addDetailPlaceholder)).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: strings.generateButton }));
    expect(await screen.findByRole("heading", { name: strings.reviewReadyTitle })).toBeInTheDocument();
    expect(screen.getByLabelText(strings.generatedReviewLabel)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: strings.copyAndReviewButton })).toHaveClass("whitespace-normal");
  });

  it("applies Urdu RTL to the review actions and private-feedback modal", () => {
    const strings = getReviewPageStrings("ur");
    render(<CustomerReview />);

    fireEvent.click(screen.getByRole("button", { name: "Choose language" }));
    fireEvent.click(screen.getByRole("option", { name: /Urdu/i }));

    expect(screen.getByRole("button", { name: strings.chooseLanguage })).toBeInTheDocument();
    expect(screen.getByRole("region", { name: strings.businessContactLinks })).toHaveAttribute("dir", "rtl");
    fireEvent.click(screen.getAllByRole("radio")[0]);

    const dialog = screen.getByRole("dialog");
    expect(dialog.querySelector("[dir='rtl']")).toBeInTheDocument();
    expect(within(dialog).getByRole("button", { name: strings.feedbackCloseDialog })).toBeInTheDocument();
  });

  it("continues to render the Google Places photo from the public response", () => {
    render(<CustomerReview />);

    expect(
      screen.getByRole("img", { name: "Northstar Coffee Google Places photo" }),
    ).toHaveAttribute(
      "src",
      "/api/v1/places/photo?name=places%2Fgoogle-place-1%2Fphotos%2Fphoto-1&maxWidthPx=1200",
    );
  });

  it("shows generic review prompts as optional selections", () => {
    mocks.keywords = [
      { id: "00000000-0000-4000-8000-000000000001", label: "Good quality", category: "PRODUCT_SERVICE" },
      { id: "00000000-0000-4000-8000-000000000003", label: "Friendly service", category: "EXPERIENCE" },
    ];
    render(<CustomerReview />);
    fireEvent.click(screen.getAllByRole("radio")[4]);

    const quality = screen.getByRole("button", { name: "Good quality" });
    expect(quality).toHaveAttribute("aria-pressed", "false");
    fireEvent.click(quality);
    expect(quality).toHaveAttribute("aria-pressed", "true");
  });

  it("keeps the review form focused on rating and keywords", () => {
    mocks.keywords = [
      { id: "00000000-0000-4000-8000-000000000001", label: "Good quality", category: "PRODUCT_SERVICE" },
    ];
    render(<CustomerReview />);
    fireEvent.click(screen.getAllByRole("radio")[4]);

    expect(screen.getByRole("button", { name: "Good quality" })).toBeInTheDocument();
    expect(screen.queryByText(/mention a team member, dish, or item/i)).not.toBeInTheDocument();
    expect(screen.queryByText("Choose your review style")).not.toBeInTheDocument();
    expect(screen.queryByPlaceholderText("Your name (optional)")).not.toBeInTheDocument();
    expect(screen.queryByPlaceholderText("Occasion (optional)")).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Generate Instant Google Review" }));
    const [request] = mocks.generateRequest.mock.calls[0] as [{ data: Record<string, unknown> }];
    expect(request.data).toMatchObject({ rating: 5, tone: "WARM" });
    expect(request.data).not.toHaveProperty("mentionDetail");
    expect(request.data).not.toHaveProperty("customerName");
    expect(request.data).not.toHaveProperty("occasion");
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

  it("copies the edited review before handing off to Google when tracking fails", async () => {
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
    const reviewDraft = await screen.findByLabelText("Your generated review");
    fireEvent.change(reviewDraft, {
      target: { value: "The edited review I want to share." },
    });

    fireEvent.click(
      screen.getByRole("button", { name: "Copy and Review on Google" }),
    );

    await waitFor(() => {
      expect(clipboardWrite).toHaveBeenCalledWith(
        "The edited review I want to share.",
      );
      expect(screen.getByRole("status")).toHaveTextContent("Copied!");
    });
    expect(open).toHaveBeenCalledWith(googleUrl, "_blank", "noopener,noreferrer");
    expect(clipboardWrite.mock.invocationCallOrder[0]).toBeLessThan(
      open.mock.invocationCallOrder[0],
    );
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

  it("navigates a reserved Google tab after the clipboard write settles", async () => {
    const googleUrl =
      "https://search.google.com/local/writereview?placeid=place-1";
    mocks.googleReviewUrl = googleUrl;
    let resolveClipboardWrite!: () => void;
    const clipboardWrite = vi.fn(
      () =>
        new Promise<void>((resolve) => {
          resolveClipboardWrite = resolve;
        }),
    );
    Object.defineProperty(navigator, "clipboard", {
      configurable: true,
      value: { writeText: clipboardWrite },
    });
    const reservedTab = {
      opener: window,
      location: { href: "about:blank" },
    } as unknown as Window;
    const open = vi.spyOn(window, "open").mockReturnValue(reservedTab);

    render(<CustomerReview />);
    fireEvent.click(screen.getAllByRole("radio")[4]);
    fireEvent.click(
      screen.getByRole("button", { name: "Generate Instant Google Review" }),
    );
    await screen.findByLabelText("Your generated review");

    fireEvent.click(
      screen.getByRole("button", { name: "Copy and Review on Google" }),
    );

    expect(clipboardWrite).toHaveBeenCalledWith(
      "A thoughtful, excellent visit.",
    );
    expect(open).toHaveBeenCalledWith("", "_blank");
    expect(reservedTab.location.href).toBe("about:blank");
    expect(screen.queryByRole("status")).not.toBeInTheDocument();

    resolveClipboardWrite();
    expect(await screen.findByRole("status")).toHaveTextContent("Copied!");
    expect(reservedTab.location.href).toBe(googleUrl);
  });

  it("shows a manual-copy recovery path when clipboard access is denied", async () => {
    mocks.googleReviewUrl =
      "https://search.google.com/local/writereview?placeid=place-1";
    const open = vi.spyOn(window, "open").mockReturnValue(null);
    const clipboardWrite = vi.fn().mockRejectedValue(new Error("permission denied"));
    Object.defineProperty(navigator, "clipboard", {
      configurable: true,
      value: { writeText: clipboardWrite },
    });

    render(<CustomerReview />);
    fireEvent.click(screen.getAllByRole("radio")[4]);
    fireEvent.click(
      screen.getByRole("button", { name: "Generate Instant Google Review" }),
    );
    const reviewDraft = await screen.findByLabelText("Your generated review");

    fireEvent.click(
      screen.getByRole("button", { name: "Copy and Review on Google" }),
    );

    expect(await screen.findByRole("alert")).toHaveTextContent(
      "The text is selected above—copy it manually, then continue in the Google tab.",
    );
    expect(reviewDraft.selectionStart).toBe(0);
    expect(reviewDraft.selectionEnd).toBe(reviewDraft.value.length);
    expect(screen.queryByRole("status")).not.toBeInTheDocument();
    expect(open).toHaveBeenCalledWith(
      mocks.googleReviewUrl,
      "_blank",
      "noopener,noreferrer",
    );
  });

  it("announces translated clipboard recovery instructions", async () => {
    mocks.business.defaultLanguage = "hi";
    Object.defineProperty(navigator, "clipboard", {
      configurable: true,
      value: { writeText: vi.fn().mockRejectedValue(new Error("permission denied")) },
    });

    render(<CustomerReview />);
    fireEvent.click(screen.getAllByRole("radio")[4]);
    fireEvent.click(
      screen.getByRole("button", { name: "तुरंत गूगल समीक्षा बनाएं" }),
    );
    await screen.findByLabelText(getReviewPageStrings("hi").generatedReviewLabel);
    fireEvent.click(
      screen.getByRole("button", { name: getReviewPageStrings("hi").copyAndReviewButton }),
    );

    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent("समीक्षा अपने-आप कॉपी नहीं हो सकी।");
    expect(alert).toHaveTextContent(
      "ऊपर का टेक्स्ट चुना हुआ है—इसे कॉपी करें, फिर Google टैब में आगे बढ़ें।",
    );
  });

  it("uses English clipboard recovery instructions for an unsupported language", async () => {
    mocks.business.defaultLanguage = "unsupported";
    Object.defineProperty(navigator, "clipboard", {
      configurable: true,
      value: { writeText: vi.fn().mockRejectedValue(new Error("permission denied")) },
    });

    render(<CustomerReview />);
    fireEvent.click(screen.getAllByRole("radio")[4]);
    fireEvent.click(
      screen.getByRole("button", { name: "Generate Instant Google Review" }),
    );
    await screen.findByLabelText("Your generated review");
    fireEvent.click(
      screen.getByRole("button", { name: "Copy and Review on Google" }),
    );

    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent(
      "We couldn’t copy the review automatically.",
    );
    expect(alert).toHaveTextContent(
      "The text is selected above—copy it manually, then continue in the Google tab.",
    );
  });

  it("shows the manual-copy recovery path when the clipboard API is unavailable", async () => {
    mocks.googleReviewUrl =
      "https://search.google.com/local/writereview?placeid=place-1";
    const open = vi.spyOn(window, "open").mockReturnValue(null);
    Object.defineProperty(navigator, "clipboard", {
      configurable: true,
      value: undefined,
    });

    render(<CustomerReview />);
    fireEvent.click(screen.getAllByRole("radio")[4]);
    fireEvent.click(
      screen.getByRole("button", { name: "Generate Instant Google Review" }),
    );
    await screen.findByLabelText("Your generated review");

    fireEvent.click(
      screen.getByRole("button", { name: "Copy and Review on Google" }),
    );

    expect(await screen.findByRole("alert")).toHaveTextContent(
      "We couldn’t copy the review automatically.",
    );
    expect(open).toHaveBeenCalledWith(
      mocks.googleReviewUrl,
      "_blank",
      "noopener,noreferrer",
    );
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
