import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen, fireEvent } from "@testing-library/react";
import PublicCafe from "./PublicCafe";

const mocked = vi.hoisted(() => ({
  slug: "saffron-courtyard",
  useGetPublicCafeRestaurant: vi.fn(),
  useGetPublicCafeSurpriseMeSettings: vi.fn(),
  track: vi.fn(),
}));

vi.mock("wouter", () => ({
  useParams: () => ({ slug: mocked.slug }),
  Link: ({ children, href, ...rest }: { children: React.ReactNode; href: string }) => (
    <a href={href} {...rest}>{children}</a>
  ),
}));
vi.mock("@/components/cafe-restaurant/CafePublicActions", () => ({ CafePublicActions: () => null }));
vi.mock("./cafeAnalyticsTracker", () => ({ trackCafeAnalyticsEvent: mocked.track }));
vi.mock("@workspace/api-client-react", () => ({
  getGetPublicCafeRestaurantQueryKey: (slug: string) => ["public-cafe", slug],
  getGetPublicCafeSurpriseMeSettingsQueryKey: (slug: string) => ["public-surprise", slug],
  getGetPublicCafeEngagementQueryKey: (slug: string) => ["public-engagement", slug],
  useGetPublicCafeRestaurant: mocked.useGetPublicCafeRestaurant,
  useGetPublicCafeSurpriseMeSettings: mocked.useGetPublicCafeSurpriseMeSettings,
  useGetPublicCafeEngagement: () => ({ isSuccess: false, data: undefined }),
}));

function cafeData(displayName = "Saffron Courtyard") {
  return {
    displayName,
    brandColor: null,
    coverUrl: null,
    logoUrl: null,
    welcomeMessage: null,
    description: null,
    xUrl: null,
    youtubeUrl: null,
    businessContact: { address: null, placeImageUrl: null },
    features: { menu: true, surpriseMe: false, wifi: false, games: false, googleReviews: false, offers: false },
  };
}

function loaded(data = cafeData()) {
  return { data, isLoading: false, isError: false, refetch: vi.fn() };
}

const cafeOpenCalls = () => mocked.track.mock.calls.filter(([, eventType]) => eventType === "cafe_open");

describe("PublicCafe cafe_open instrumentation", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocked.slug = "saffron-courtyard";
    mocked.useGetPublicCafeSurpriseMeSettings.mockReturnValue({ isSuccess: false, data: undefined });
  });
  afterEach(() => cleanup());

  it("brands the recommendation tile as Waiter AI without changing the existing guest route or enablement gate", () => {
    const data = cafeData();
    mocked.useGetPublicCafeRestaurant.mockReturnValue(loaded({ ...data, features: { ...data.features, surpriseMe: true } }));
    const view = render(<PublicCafe />);
    expect(screen.queryByTestId("tile-public-cafe-feature-surpriseMe")).toBeNull();
    mocked.useGetPublicCafeSurpriseMeSettings.mockReturnValue({ isSuccess: true, data: {} });
    view.rerender(<PublicCafe />);
    const tile = screen.getByTestId("tile-public-cafe-feature-surpriseMe");
    expect(tile).toHaveTextContent("Waiter AI");
    expect(tile).toHaveTextContent("Find your perfect meal");
    expect(tile).toHaveAttribute("href", "/cafe/saffron-courtyard/surprise-me");
    expect(screen.queryByText("Surprise Me")).toBeNull();
  });

  it("only shows published hours and identifies overnight closing times", () => {
    mocked.useGetPublicCafeRestaurant.mockReturnValue(loaded());
    const view = render(<PublicCafe />);
    expect(screen.queryByLabelText("Opening hours")).toBeNull();
    const operatingHours = ["MONDAY","TUESDAY","WEDNESDAY","THURSDAY","FRIDAY","SATURDAY","SUNDAY"]
      .map((day, index) => ({day, closed: index !== 0, opensAt: index ? null : "21:30", closesAt: index ? null : "01:00"}));
    mocked.useGetPublicCafeRestaurant.mockReturnValue({...loaded(), data:{...cafeData(), operatingHours}});
    view.rerender(<PublicCafe />);
    expect(screen.getByText("9:30 PM – 1:00 AM (next day)")).toBeInTheDocument();
    expect(screen.getAllByText("Closed")).toHaveLength(6);
  });

  it("does not count while loading or on error, and counts once after the page loads", () => {
    mocked.useGetPublicCafeRestaurant.mockReturnValue({ data: undefined, isLoading: true, isError: false, refetch: vi.fn() });
    const view = render(<PublicCafe />);
    expect(cafeOpenCalls()).toHaveLength(0);

    mocked.useGetPublicCafeRestaurant.mockReturnValue({ data: undefined, isLoading: false, isError: true, refetch: vi.fn() });
    view.rerender(<PublicCafe />);
    expect(cafeOpenCalls()).toHaveLength(0);

    mocked.useGetPublicCafeRestaurant.mockReturnValue(loaded());
    view.rerender(<PublicCafe />);
    expect(cafeOpenCalls()).toEqual([["saffron-courtyard", "cafe_open"]]);
  });

  it("does not count again on re-renders, refetches, or retries that return new data objects", () => {
    mocked.useGetPublicCafeRestaurant.mockReturnValue(loaded());
    const view = render(<PublicCafe />);
    for (let i = 0; i < 5; i += 1) {
      // Each refetch/retry yields a fresh data reference.
      mocked.useGetPublicCafeRestaurant.mockReturnValue(loaded(cafeData()));
      view.rerender(<PublicCafe />);
    }
    expect(cafeOpenCalls()).toHaveLength(1);
  });

  it("removes the cover container when the image fails and keeps the name semantic only", () => {
    mocked.useGetPublicCafeRestaurant.mockReturnValue(loaded({ ...cafeData(), coverUrl: "/broken.jpg" } as unknown as ReturnType<typeof cafeData>));
    const { container } = render(<PublicCafe />);
    const image = container.querySelector(".gv-cover img");
    expect(image).not.toBeNull();
    fireEvent.error(image!);
    expect(container.querySelector(".gv-cover")).toBeNull();
    expect(screen.getByTestId("cafe-guest-hero")).toHaveClass("gv-hero--fallback");
    expect(screen.getByTestId("text-public-cafe-name").parentElement).toHaveClass("gv-visually-hidden");
    expect(screen.getByTestId("tile-public-cafe-feature-menu")).toHaveTextContent("Explore Our Menu");
    expect(screen.queryByText("What would you like to have today?")).not.toBeInTheDocument();
    expect(cafeOpenCalls()).toHaveLength(1);
  });

  it("keeps the lower menu action in document flow after the contact region", () => {
    mocked.useGetPublicCafeRestaurant.mockReturnValue(loaded());
    const {container}=render(<PublicCafe/>);
    const body=container.querySelector(".gv-body");
    const dock=screen.getByRole("navigation",{name:"Guest navigation"});
    expect(body).toContainElement(dock);
    expect(dock.querySelector("a")).toHaveAttribute("href","/cafe/saffron-courtyard/menu");
  });

  it("uses only uploaded covers and does not invent ratings", () => {
    mocked.useGetPublicCafeRestaurant.mockReturnValue(loaded({...cafeData(),businessContact:{address:null,placeImageUrl:"/place.jpg"}} as unknown as ReturnType<typeof cafeData>));
    const {container}=render(<PublicCafe/>);
    expect(container.querySelector(".gv-cover")).toBeNull();
    expect(screen.queryByTestId("text-cafe-google-rating")).toBeNull();
    expect(screen.getByTestId("cafe-guest-hero")).toBeInTheDocument();
    expect(screen.getByTestId("text-public-cafe-name").parentElement).toHaveClass("gv-visually-hidden");
  });

  it("never adds a cafe logo, a platform logo, or a tagline on top of artwork", () => {
    mocked.useGetPublicCafeRestaurant.mockReturnValue(loaded({
      ...cafeData(), coverUrl: "/hero.jpg", logoUrl: "/old-logo.png", welcomeMessage: "Old tagline"
    } as unknown as ReturnType<typeof cafeData>));
    const { container } = render(<PublicCafe />);
    const hero = screen.getByTestId("cafe-guest-hero");
    expect(hero.querySelectorAll("img")).toHaveLength(1);
    expect(container.querySelector(".gv-cover img")).toHaveAttribute("src", "/hero.jpg");
    expect(screen.getByTestId("text-public-cafe-name").parentElement).toHaveClass("gv-visually-hidden");
    expect(screen.queryByText("Old tagline")).not.toBeInTheDocument();
  });

  it("counts a new open when the guest navigates to a different Cafe", () => {
    mocked.useGetPublicCafeRestaurant.mockReturnValue(loaded());
    const view = render(<PublicCafe />);
    mocked.slug = "other-cafe";
    mocked.useGetPublicCafeRestaurant.mockReturnValue(loaded(cafeData("Other Cafe")));
    view.rerender(<PublicCafe />);
    expect(cafeOpenCalls()).toEqual([
      ["saffron-courtyard", "cafe_open"],
      ["other-cafe", "cafe_open"],
    ]);
  });
});
