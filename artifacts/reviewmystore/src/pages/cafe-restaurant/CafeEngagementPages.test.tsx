import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { CafeGamesPage, CafeOffersPage, CafeReviewsPage, CafeWifiPage } from "./CafeEngagementPages";
import { CafeEngagementManager } from "./CafeEngagementManager";

const mocked = vi.hoisted(() => ({
  useGetPublicCafeEngagement: vi.fn(),
  useGetPublicCafeWifiCredential: vi.fn(),
  useGetPublicCafeReviewSettings: vi.fn(),
  useGetPublicCafeOffers: vi.fn(),
  useGeneratePublicCafeReviewDraft: vi.fn(),
  useGetCafeEngagementManagement: vi.fn(),
  useUpdateCafeEngagementManagement: vi.fn(),
  toast: vi.fn(),
}));

vi.mock("wouter", () => ({ useParams: () => ({ slug: "willow-room" }), Link: ({ href, children, ...props }: { href: string; children: React.ReactNode }) => <a href={href} {...props}>{children}</a> }));
vi.mock("@/hooks/use-toast", () => ({ useToast: () => ({ toast: mocked.toast }) }));
vi.mock("@workspace/api-client-react", () => ({
  CafeEngagementKeywordCategory: { PRODUCT_SERVICE: "PRODUCT_SERVICE", EXPERIENCE: "EXPERIENCE" },
  CafeEngagementOfferScheduleType: { IMMEDIATE: "IMMEDIATE", SCHEDULED: "SCHEDULED", ONGOING: "ONGOING" },
  CafeEngagementOfferStatus: { DRAFT: "DRAFT", PUBLISHED: "PUBLISHED", PAUSED: "PAUSED" },
  CafeEngagementManagementInputWifiPasswordAction: { KEEP: "KEEP", SET: "SET", CLEAR: "CLEAR" },
  getGetPublicCafeEngagementQueryKey: (slug: string) => ["public-engagement", slug],
  getGetPublicCafeWifiCredentialQueryKey: (slug: string) => ["public-wifi", slug],
  getGetPublicCafeReviewSettingsQueryKey: (slug: string) => ["public-reviews", slug],
  getGetPublicCafeOffersQueryKey: (slug: string) => ["public-offers", slug],
  getGetCafeEngagementManagementQueryKey: (id: string) => ["management", id],
  useGetPublicCafeEngagement: mocked.useGetPublicCafeEngagement,
  useGetPublicCafeWifiCredential: mocked.useGetPublicCafeWifiCredential,
  useGetPublicCafeReviewSettings: mocked.useGetPublicCafeReviewSettings,
  useGetPublicCafeOffers: mocked.useGetPublicCafeOffers,
  useGeneratePublicCafeReviewDraft: mocked.useGeneratePublicCafeReviewDraft,
  useGetCafeEngagementManagement: mocked.useGetCafeEngagementManagement,
  useUpdateCafeEngagementManagement: mocked.useUpdateCafeEngagementManagement,
  recordPublicCafeAnalyticsEvent: vi.fn().mockResolvedValue({ accepted: true }),
}));

const reviewSettings = {
  cafeName: "The Willow Room",
  brandColor: null,
  businessSlug: "willow-room",
  campaignSlug: "spring",
  googleReviewUrl: "https://search.google.com/local/writereview?placeid=willow",
  productServiceKeywords: [{ id: "espresso", category: "PRODUCT_SERVICE", label: "Espresso", sortOrder: 0 }],
  experienceKeywords: [{ id: "welcome", category: "EXPERIENCE", label: "Warm welcome", sortOrder: 0 }],
};

const management = {
  profileId: "cafe-1",
  canManage: true,
  wifi: { enabled: true, ssid: "Willow Guest", networkType: "SECURED", hasPassword: true },
  games: { ticTacToeEnabled: true, memoryMatchEnabled: false },
  reviews: { enabled: true, campaignId: "campaign-1", businessName: "The Willow Room", campaignName: "Spring", googleReviewUrl: "https://google.test", campaigns: [{ id: "campaign-1", name: "Spring", status: "ACTIVE" }, { id: "other", name: "Archived", status: "ARCHIVED" }] },
  reviewKeywords: [
    { id: "kw-1", category: "PRODUCT_SERVICE", label: "Espresso", sortOrder: 0 },
    { id: "kw-2", category: "EXPERIENCE", label: "Friendly", sortOrder: 0 },
  ],
  offersEnabled: true,
  offers: [{ id: "offer-1", title: "Tea hour", summary: "A tea on us", terms: "One per table", status: "PUBLISHED", scheduleType: "ONGOING", startsAt: null, endsAt: null, sortOrder: 0 }],
};

describe("Cafe guest engagement", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocked.useGetPublicCafeReviewSettings.mockReturnValue({ data: reviewSettings, isLoading: false, isError: false, refetch: vi.fn() });
    mocked.useGetPublicCafeEngagement.mockReturnValue({ data: { cafeName: "The Willow Room", games: { ticTacToe: true, memoryMatch: true } }, isLoading: false, isError: false, refetch: vi.fn() });
    mocked.useGetPublicCafeWifiCredential.mockReturnValue({ data: { ssid: "Willow Guest", networkType: "SECURED", password: "tea-table-42" }, isLoading: false, isError: false, refetch: vi.fn() });
    mocked.useGetCafeEngagementManagement.mockReturnValue({ data: management, isLoading: false, isError: false, refetch: vi.fn() });
    mocked.useUpdateCafeEngagementManagement.mockReturnValue({ mutate: vi.fn((_variables, options) => options?.onSuccess?.(management)), isPending: false });
  });

  afterEach(() => cleanup());

  it("shows a selectable SSID without copying and copies only through the primary button", async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, "clipboard", { configurable: true, value: { writeText } });
    render(<CafeWifiPage />);
    expect(mocked.useGetPublicCafeWifiCredential).toHaveBeenCalledWith("willow-room", expect.objectContaining({
      query: expect.objectContaining({ enabled: true, staleTime: 0, gcTime: 0 }),
      request: { cache: "no-store" },
    }));
    expect(screen.queryByTestId("button-open-wifi-details")).not.toBeInTheDocument();
    const network = screen.getByTestId("text-wifi-network-name");
    expect(network).toHaveTextContent("Willow Guest");
    await userEvent.click(network);
    expect(writeText).not.toHaveBeenCalled();
    expect(screen.queryByTestId("button-copy-wifi-password-from-ssid")).not.toBeInTheDocument();
    expect(screen.queryByTestId("button-copy-password-from-ssid")).not.toBeInTheDocument();
    await userEvent.click(screen.getByTestId("button-copy-wifi-primary"));
    expect(screen.getByTestId("input-wifi-password-manual")).toHaveAttribute("type", "password");
    expect(writeText).toHaveBeenCalledWith("tea-table-42");
    expect(await screen.findByTestId("status-wifi-copy")).toHaveTextContent("Password copied");
  });

  it("uses an explicit manual-copy fallback when clipboard access fails", async () => {
    Object.defineProperty(navigator, "clipboard", { configurable: true, value: { writeText: vi.fn().mockRejectedValue(new Error("denied")) } });
    render(<CafeWifiPage />);
    await userEvent.click(await screen.findByTestId("button-copy-wifi-primary"));
    expect(await screen.findByTestId("status-wifi-copy")).toHaveTextContent(/password is revealed and selected above so you can copy it manually/i);
    expect(screen.getByTestId("button-toggle-wifi-password")).toBeEnabled();
    expect(screen.getByTestId("input-wifi-password-manual")).toHaveAttribute("type", "text");
    expect(screen.getByTestId("status-wifi-copy")).not.toHaveTextContent("Password copied");
  });

  it("uses the published Wi-Fi theme, renders three steps and keeps the header logo-free", () => {
    mocked.useGetPublicCafeWifiCredential.mockReturnValue({ data: { ssid: "Willow Guest", networkType: "SECURED", password: "tea-table-42", brandColor: "#253c68", guestTheme: { secondary: "#e0e7f5", accent: "#d7a64a", background: "#f5f7fc" } }, isLoading: false, isError: false, refetch: vi.fn() });
    const { container } = render(<CafeWifiPage />);
    expect(container.querySelector(".gu-page")).toHaveStyle({ "--gv-primary": "#253c68", "--gv-bg": "#f5f7fc" });
    expect(container.querySelector(".gu-header img")).toBeNull();
    expect(container.querySelector(".gu-art")).toBeInTheDocument();
    expect(container.querySelectorAll(".gu-connect li")).toHaveLength(3);
    expect(screen.getByTestId("status-wifi-copy")).toBeEmptyDOMElement();
    expect(screen.getByTestId("input-wifi-password-manual")).toHaveAttribute("type", "password");
  });

  it("shows open network instructions without a password or copy control", async () => {
    mocked.useGetPublicCafeWifiCredential.mockReturnValue({ data: { ssid: "Willow Open", networkType: "OPEN", password: null }, isLoading: false, isError: false, refetch: vi.fn() });
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, "clipboard", { configurable: true, value: { writeText } });
    render(<CafeWifiPage />);
    const network = screen.getByTestId("text-wifi-network-name");
    expect(network).toHaveTextContent("Willow Open");
    await userEvent.click(network);
    expect(writeText).not.toHaveBeenCalled();
    expect(screen.getByTestId("text-wifi-open-network")).toHaveTextContent("No password required.");
    expect(screen.queryByTestId("button-copy-wifi-primary")).not.toBeInTheDocument();
    expect(screen.queryByTestId("input-wifi-password-manual")).not.toBeInTheDocument();
    expect(screen.queryByTestId("button-toggle-wifi-password")).not.toBeInTheDocument();
  });

  it("renders review steps in exact order with no preselected rating or keywords", () => {
    mocked.useGeneratePublicCafeReviewDraft.mockReturnValue({ mutate: vi.fn(), isPending: false, isError: true });
    render(<CafeReviewsPage />);
    const steps = [
      "section-review-rating",
      "section-review-product-keywords",
      "section-review-experience-keywords",
      "section-review-note",
      "section-generate-review-draft",
      "section-write-own-review",
    ].map((id) => screen.getByTestId(id));
    expect(steps.every((step, index) => index === 0 || Boolean(steps[index - 1].compareDocumentPosition(step) & Node.DOCUMENT_POSITION_FOLLOWING))).toBe(true);
    expect(steps[0].querySelectorAll('[aria-checked="true"]')).toHaveLength(0);
    expect(steps[1].querySelectorAll('[aria-pressed="true"]')).toHaveLength(0);
    expect(steps[2].querySelectorAll('[aria-pressed="true"]')).toHaveLength(0);
    expect(screen.getByTestId("textarea-review-note")).not.toBeRequired();
    expect(screen.getByTestId("button-generate-cafe-review")).toBeInTheDocument();
    expect(screen.getByTestId("button-write-own-google")).toBeInTheDocument();
  });

  it("uses the published review theme and allows keyboard rating without preselection", () => {
    mocked.useGetPublicCafeReviewSettings.mockReturnValue({data:{...reviewSettings,brandColor:"#253c68",guestTheme:{secondary:"#e0e7f5",accent:"#d7a64a",background:"#f5f7fc"}},isLoading:false,isError:false,refetch:vi.fn()});
    mocked.useGeneratePublicCafeReviewDraft.mockReturnValue({mutate:vi.fn(),isPending:false,isError:false});
    const {container}=render(<CafeReviewsPage/>);
    expect(container.querySelector(".gp-page")).toHaveStyle({"--gv-primary":"#253c68","--gv-bg":"#f5f7fc"});
    expect(container.querySelector(".gp-header img")).toBeNull();
    expect(screen.queryByTestId("button-copy-review-text")).not.toBeInTheDocument();
    fireEvent.keyDown(screen.getByTestId("button-review-rating-1"),{key:"ArrowRight"});
    expect(screen.getByTestId("button-review-rating-2")).toHaveAttribute("aria-checked","true");
    expect(screen.getByTestId("button-review-rating-2")).toHaveFocus();
    expect(screen.getByTestId("button-write-own-google")).toBeEnabled();
  });

  it("keeps dark Offers page theme separate from the white offer card styling", () => {
    mocked.useGetPublicCafeOffers.mockReturnValue({data:{cafeName:"The Willow Room",brandColor:"#ffffff",guestTheme:{secondary:"#000000",accent:"#d7a64a",background:"#000000"},timeZone:"Asia/Kolkata",offers:[{id:"dark",title:"Tea hour",summary:"Ask staff",terms:"One per table",startsAt:null,endsAt:null}]},isLoading:false,isError:false,refetch:vi.fn()});
    const {container}=render(<CafeOffersPage/>);
    const page=container.querySelector("main.gp-page");
    expect(page).toHaveClass("gp-kind-offer");
    expect(page).not.toHaveClass("gp-offer");
    expect(page).toHaveStyle({"--gv-bg":"#000000","--gv-ink":"#ffffff"});
    const card=screen.getByTestId("card-cafe-offer-dark");
    expect(card.matches(".gp-offers > article.gp-offer")).toBe(true);
    expect(card).not.toHaveClass("gp-kind-offer");
  });

  it("filters actual published offers by validity and does not invent expiry dates", () => {
    mocked.useGetPublicCafeOffers.mockReturnValue({data:{cafeName:"The Willow Room",brandColor:"#253c68",guestTheme:{secondary:"#e0e7f5",accent:"#d7a64a",background:"#f5f7fc"},timeZone:"Asia/Kolkata",offers:[{id:"ongoing",title:"Tea hour",summary:"A tea on us",terms:"One per table",startsAt:null,endsAt:null},{id:"limited",title:"Lunch offer",summary:"See staff",terms:"Dine in",startsAt:null,endsAt:"2027-01-02T12:00:00.000Z"}]},isLoading:false,isError:false,refetch:vi.fn()});
    const {container}=render(<CafeOffersPage/>);
    expect(container.querySelector(".gp-page")).toHaveStyle({"--gv-primary":"#253c68"});
    expect(screen.getByTestId("card-cafe-offer-ongoing")).not.toHaveTextContent("Valid until");
    expect(screen.getByTestId("card-cafe-offer-limited")).toHaveTextContent("Valid until");
    expect(screen.getByTestId("card-cafe-offer-limited").querySelector("time")).toHaveAttribute("datetime","2027-01-02T12:00:00.000Z");
    expect(screen.getByTestId("card-cafe-offer-limited")).toHaveTextContent(/5:30\s*pm/i);
    fireEvent.click(screen.getByTestId("button-offer-filter-limited"));
    expect(screen.queryByTestId("card-cafe-offer-ongoing")).not.toBeInTheDocument();
    fireEvent.click(screen.getByTestId("button-cafe-offer-details-limited"));
    expect(screen.getByTestId("panel-cafe-offer-details-limited")).toHaveTextContent("Dine in");
    fireEvent.click(screen.getByTestId("button-offer-filter-ongoing"));
    expect(screen.queryByTestId("card-cafe-offer-limited")).not.toBeInTheDocument();
    expect(screen.getByTestId("card-cafe-offer-ongoing")).toBeInTheDocument();
  });

  it("opens the direct Google review path without a rating, note, or keyword selection even when draft generation fails", async () => {
    mocked.useGeneratePublicCafeReviewDraft.mockReturnValue({ mutate: vi.fn(), isPending: false, isError: true });
    const open = vi.spyOn(window, "open").mockImplementation(() => null);
    render(<CafeReviewsPage />);
    await userEvent.click(screen.getByTestId("button-write-own-google"));
    expect(open).toHaveBeenCalledWith(reviewSettings.googleReviewUrl, "_blank", "noopener,noreferrer");
  });

  it("falls back to a Google Cafe review search when the configured review URL is invalid", async () => {
    mocked.useGetPublicCafeReviewSettings.mockReturnValue({ data: { ...reviewSettings, googleReviewUrl: "not-a-google-destination" }, isLoading: false, isError: false, refetch: vi.fn() });
    const open = vi.spyOn(window, "open").mockImplementation(() => null);
    render(<CafeReviewsPage />);
    await userEvent.click(screen.getByTestId("button-write-own-google"));
    expect(open).toHaveBeenCalledWith("https://www.google.com/search?q=The+Willow+Room+Google+reviews", "_blank", "noopener,noreferrer");
  });

  it("generates and opens Google for all five ratings, then copies an edited draft", async () => {
    const draftSuccess: { callback?: (result: { reviewText: string; maxGenerations: number; remainingGenerations: number }) => void } = {};
    const mutate = vi.fn((payload) => {
      draftSuccess.callback?.({ reviewText: `Draft copy ${payload.data.rating}`, maxGenerations: 8, remainingGenerations: 7 });
      return payload;
    });
    mocked.useGeneratePublicCafeReviewDraft.mockImplementation((options) => {
      draftSuccess.callback = options.mutation.onSuccess;
      return { mutate, isPending: false, isError: false };
    });
    render(<CafeReviewsPage />);
    const open = vi.spyOn(window, "open").mockImplementation(() => null);
    for (const rating of [1, 2, 3, 4, 5]) {
      await userEvent.click(screen.getByTestId(`button-review-rating-${rating}`));
      await userEvent.click(screen.getByTestId("button-generate-cafe-review"));
      await waitFor(() => expect(mutate).toHaveBeenCalledTimes(rating));
      expect(mutate.mock.calls[rating - 1][0].data).toMatchObject({ rating });
      await userEvent.click(screen.getByTestId("button-write-own-google"));
      expect(open).toHaveBeenLastCalledWith(reviewSettings.googleReviewUrl, "_blank", "noopener,noreferrer");
    }
    await screen.findByTestId("textarea-review-draft");
    expect(mutate.mock.calls[0][0].data).not.toHaveProperty("note");
    fireEvent.change(screen.getByTestId("textarea-review-draft"), { target: { value: "" } });
    expect(screen.getByTestId("textarea-review-draft")).toHaveValue("");
    expect(screen.getByTestId("button-copy-review-text")).toBeDisabled();
    expect(screen.getByTestId("button-copy-and-open-google")).toBeDisabled();
    fireEvent.change(screen.getByTestId("textarea-review-draft"), { target: { value: "My edited words" } });
    expect(screen.getByTestId("textarea-review-draft")).toHaveValue("My edited words");
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, "clipboard", { configurable: true, value: { writeText } });
    const reservedTab = { opener: {}, location: { href: "" } } as unknown as Window;
    open.mockReturnValue(reservedTab);
    await userEvent.click(screen.getByTestId("button-copy-and-open-google"));
    await waitFor(() => expect(reservedTab.location.href).toBe(reviewSettings.googleReviewUrl));
    expect(writeText).toHaveBeenCalledWith("My edited words");
    expect(await screen.findByTestId("status-review-draft-copy")).toHaveTextContent("Draft copied");
    const openCalls = open.mock.calls.length;
    await userEvent.click(screen.getByTestId("button-copy-review-text"));
    await waitFor(()=>expect(writeText).toHaveBeenCalledTimes(2));
    expect(open.mock.calls).toHaveLength(openCalls);
    await userEvent.click(screen.getByTestId("button-generate-cafe-review"));
    expect(mutate).toHaveBeenCalledTimes(6);
    expect(mutate.mock.calls[5][0].data.rating).toBe(5);
  });

  it("opens Google even when copying an edited review draft fails", async () => {
    const draftSuccess: { callback?: (result: { reviewText: string; maxGenerations: number; remainingGenerations: number }) => void } = {};
    const mutate = vi.fn((payload) => {
      draftSuccess.callback?.({ reviewText: "A draft based on my visit.", maxGenerations: 3, remainingGenerations: 2 });
      return payload;
    });
    mocked.useGeneratePublicCafeReviewDraft.mockImplementation((options) => {
      draftSuccess.callback = options.mutation.onSuccess;
      return { mutate, isPending: false, isError: false };
    });
    Object.defineProperty(navigator, "clipboard", { configurable: true, value: { writeText: vi.fn().mockRejectedValue(new Error("denied")) } });
    const reservedTab = { opener: {}, location: { href: "" } } as unknown as Window;
    const open = vi.spyOn(window, "open").mockReturnValue(reservedTab);
    render(<CafeReviewsPage />);
    await userEvent.click(screen.getByTestId("button-review-rating-3"));
    await userEvent.click(screen.getByTestId("button-generate-cafe-review"));
    await screen.findByTestId("textarea-review-draft");
    fireEvent.change(screen.getByTestId("textarea-review-draft"), { target: { value: "My edited review." } });
    await userEvent.click(screen.getByTestId("button-copy-and-open-google"));
    await waitFor(() => expect(reservedTab.location.href).toBe(reviewSettings.googleReviewUrl));
    expect(open).toHaveBeenCalledWith("", "_blank");
    expect(await screen.findByTestId("status-review-draft-copy")).toHaveTextContent(/copy could not be completed/i);
  });

  it("offers only the two local games and keeps Memory Match on a 4 by 4 board", async () => {
    render(<CafeGamesPage />);
    const play = await screen.findByTestId("button-play-memory-match");
    expect(screen.getByTestId("button-play-tic-tac-toe")).toBeInTheDocument();
    expect(screen.queryByTestId("button-tic-tac-toe-square-0")).not.toBeInTheDocument();
    expect(screen.queryByTestId("button-memory-card-0")).not.toBeInTheDocument();
    fireEvent.click(play);
    const cards = await screen.findAllByTestId(/^button-memory-card-/);
    expect(cards).toHaveLength(16);
    expect(screen.queryByTestId("button-tic-tac-toe-square-0")).not.toBeInTheDocument();
    fireEvent.click(screen.getByTestId("button-back-to-arcade"));
    expect(screen.getByTestId("button-play-memory-match")).toHaveFocus();
    expect(screen.queryByText(/surprise/i)).not.toBeInTheDocument();
  });

  it("wires Tic-tac-toe play and reset locally", async () => {
    render(<CafeGamesPage />);
    fireEvent.click(await screen.findByTestId("button-play-tic-tac-toe"));
    const square = await screen.findByTestId("button-tic-tac-toe-square-0");
    await userEvent.click(square);
    expect(square).toHaveTextContent("X");
    expect(screen.getByTestId("status-tic-tac-toe")).toHaveTextContent("O to play");
    await userEvent.click(screen.getByTestId("button-reset-tic-tac-toe"));
    expect(square).toBeEmptyDOMElement();
    expect(screen.getByTestId("status-tic-tac-toe")).toHaveTextContent("X to play");
  });

  it("alternates Tic-tac-toe turns even when two moves arrive in one render batch", async () => {
    render(<CafeGamesPage />);
    fireEvent.click(await screen.findByTestId("button-play-tic-tac-toe"));
    const square0 = screen.getByTestId("button-tic-tac-toe-square-0");
    const square1 = screen.getByTestId("button-tic-tac-toe-square-1");
    act(() => {
      square0.click();
      square1.click();
    });
    expect(square0).toHaveTextContent("X");
    expect(square1).toHaveTextContent("O");
  });

  it("blocks a rapid third Memory Match reveal until the pair resolves", async () => {
    render(<CafeGamesPage />);
    fireEvent.click(await screen.findByTestId("button-play-memory-match"));
    await screen.findByTestId("button-memory-card-0");
    const card0 = screen.getByTestId("button-memory-card-0");
    const card1 = screen.getByTestId("button-memory-card-1");
    const card2 = screen.getByTestId("button-memory-card-2");
    fireEvent.click(card0);
    fireEvent.click(card1);
    fireEvent.click(card2);
    expect(card2).toHaveAttribute("aria-pressed", "false");
  });

  it("shows only enabled games and applies the published guest theme", async () => {
    mocked.useGetPublicCafeEngagement.mockReturnValue({data:{cafeName:"The Willow Room",brandColor:"#253c68",guestTheme:{secondary:"#e0e7f5",accent:"#d7a64a",background:"#f5f7fc"},games:{ticTacToe:false,memoryMatch:true}},isLoading:false,isError:false,refetch:vi.fn()});
    const {container}=render(<CafeGamesPage/>);
    expect(await screen.findByTestId("button-play-memory-match")).toBeInTheDocument();
    expect(screen.queryByTestId("button-play-tic-tac-toe")).not.toBeInTheDocument();
    expect(container.querySelector(".ga-page")).toHaveStyle({"--gv-primary":"#253c68","--gv-bg":"#f5f7fc"});
    expect(container.querySelector(".gu-header img")).toBeNull();
  });

  it("keeps management fields disabled for VIEW and lets OWNER/MANAGE choose password actions", async () => {
    const update = vi.fn((_variables, options) => options?.onSuccess?.(management));
    mocked.useUpdateCafeEngagementManagement.mockReturnValue({ mutate: update, isPending: false });
    render(<CafeEngagementManager profileId="cafe-1" canManage={false} />);
    expect(screen.getByTestId("status-cafe-engagement-permission")).toHaveTextContent("View only");
    expect(screen.getByTestId("toggle-cafe-game-tic-tac-toe")).toBeDisabled();
    expect(screen.queryByTestId("button-save-cafe-engagement")).not.toBeInTheDocument();
    cleanup();
    render(<CafeEngagementManager profileId="cafe-1" canManage />);
    expect(screen.getByTestId("notice-cafe-wifi-public-password")).toHaveTextContent(/anyone who opens/i);
    expect(screen.getByTestId("toggle-cafe-game-tic-tac-toe")).toBeEnabled();
    await userEvent.click(screen.getByTestId("button-wifi-password-set"));
    await userEvent.type(screen.getByTestId("input-cafe-wifi-password"), "new-secure-pass");
    await userEvent.click(screen.getByTestId("button-save-cafe-engagement"));
    await waitFor(() => expect(update).toHaveBeenCalled());
    const submitted = update.mock.calls[0][0].data;
    expect(submitted.wifi.passwordAction).toBe("SET");
    expect(submitted.wifi.password).toBe("new-secure-pass");
  });

  it("only exposes active campaign choices and offers full schedule controls", () => {
    render(<CafeEngagementManager profileId="cafe-1" canManage />);
    const campaignSelect = screen.getByTestId("select-cafe-review-campaign");
    expect(within(campaignSelect).getByRole("option", { name: "Spring" })).toBeInTheDocument();
    expect(within(campaignSelect).queryByRole("option", { name: "Archived" })).not.toBeInTheDocument();
    expect(screen.getByTestId("select-cafe-offer-schedule-offer-1")).toHaveValue("ONGOING");
    expect(screen.getByTestId("select-cafe-offer-status-offer-1")).toHaveValue("PUBLISHED");
  });

  it("supports keyword add, replacement, group ordering, and removal without foreign Cafe IDs", async () => {
    const update = vi.fn((_variables, options) => options?.onSuccess?.(management));
    mocked.useUpdateCafeEngagementManagement.mockReturnValue({ mutate: update, isPending: false });
    render(<CafeEngagementManager profileId="cafe-1" canManage />);
    await userEvent.type(screen.getByTestId("input-add-cafe-keyword-product_service"), "Rich crema");
    await userEvent.click(screen.getByTestId("button-add-cafe-keyword-product_service"));
    const added = screen.getByTestId("input-cafe-keyword-new-2");
    await userEvent.clear(added);
    await userEvent.type(added, "Silky crema");
    fireEvent.dragStart(screen.getByTestId("row-cafe-keyword-product_service-new-2"));
    fireEvent.drop(screen.getByTestId("row-cafe-keyword-product_service-kw-1"));
    await userEvent.click(screen.getByTestId("button-delete-cafe-keyword-kw-1"));
    await userEvent.click(screen.getByTestId("button-save-cafe-engagement"));
    const submitted = update.mock.calls[0][0].data;
    expect(submitted.reviewKeywords.filter((item) => item.category === "PRODUCT_SERVICE").map((item) => item.label)).toEqual(["Silky crema"]);
    expect(submitted.reviewKeywords.some((item) => item.id === "other-cafe-keyword")).toBe(false);
  });

  it("keeps CLEAR password actions free of password text and changes game flags independently", async () => {
    const update = vi.fn((_variables, options) => options?.onSuccess?.(management));
    mocked.useUpdateCafeEngagementManagement.mockReturnValue({ mutate: update, isPending: false });
    render(<CafeEngagementManager profileId="cafe-1" canManage />);
    await userEvent.click(screen.getByTestId("button-wifi-password-clear"));
    await userEvent.click(screen.getByTestId("toggle-cafe-game-memory-match"));
    await userEvent.click(screen.getByTestId("button-save-cafe-engagement"));
    const submitted = update.mock.calls[0][0].data;
    expect(submitted.wifi.passwordAction).toBe("CLEAR");
    expect(submitted.wifi).not.toHaveProperty("password");
    expect(submitted.games).toEqual({ ticTacToeEnabled: true, memoryMatchEnabled: true });
  });

  it("shows unavailable state with Back to Cafe for disabled utilities (404) and preserves retry for genuine 500 errors", () => {
    mocked.useGetPublicCafeOffers.mockReturnValue({
      data: undefined,
      isLoading: false,
      isError: true,
      error: { status: 404, data: { code: "NOT_FOUND", message: "Offers are turned off." } },
      refetch: vi.fn(),
    });
    render(<CafeOffersPage />);
    expect(screen.getByTestId("status-cafe-utility-unavailable")).toHaveTextContent("Offers are turned off.");
    expect(screen.getByTestId("button-back-to-cafe")).toHaveAttribute("href", "/cafe/willow-room");
    expect(screen.queryByTestId("button-retry-cafe-utility")).not.toBeInTheDocument();

    cleanup();
    const refetch = vi.fn();
    mocked.useGetPublicCafeOffers.mockReturnValue({
      data: undefined,
      isLoading: false,
      isError: true,
      error: { status: 503, data: { code: "SERVICE_UNAVAILABLE", message: "Temporary outage" } },
      refetch,
    });
    render(<CafeOffersPage />);
    expect(screen.getByTestId("error-cafe-utility")).toHaveTextContent("This guest feature could not be loaded.");
    expect(screen.getByTestId("button-retry-cafe-utility")).toBeInTheDocument();
  });

  it("shows server allowance-exhausted message on 429 review generation while keeping Write Your Own Review accessible", () => {
    mocked.useGeneratePublicCafeReviewDraft.mockReturnValue({
      mutate: vi.fn(),
      isPending: false,
      isError: true,
      error: {
        status: 429,
        data: {
          code: "AI_QUOTA_EXHAUSTED",
          message: "Review drafting allowance is exhausted for today.",
        },
      },
    });
    render(<CafeReviewsPage />);
    expect(screen.getByTestId("error-generate-cafe-review")).toHaveTextContent(
      "Review drafting allowance is exhausted for today.",
    );
    expect(screen.getByTestId("button-write-own-google")).toBeEnabled();
  });

  it("updates the Owner Wi-Fi saved-password indicator immediately after save without a page reload", async () => {
    mocked.useGetCafeEngagementManagement.mockReturnValue({
      data: { ...management, wifi: { ...management.wifi, hasPassword: false } },
      isLoading: false,
      isError: false,
      refetch: vi.fn(),
    });
    const update = vi.fn((_variables, options) =>
      options?.onSuccess?.({ ...management, wifi: { ...management.wifi, hasPassword: true } }),
    );
    mocked.useUpdateCafeEngagementManagement.mockReturnValue({ mutate: update, isPending: false });
    render(<CafeEngagementManager profileId="cafe-1" canManage />);
    expect(screen.getByTestId("status-cafe-wifi-password")).toHaveTextContent("No saved password is currently set.");
    await userEvent.click(screen.getByTestId("button-wifi-password-set"));
    await userEvent.type(screen.getByTestId("input-cafe-wifi-password"), "fresh-guest-pass");
    await userEvent.click(screen.getByTestId("button-save-cafe-engagement"));
    expect(screen.getByTestId("status-cafe-wifi-password")).toHaveTextContent("A saved password is set.");
  });
});
