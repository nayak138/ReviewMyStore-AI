import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { Route, Router, Switch } from "wouter";
import { forgetGuestMenu, getGuestMenuReturn } from "./guestMenuState";
import { memoryLocation } from "wouter/memory-location";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { CafeMenuItem, PublicCafeMenu } from "@workspace/api-client-react";

const apiMocks = vi.hoisted(() => ({
  getMenu: vi.fn(),
  getDraftMenu: vi.fn(),
  getImage: vi.fn(),
  getPrivateImage: vi.fn(),
  reorderMutate: vi.fn(),
  updateItem: vi.fn(),
  requestImage: vi.fn(),
  finalizeImage: vi.fn(),
  compressImage: vi.fn(),
}));

vi.mock("@workspace/api-client-react", async (importOriginal) => {
  const actual =
    await importOriginal<typeof import("@workspace/api-client-react")>();
  const noopMutation = () => ({ mutate: vi.fn(), mutateAsync: vi.fn(), isPending: false });
  return {
    ...actual,
    useGetPublicCafeMenu: apiMocks.getMenu,
    useGetCafeRestaurantMenu: apiMocks.getDraftMenu,
    useGetPublicCafeMenuItemImage: apiMocks.getImage,
    useGetCafeMenuItemImage: apiMocks.getPrivateImage,
    useReorderCafeMenu: () => ({ mutate: apiMocks.reorderMutate, isPending: false }),
    useUpdateCafeRestaurantMenuSettings: noopMutation,
    useCreateCafeMenuCategory: noopMutation,
    useUpdateCafeMenuCategory: noopMutation,
    useDeleteCafeMenuCategory: noopMutation,
    useCreateCafeMenuItem: noopMutation,
    useUpdateCafeMenuItem: () => ({ mutate: apiMocks.updateItem, isPending: false }),
    useDeleteCafeMenuItem: noopMutation,
    useDuplicateCafeMenuItem: noopMutation,
    useRequestCafeMenuImageUpload: () => ({ mutateAsync: apiMocks.requestImage, isPending: false }),
    useFinalizeCafeMenuImageUpload: () => ({ mutateAsync: apiMocks.finalizeImage, isPending: false }),
    useRemoveCafeMenuItemImage: noopMutation,
    useCreateCafeChefSpecial: noopMutation,
    useUpdateCafeChefSpecial: noopMutation,
    useDeleteCafeChefSpecial: noopMutation,
    usePublishCafeRestaurantMenu: noopMutation,
  };
});

vi.mock("./cafeMenuImageCompression", async (importOriginal) => ({
  ...await importOriginal<typeof import("./cafeMenuImageCompression")>(),
  compressCafeMenuImage: apiMocks.compressImage,
}));

vi.mock("./CafeSurpriseMe", () => ({
  CafeSurpriseMeManager: () => "Waiter AI settings panel",
}));

import { CafeMenuManager, PublicCafeMenu } from "./CafeMenu";

const variant = {
  id: "variant-1",
  label: "Regular",
  pricePaise: 12500,
  sortOrder: 0,
  servesPeopleMin: null,
  servesPeopleMax: null,
  servingNote: null,
};

function dish(id: string, imageUrl: string | null): CafeMenuItem {
  return {
    id,
    categoryId: "category-1",
    name: `Dish ${id}`,
    description: "Made fresh for guests.",
    diet: "VEG",
    dietConfirmed: true,
    courseRole: null,
    allergens: [],
    portionLabel: null,
    servesPeopleMin: null,
    servesPeopleMax: null,
    servingNote: null,
    badge: null,
    available: true,
    sortOrder: 0,
    imageUrl,
    variants: [{ ...variant, id: `variant-${id}` }],
  };
}

function menu(items: CafeMenuItem[]): PublicCafeMenu {
  return {
    displayName: "Test Cafe",
    brandColor: "#253c68",
    guestTheme: { secondary: "#e0e7f5", accent: "#d7a64a", background: "#f5f7fc" },
    timeZone: "Asia/Kolkata",
    categories: [{ id: "category-1", name: "All day", sortOrder: 0, items }],
    chefSpecials: [],
    publication: { revision: 1, publishedAt: new Date("2026-12-14T00:00:00Z") },
  };
}

function renderPublicMenu(items: CafeMenuItem[], imageAvailableIds: string[]) {
  apiMocks.getMenu.mockReturnValue({
    data: menu(items),
    isLoading: false,
    isError: false,
    refetch: vi.fn(),
  });
  apiMocks.getImage.mockImplementation((_slug: string, itemId: string) => ({
    data: imageAvailableIds.includes(itemId)
      ? new Blob(["optimized webp"], { type: "image/webp" })
      : undefined,
  }));
  apiMocks.getPrivateImage.mockReturnValue({ data: undefined });
  const location = memoryLocation({ path: "/cafe/test-cafe/menu" });
  const view = render(
    <Router hook={location.hook}>
      <Route path="/cafe/:slug/menu" component={PublicCafeMenu} />
    </Router>,
  );
  return view;
}

describe("public Cafe menu image layouts", () => {
  beforeEach(() => {
    forgetGuestMenu("test-cafe");
    Object.defineProperty(URL, "createObjectURL", {
      configurable: true,
      value: vi.fn(() => "blob:optimized-menu-image"),
    });
    Object.defineProperty(URL, "revokeObjectURL", {
      configurable: true,
      value: vi.fn(),
    });
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("renders dishes with photos, without photos, and in a mixed menu using native img tags", async () => {
    apiMocks.getImage.mockClear();
    renderPublicMenu(
      [
        dish("photo-1", "/api/v1/public/cafes/test-cafe/menu/items/photo-1/image?v=aaa111"),
        dish("text-1", null),
        dish("photo-2", "/api/v1/public/cafes/test-cafe/menu/items/photo-2/image?v=bbb222"),
        dish("photo-3", "/api/v1/public/cafes/test-cafe/menu/items/photo-3/image?v=ccc333"),
        dish("photo-4", "/api/v1/public/cafes/test-cafe/menu/items/photo-4/image?v=ddd444"),
        dish("photo-5", "/api/v1/public/cafes/test-cafe/menu/items/photo-5/image?v=eee555"),
      ],
      [],
    );

    expect(await screen.findByText("Dish photo-1")).toBeInTheDocument();
    expect(screen.getByText("Dish text-1")).toBeInTheDocument();
    expect(apiMocks.getImage).not.toHaveBeenCalled();
    expect(URL.createObjectURL).not.toHaveBeenCalled();

    const img1 = screen.getByTestId("img-menu-item-photo-public-list-photo-1");
    const img5 = screen.getByTestId("img-menu-item-photo-public-list-photo-5");
    expect(img1).toHaveAttribute("src", "/api/v1/public/cafes/test-cafe/menu/items/photo-1/image?v=aaa111");
    expect(img1).toHaveAttribute("loading", "eager");
    expect(img1).toHaveAttribute("fetchpriority", "high");
    expect(img1).toHaveAttribute("width", "104");
    expect(img1).toHaveAttribute("height", "104");
    expect(img5).toHaveAttribute("loading", "lazy");
    expect(img5).toHaveAttribute("fetchpriority", "low");
    expect(screen.getAllByRole("img")).toHaveLength(5);
  });

  it("hides a failed public dish photo cleanly without blanking the menu or leaving empty space", async () => {
    apiMocks.getMenu.mockReturnValue({
      data: menu([dish("bad-image", "/images/bad?v=123")]),
      isLoading: false, isError: false, refetch: vi.fn(),
    });
    apiMocks.getPrivateImage.mockReturnValue({ data: undefined });
    const location = memoryLocation({ path: "/cafe/test-cafe/menu" });
    render(<Router hook={location.hook}><Route path="/cafe/:slug/menu" component={PublicCafeMenu} /></Router>);
    expect(await screen.findByText("Dish bad-image")).toBeInTheDocument();
    const img = screen.getByRole("img", { name: "Dish bad-image" });
    fireEvent.error(img);
    expect(screen.queryByRole("img", { name: "Dish bad-image" })).toBeNull();
    expect(screen.getByTestId("link-public-menu-item-bad-image").querySelector(".gm-dish-main--no-photo")).toBeInTheDocument();
    expect(URL.createObjectURL).not.toHaveBeenCalled();
  });

  it("lets photo-free dishes use the full row without image elements", async () => {
    const { container } = renderPublicMenu(
      [dish("text-1", null), dish("text-2", null)],
      [],
    );

    expect(await screen.findByText("Dish text-1")).toBeInTheDocument();
    expect(container.querySelectorAll("img")).toHaveLength(0);
    expect(container.querySelectorAll('[data-testid^="link-public-menu-item-"]')).toHaveLength(2);
  });

  it("shows short, long, and missing descriptions naturally and preserves full detail plus menu state", async () => {
    const longDescription =
      "Slow-roasted tomatoes with toasted sourdough, whipped ricotta, fresh basil, cracked pepper, and a bright finish from lemon zest.";
    const longDish: CafeMenuItem = {
      ...dish("long-copy", null),
      name: "Long description dish",
      description: longDescription,
      badge: "Chef’s pick",
      courseRole: "STARTER",
      servesPeopleMin: 2,
      servesPeopleMax: 3,
      servingNote: "One sharing bowl",
    };
    const shortDish: CafeMenuItem = {
      ...dish("short-copy", null),
      name: "Short description dish",
      description: "Freshly brewed tea.",
    };
    const missingDish: CafeMenuItem = {
      ...dish("missing-copy", null),
      name: "No description dish",
      description: "",
      servesPeopleMin: null,
      servesPeopleMax: null,
      servingNote: null,
    };
    apiMocks.getMenu.mockReturnValue({
      data: menu([longDish, shortDish, missingDish]),
      isLoading: false,
      isError: false,
      refetch: vi.fn(),
    });
    apiMocks.getImage.mockReturnValue({ data: undefined });
    apiMocks.getPrivateImage.mockReturnValue({ data: undefined });
    const loc = memoryLocation({ path: "/cafe/test-cafe/menu" });
    const scroll = vi.spyOn(window, "scrollTo").mockImplementation(() => {});
    const originalScrollY = Object.getOwnPropertyDescriptor(window, "scrollY");
    Object.defineProperty(window, "scrollY", { configurable: true, value: 420 });
    render(<Router hook={loc.hook}><Switch>
      <Route path="/cafe/:slug/menu/:itemId">{() => <PublicCafeMenu detail />}</Route>
      <Route path="/cafe/:slug/menu">{() => <PublicCafeMenu />}</Route>
    </Switch></Router>);

    const longCard = screen.getByTestId("link-public-menu-item-long-copy");
    expect(longCard.tagName).toBe("A");
    expect(longCard).toHaveAttribute("href", "/cafe/test-cafe/menu/long-copy");
    expect(longCard).toHaveAttribute("aria-label", "View Long description dish on Test Cafe menu");
    expect(longCard).toHaveClass("gm-dish");
    expect(longCard.querySelector(".gm-dish-main--no-photo")).toBeInTheDocument();
    expect(screen.getByTestId("text-public-menu-item-description-long-copy")).toHaveTextContent(longDescription);
    expect(screen.getByTestId("text-public-menu-item-description-long-copy")).toHaveClass("gm-description--clamped");
    expect(screen.getByTestId("text-public-menu-item-description-short-copy")).toHaveTextContent("Freshly brewed tea.");
    expect(screen.queryByTestId("text-public-menu-item-description-missing-copy")).toBeNull();
    expect(screen.getByTestId("text-public-menu-item-course-long-copy")).toHaveTextContent("STARTER");
    expect(screen.getByTestId("text-public-menu-item-serving-long-copy")).toHaveTextContent("Serves 2–3 people · One sharing bowl");
    expect(screen.getByTestId("text-public-menu-item-serving-long-copy").querySelector(".gm-serving-icon")).toBeInTheDocument();
    expect(screen.getByTestId("text-public-menu-item-serving-long-copy").querySelector(".gm-dish-open")).toBeInTheDocument();
    expect(screen.queryByTestId("text-public-menu-item-serving-short-copy")).toBeNull();
    expect(screen.getByTestId("link-public-menu-item-short-copy")).toHaveClass("gm-dish--no-serving");
    expect(screen.getByTestId("link-public-menu-item-short-copy").querySelector(".gm-dish-main--no-photo")).toBeInTheDocument();
    expect(screen.getByTestId("link-public-menu-item-short-copy").querySelector(".gm-dish-open--solo")).toBeInTheDocument();
    expect(screen.queryByTestId("text-public-menu-item-serving-missing-copy")).toBeNull();
    expect(screen.getByTestId("link-public-menu-item-missing-copy").querySelector(".gm-dish-open--solo")).toBeInTheDocument();

    fireEvent.change(screen.getByTestId("input-search-public-menu"), { target: { value: "Long description" } });
    fireEvent.click(screen.getByTestId("button-filter-public-menu-veg"));
    fireEvent.click(screen.getByTestId("button-filter-public-menu-category-category-1"));
    fireEvent.click(longCard);
    expect(screen.getByTestId("text-public-menu-item-detail-description-long-copy")).toHaveTextContent(longDescription);
    expect(getGuestMenuReturn("test-cafe")).toEqual({
      search: "Long description",
      diet: "VEG",
      category: "category-1",
      scroll: 420,
    });
    fireEvent.click(screen.getByTestId("link-back-to-public-menu-item-long-copy"));
    expect(screen.getByTestId("input-search-public-menu")).toHaveValue("Long description");
    expect(screen.getByTestId("button-filter-public-menu-veg")).toHaveAttribute("aria-pressed", "true");
    expect(screen.getByTestId("button-filter-public-menu-category-category-1")).toHaveAttribute("aria-pressed", "true");
    await waitFor(() => expect(scroll).toHaveBeenLastCalledWith(0, 420));
    scroll.mockRestore();
    if (originalScrollY) Object.defineProperty(window, "scrollY", originalScrollY);
    else delete (window as { scrollY?: number }).scrollY;
  });

  it("uses singular and plural category counts correctly", () => {
    renderPublicMenu([dish("one",null),dish("two",null)],[]);
    const count=screen.getByTestId("status-public-menu-category-count-category-1");
    expect(count).toHaveTextContent(/^2 dishes$/);
    fireEvent.change(screen.getByTestId("input-search-public-menu"),{target:{value:"Dish one"}});
    expect(count).toHaveTextContent(/^1 dish$/);
  });

  it("provides a clear no-results state and restores dishes when filters are cleared", async () => {
    renderPublicMenu([dish("text-1", null)], []);
    fireEvent.change(screen.getByTestId("input-search-public-menu"), { target: { value: "not a dish" } });
    expect(screen.getByTestId("status-public-menu-no-results")).toBeInTheDocument();
    expect(screen.queryByText("Dish text-1")).not.toBeInTheDocument();
    fireEvent.click(screen.getByTestId("button-reset-public-menu-filters"));
    expect(await screen.findByText("Dish text-1")).toBeInTheDocument();
    expect(screen.queryByTestId("status-public-menu-no-results")).not.toBeInTheDocument();
  });

  it("uses the published theme and a searchable category directory", () => {
    const {container}=renderPublicMenu([dish("text-1",null)],[]);
    expect(container.querySelector(".gm-page")).toHaveStyle({"--gv-primary":"#253c68","--gv-bg":"#f5f7fc"});
    fireEvent.click(screen.getByRole("button",{name:"All categories"}));
    const input=screen.getByRole("textbox",{name:"Find a category"});
    fireEvent.change(input,{target:{value:"not present"}});
    expect(screen.getByText("No matching categories.")).toBeInTheDocument();
    fireEvent.change(input,{target:{value:"all day"}});
    fireEvent.click(within(screen.getByRole("region",{name:"Searchable category directory"})).getByRole("button",{name:"All day",exact:true}));
    expect(screen.getByTestId("button-filter-public-menu-category-category-1")).toHaveAttribute("aria-pressed","true");
    expect(screen.queryByRole("textbox",{name:"Find a category"})).not.toBeInTheDocument();
  });

  it("restores query and diet after visiting a dish and returning", () => {
    apiMocks.getMenu.mockReturnValue({data:menu([dish("one",null),dish("two",null)]),isLoading:false,isError:false,refetch:vi.fn()});
    apiMocks.getImage.mockReturnValue({data:undefined});
    apiMocks.getPrivateImage.mockReturnValue({data:undefined});
    const loc=memoryLocation({path:"/cafe/test-cafe/menu"});
    const scroll=vi.spyOn(window,"scrollTo").mockImplementation(()=>{});
    render(<Router hook={loc.hook}><Switch>
      <Route path="/cafe/:slug/menu/:itemId">{()=> <PublicCafeMenu detail/>}</Route>
      <Route path="/cafe/:slug/menu">{()=> <PublicCafeMenu/>}</Route>
    </Switch></Router>);
    fireEvent.change(screen.getByTestId("input-search-public-menu"),{target:{value:"Dish one"}});
    fireEvent.click(screen.getByTestId("button-filter-public-menu-veg"));
    fireEvent.click(screen.getByTestId("button-filter-public-menu-category-category-1"));
    fireEvent.click(screen.getByTestId("link-public-menu-item-one"));
    expect(screen.getByTestId("article-public-menu-item-one")).toBeInTheDocument();
    fireEvent.click(screen.getByTestId("link-back-to-public-menu-item-one"));
    expect(screen.getByTestId("input-search-public-menu")).toHaveValue("Dish one");
    expect(screen.getByTestId("button-filter-public-menu-veg")).toHaveAttribute("aria-pressed","true");
    expect(screen.getByTestId("button-filter-public-menu-non-veg")).toHaveAttribute("aria-pressed","false");
    expect(screen.getByTestId("button-filter-public-menu-category-category-1")).toHaveAttribute("aria-pressed","true");
    expect(screen.queryByText("Dish two")).not.toBeInTheDocument();
    scroll.mockRestore();
  });

  it("removes a failed photo rather than reserving empty image space", async () => {
    const { container } = renderPublicMenu([dish("photo-1", "/images/one")], ["photo-1"]);
    const image = await screen.findByRole("img", { name: "Dish photo-1" });

    fireEvent.error(image);

    await waitFor(() => expect(container.querySelectorAll("img")).toHaveLength(0));
    expect(screen.getByText("Dish photo-1")).toBeInTheDocument();
    expect(screen.queryByText(/placeholder/i)).not.toBeInTheDocument();
  });

  it("renders dish detail pages with and without photos without empty placeholders", async () => {
    apiMocks.getMenu.mockReturnValue({
      data: menu([dish("photo-1", "/images/one"), dish("text-1", null)]),
      isLoading: false,
      isError: false,
      refetch: vi.fn(),
    });
    apiMocks.getImage.mockImplementation((_slug: string, itemId: string) => ({
      data: itemId === "photo-1" ? new Blob(["webp"], { type: "image/webp" }) : undefined,
    }));
    apiMocks.getPrivateImage.mockReturnValue({ data: undefined });

    const withPhotoLoc = memoryLocation({ path: "/cafe/test-cafe/menu/photo-1" });
    const withPhoto = render(
      <Router hook={withPhotoLoc.hook}>
        <Route path="/cafe/:slug/menu/:itemId">{() => <PublicCafeMenu detail />}</Route>
      </Router>,
    );
    expect(await withPhoto.findByRole("img", { name: "Dish photo-1" })).toBeInTheDocument();
    withPhoto.unmount();

    const withoutPhotoLoc = memoryLocation({ path: "/cafe/test-cafe/menu/text-1" });
    const withoutPhoto = render(
      <Router hook={withoutPhotoLoc.hook}>
        <Route path="/cafe/:slug/menu/:itemId">{() => <PublicCafeMenu detail />}</Route>
      </Router>,
    );
    expect(await withoutPhoto.findByText("Dish text-1")).toBeInTheDocument();
    expect(withoutPhoto.container.querySelectorAll("img[data-testid^=\"img-menu-item-photo-\"]")).toHaveLength(0);
    expect(screen.getByTestId("text-public-menu-item-detail-information-text-1")).toHaveTextContent("Vegetarian");
  });

  it("supports drag-and-drop category reordering and cross-category dish movement", () => {
    apiMocks.reorderMutate.mockReset();
    const catA = { id: "cat-a", name: "Starters", sortOrder: 0, items: [{ ...dish("dish-1", null), categoryId: "cat-a" }] };
    const catB = { id: "cat-b", name: "Mains", sortOrder: 1, items: [{ ...dish("dish-2", null), categoryId: "cat-b" }] };
    apiMocks.getDraftMenu.mockReturnValue({
      data: {
        profileId: "profile-1",
        timeZone: "Asia/Kolkata",
        categories: [catA, catB],
        chefSpecials: [],
        publication: null,
      },
      isLoading: false,
      isError: false,
      refetch: vi.fn(),
    });
    apiMocks.getPrivateImage.mockReturnValue({ data: undefined });
    apiMocks.getImage.mockReturnValue({ data: undefined });
    const qc = new QueryClient();
    const loc = memoryLocation({ path: "/cafe-restaurant" });
    render(
      <QueryClientProvider client={qc}>
        <Router hook={loc.hook}>
          <CafeMenuManager profileId="profile-1" slug="test-cafe" canManage />
        </Router>
      </QueryClientProvider>,
    );

    // Drag category A onto category B
    fireEvent.dragStart(screen.getByTestId("button-drag-menu-category-cat-a"));
    fireEvent.dragOver(screen.getByTestId("section-menu-category-cat-b"));
    fireEvent.drop(screen.getByTestId("section-menu-category-cat-b"));
    expect(apiMocks.reorderMutate).toHaveBeenCalledWith({
      profileId: "profile-1",
      data: {
        categoryIds: ["cat-b", "cat-a"],
        categories: [
          { categoryId: "cat-b", itemIds: ["dish-2"] },
          { categoryId: "cat-a", itemIds: ["dish-1"] },
        ],
      },
    });

    // Drag dish-1 from Starters onto Mains section (cross-category move)
    apiMocks.reorderMutate.mockReset();
    fireEvent.dragStart(screen.getByTestId("menu-item-dish-1"));
    fireEvent.dragOver(screen.getByTestId("section-menu-category-cat-b"));
    fireEvent.drop(screen.getByTestId("section-menu-category-cat-b"));
    expect(apiMocks.reorderMutate).toHaveBeenCalledWith({
      profileId: "profile-1",
      data: {
        categoryIds: ["cat-a", "cat-b"],
        categories: [
          { categoryId: "cat-a", itemIds: [] },
          { categoryId: "cat-b", itemIds: ["dish-2", "dish-1"] },
        ],
      },
    });
  });

  it("lets managers edit an imported dish description in the normal menu editor", () => {
    const importedDish = dish("imported", null);
    importedDish.description = "First non-empty spreadsheet description.";
    apiMocks.getDraftMenu.mockReturnValue({
      data: {
        profileId: "profile-1",
        timeZone: "Asia/Kolkata",
        categories: [{ id: "category-1", name: "Mains", sortOrder: 0, items: [importedDish] }],
        chefSpecials: [],
        publication: null,
      },
      isLoading: false,
      isError: false,
      refetch: vi.fn(),
    });
    apiMocks.getPrivateImage.mockReturnValue({ data: undefined });
    apiMocks.getImage.mockReturnValue({ data: undefined });
    render(
      <QueryClientProvider client={new QueryClient()}>
        <CafeMenuManager profileId="profile-1" slug="test-cafe" canManage />
      </QueryClientProvider>,
    );

    fireEvent.click(screen.getByTestId("button-edit-menu-item-imported"));
    const description = screen.getByTestId("input-menu-item-description") as HTMLTextAreaElement;
    expect(description.value).toBe("First non-empty spreadsheet description.");
    fireEvent.change(description, { target: { value: "Updated from the menu editor." } });
    fireEvent.click(screen.getByTestId("button-save-menu-item"));

    expect(apiMocks.updateItem).toHaveBeenCalledWith(expect.objectContaining({
      profileId: "profile-1",
      itemId: "imported",
      data: expect.objectContaining({ description: "Updated from the menu editor." }),
    }));
  });
});

describe("Import with AI entry point", () => {
  const renderManager = (canManage: boolean) => {
    apiMocks.getDraftMenu.mockReturnValue({
      data: { profileId: "profile-1", timeZone: "Asia/Kolkata", categories: [], chefSpecials: [], publication: null },
      isLoading: false, isError: false, refetch: vi.fn(),
    });
    apiMocks.getPrivateImage.mockReturnValue({ data: undefined });
    apiMocks.getImage.mockReturnValue({ data: undefined });
    const loc = memoryLocation({ path: "/cafe-restaurant" });
    render(
      <QueryClientProvider client={new QueryClient()}>
        <Router hook={loc.hook}>
          <CafeMenuManager profileId="profile-1" slug="test-cafe" canManage={canManage} />
        </Router>
      </QueryClientProvider>,
    );
  };

  it("is offered to managers only", () => {
    renderManager(false);
    expect(screen.queryByTestId("button-import-menu-with-ai")).toBeNull();
  });

  it("appears beside the menu actions for managers", () => {
    renderManager(true);
    expect(screen.getByTestId("button-import-menu-with-ai").textContent).toMatch(/Import with AI/);
  });
});

describe("Cafe menu manager sections", () => {
  beforeEach(() => {
    apiMocks.getDraftMenu.mockReturnValue({
      data: {
        profileId: "profile-1",
        timeZone: "Asia/Kolkata",
        categories: [],
        chefSpecials: [],
        publication: null,
      },
      isLoading: false,
      isError: false,
      refetch: vi.fn(),
    });
    apiMocks.getPrivateImage.mockReturnValue({ data: undefined });
    apiMocks.getImage.mockReturnValue({ data: undefined });
  });

  it("separates menu editing, menu settings, and Waiter AI settings", () => {
    render(
      <QueryClientProvider client={new QueryClient()}>
        <CafeMenuManager profileId="profile-1" slug="test-cafe" canManage />
      </QueryClientProvider>,
    );

    expect(screen.getByTestId("input-new-menu-category")).toBeVisible();
    expect(screen.queryByTestId("input-cafe-menu-time-zone")).toBeNull();
    expect(screen.queryByTestId("section-chef-special-settings")).toBeNull();
    expect(screen.queryByText("Waiter AI settings panel")).not.toBeVisible();

    fireEvent.click(screen.getByTestId("button-cafe-menu-view-settings"));
    expect(screen.getByTestId("input-cafe-menu-time-zone")).toBeVisible();
    expect(screen.getByTestId("section-chef-special-settings")).toBeVisible();
    expect(screen.queryByTestId("input-new-menu-category")).toBeNull();

    expect(screen.getByTestId("button-cafe-menu-view-surprise")).toHaveTextContent("Waiter AI");
    fireEvent.click(screen.getByTestId("button-cafe-menu-view-surprise"));
    expect(screen.getByText("Waiter AI settings panel")).toBeVisible();
    expect(screen.queryByTestId("input-cafe-menu-time-zone")).toBeNull();

    fireEvent.click(screen.getByTestId("button-cafe-menu-view-menu"));
    expect(screen.getByTestId("input-new-menu-category")).toBeVisible();
    expect(screen.getByTestId("button-cafe-menu-view-menu")).toHaveAttribute("aria-pressed", "true");
  });
});

describe("verified serving ranges in public menu and editor", () => {
  beforeEach(() => {
    forgetGuestMenu("test-cafe");
  });

  it("shows verified serving ranges, notes, course role, and portion labels on public menu and Dish Details", async () => {
    const sharingDish: CafeMenuItem = {
      ...dish("platter", null),
      name: "Mezze Platter",
      courseRole: "STARTER",
      portionLabel: "Large platter",
      servesPeopleMin: 2,
      servesPeopleMax: 4,
      servingNote: "Six pita triangles",
      variants: [
        {
          id: "v-half",
          label: "Half",
          pricePaise: 24000,
          sortOrder: 0,
          servesPeopleMin: 1,
          servesPeopleMax: 2,
          servingNote: "Three pita triangles",
        },
        {
          id: "v-full",
          label: "Full",
          pricePaise: 42000,
          sortOrder: 1,
          servesPeopleMin: null,
          servesPeopleMax: null,
          servingNote: null,
        },
      ],
    };
    const plainDish = dish("plain", null);

    const listView = renderPublicMenu([sharingDish, plainDish], []);
    expect(screen.getByTestId("text-public-menu-item-course-platter")).toHaveTextContent("STARTER");
    expect(screen.getByTestId("text-public-menu-item-portion-platter")).toHaveTextContent("Large platter");
    const servingLines = screen.getByTestId("text-public-menu-item-serving-platter").querySelectorAll(".gm-serving-line");
    expect(servingLines).toHaveLength(2);
    expect(servingLines[0]).toHaveTextContent("Half: Serves 1–2 people · Three pita triangles");
    expect(servingLines[1]).toHaveTextContent("Full: Serves 2–4 people · Six pita triangles");
    expect(screen.queryByTestId("text-public-menu-item-serving-plain")).toBeNull();
    listView.unmount();

    const detailLoc = memoryLocation({ path: "/cafe/test-cafe/menu/platter" });
    render(
      <Router hook={detailLoc.hook}>
        <Route path="/cafe/:slug/menu/:itemId">{() => <PublicCafeMenu detail />}</Route>
      </Router>,
    );
    expect(screen.getByTestId("text-public-menu-item-detail-course-platter")).toHaveTextContent("STARTER");
    expect(screen.getByTestId("text-public-menu-item-variant-serving-v-half")).toHaveTextContent("Serves 1–2 people · Three pita triangles");
    expect(screen.getByTestId("text-public-menu-item-variant-serving-v-full")).toHaveTextContent("Serves 2–4 people · Six pita triangles");
  });

  it("defaults new dish diet to unspecified and validates serving ranges in the menu editor", () => {
    apiMocks.getDraftMenu.mockReturnValue({
      data: {
        profileId: "profile-1",
        timeZone: "Asia/Kolkata",
        categories: [{ id: "category-1", name: "Mains", sortOrder: 0, items: [] }],
        chefSpecials: [],
        publication: null,
      },
      isLoading: false,
      isError: false,
      refetch: vi.fn(),
    });
    apiMocks.getPrivateImage.mockReturnValue({ data: undefined });
    apiMocks.getImage.mockReturnValue({ data: undefined });
    render(
      <QueryClientProvider client={new QueryClient()}>
        <CafeMenuManager profileId="profile-1" slug="test-cafe" canManage />
      </QueryClientProvider>,
    );

    fireEvent.click(screen.getByTestId("button-add-menu-item-category-1"));
    expect((screen.getByTestId("select-menu-item-diet") as HTMLSelectElement).value).toBe("");
    fireEvent.change(screen.getByTestId("input-menu-item-name"), { target: { value: "Thali" } });
    fireEvent.change(screen.getByTestId("input-menu-item-variant-price-new-category-1-0"), { target: { value: "250" } });
    fireEvent.change(screen.getByTestId("input-menu-item-serves-min"), { target: { value: "4" } });
    fireEvent.change(screen.getByTestId("input-menu-item-serves-max"), { target: { value: "2" } });
    fireEvent.click(screen.getByTestId("button-save-menu-item"));
    expect(screen.getByTestId("status-menu-serving-error")).toHaveTextContent(/minimum no greater than the maximum/i);
  });

  it("keeps unreviewed legacy suggestions editable but exposes no confirmation controls or preview claims", () => {
    apiMocks.updateItem.mockReset();
    const facts = { servesPeopleMin: 2, servesPeopleMax: 3, servingNote: "One sharing bowl", servingConfirmed: false };
    const corn: CafeMenuItem = {
      ...dish("corn", null), ...facts, name: "Crispy Corn", diet: "VEG", dietConfirmed: false,
      courseRole: "STARTER", courseRoleConfirmed: false, variants: [{ ...variant, ...facts }],
    };
    apiMocks.getDraftMenu.mockReturnValue({ data: {
      profileId: "profile-1", timeZone: "Asia/Kolkata", chefSpecials: [], publication: null,
      categories: [{ id: "category-1", name: "Continental", sortOrder: 0, items: [corn] }],
    } });
    render(<QueryClientProvider client={new QueryClient()}>
      <CafeMenuManager profileId="profile-1" slug="test-cafe" canManage />
    </QueryClientProvider>);
    const get = screen.getByTestId;
    fireEvent.click(get("button-toggle-private-menu-draft-preview"));
    expect(get("draft-preview-item-corn")).not.toHaveTextContent(/Serves|sharing bowl|starter|veg/i);
    fireEvent.click(get("button-edit-menu-item-corn"));
    for (const [prefix, suffix] of [["", ""], ["variant-", "-0"]]) {
      expect(get(`input-menu-item-${prefix}serves-min${suffix}`)).toHaveValue(2);
      expect(get(`input-menu-item-${prefix}serves-max${suffix}`)).toHaveValue(3);
      expect(get(`input-menu-item-${prefix}serving-note${suffix}`)).toHaveValue("One sharing bowl");
    }
    expect(get("select-menu-item-course-role")).toHaveValue("STARTER");
    for (const id of [
      "checkbox-menu-item-serving-confirmed",
      "checkbox-menu-item-variant-serving-confirmed-0",
      "checkbox-menu-item-course-confirmed",
      "checkbox-menu-item-diet-confirmed",
    ]) expect(() => get(id)).toThrow();
    fireEvent.change(get("input-menu-item-badge"), { target: { value: "New" } });
    fireEvent.click(get("button-save-menu-item"));
    expect(apiMocks.updateItem.mock.lastCall?.[0].data).toMatchObject({ ...facts, variants: [facts], courseRole: "STARTER", courseRoleConfirmed: false, dietConfirmed: false });
    fireEvent.change(get("input-menu-item-serving-note"), { target: { value: "Edited manager note" } });
    fireEvent.change(get("input-menu-item-variant-serves-max-0"), { target: { value: "4" } });
    fireEvent.change(get("select-menu-item-course-role"), { target: { value: "MAIN" } });
    fireEvent.change(get("select-menu-item-diet"), { target: { value: "NON_VEG" } });
    fireEvent.click(get("button-save-menu-item"));
    expect(apiMocks.updateItem.mock.lastCall?.[0].data).toMatchObject({ servingConfirmed: true, variants: [{ servesPeopleMax: 4, servingConfirmed: true }], courseRoleConfirmed: true, dietConfirmed: true });
    fireEvent.change(get("input-menu-item-serving-note"), { target: { value: "" } });
    fireEvent.click(get("button-save-menu-item"));
    expect(apiMocks.updateItem.mock.lastCall?.[0].data).toMatchObject({ servingNote: null, servingConfirmed: true, variants: [{ servesPeopleMax: 4, servingConfirmed: true }] });
  });

  it("does not lose legacy unverified facts on unrelated edits and accepts explicit value edits", () => {
    apiMocks.updateItem.mockReset();
    const unconfirmedDish: CafeMenuItem = {
      ...dish("unconfirmed-1", null),
      diet: "VEG",
      dietConfirmed: false,
      servesPeopleMin: 2,
      servesPeopleMax: 3,
      servingNote: "Six pieces",
      servingConfirmed: false,
    };
    apiMocks.getDraftMenu.mockReturnValue({
      data: {
        profileId: "profile-1",
        timeZone: "Asia/Kolkata",
        categories: [{ id: "category-1", name: "Mains", sortOrder: 0, items: [unconfirmedDish] }],
        chefSpecials: [],
        publication: null,
      },
      isLoading: false,
      isError: false,
      refetch: vi.fn(),
    });
    apiMocks.getPrivateImage.mockReturnValue({ data: undefined });
    apiMocks.getImage.mockReturnValue({ data: undefined });
    render(
      <QueryClientProvider client={new QueryClient()}>
        <CafeMenuManager profileId="profile-1" slug="test-cafe" canManage />
      </QueryClientProvider>,
    );

    fireEvent.click(screen.getByTestId("button-edit-menu-item-unconfirmed-1"));
    expect(screen.queryByTestId("checkbox-menu-item-diet-confirmed")).toBeNull();
    expect(screen.queryByTestId("checkbox-menu-item-serving-confirmed")).toBeNull();
    fireEvent.change(screen.getByTestId("input-menu-item-name"), { target: { value: "Renamed Dish" } });

    // Saving another field keeps unverified source facts stored for manager review.
    fireEvent.click(screen.getByTestId("button-save-menu-item"));
    expect(apiMocks.updateItem).toHaveBeenCalledWith(expect.objectContaining({
      profileId: "profile-1",
      itemId: "unconfirmed-1",
      data: expect.objectContaining({
        diet: "VEG",
        dietConfirmed: false,
        servesPeopleMin: 2,
        servesPeopleMax: 3,
        servingNote: "Six pieces",
        servingConfirmed: false,
      }),
    }));

    // Editing the serving value itself accepts it as manager-supplied data.
    apiMocks.updateItem.mockReset();
    fireEvent.change(screen.getByTestId("input-menu-item-serving-note"), { target: { value: "Reviewed six pieces" } });
    fireEvent.change(screen.getByTestId("select-menu-item-diet"), { target: { value: "NON_VEG" } });
    fireEvent.click(screen.getByTestId("button-save-menu-item"));
    expect(apiMocks.updateItem).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({
        servesPeopleMin: 2,
        servesPeopleMax: 3,
        servingNote: "Reviewed six pieces",
        servingConfirmed: true,
        diet: "NON_VEG",
        dietConfirmed: true,
      }),
    }));
  });
});

describe("Cafe menu badges, editor custom badge, serving typography, and two-toggle dietary filters", () => {
  beforeEach(() => {
    forgetGuestMenu("test-cafe");
  });

  it("renders independent badges in strict order on cards and detail views, without allergen-free claims when blank", () => {
    const fullDish: CafeMenuItem = {
      ...dish("full", null),
      name: "Brioche Toast",
      diet: "EGGETARIAN",
      dietConfirmed: true,
      badge: "Bestseller",
      allergens: ["Wheat", "Milk", "Eggs"],
      customBadge: "Weekend Only",
      servesPeopleMin: 1,
      servesPeopleMax: 2,
      servingNote: "Two thick slices",
    };
    const bareDish: CafeMenuItem = {
      ...dish("bare", null),
      name: "House Water",
      diet: "VEG",
      dietConfirmed: false,
      badge: null,
      allergens: [],
      customBadge: null,
      servesPeopleMin: 1,
      servesPeopleMax: 1,
      servingNote: null,
    };

    const listView = renderPublicMenu([fullDish, bareDish], []);
    const badges = screen.getByTestId("text-public-menu-item-badges-full");
    const children = Array.from(badges.children);
    expect(children).toHaveLength(4);
    expect(children[0]).toHaveClass("gm-diet-eggetarian");
    expect(children[0]).toHaveTextContent("Egg");
    expect(children[1]).toHaveClass("gm-badge");
    expect(children[1]).toHaveTextContent("Bestseller");
    expect(children[2]).toHaveClass("gm-allergen-badge");
    expect(children[2]).toHaveTextContent("Wheat, Milk, Eggs");
    expect(children[2]).not.toHaveTextContent("Allergens:");
    expect(children[3]).toHaveClass("gm-custom-badge");
    expect(children[3]).toHaveTextContent("Weekend Only");

    // Unconfirmed diet and absent badges produce no badge elements or allergen-free claims
    const bareBadges = screen.getByTestId("text-public-menu-item-badges-bare");
    expect(bareBadges.children).toHaveLength(0);
    expect(screen.queryByText(/allergen.?free/i)).toBeNull();

    // Serving typography: range + separator + note when both exist; no separator when only range exists
    const fullServing = screen.getByTestId("text-public-menu-item-serving-full");
    expect(fullServing.querySelector(".gm-serving-range")).toHaveTextContent("Serves 1–2 people");
    expect(fullServing.querySelector(".gm-serving-separator")).toHaveTextContent("·");
    expect(fullServing.querySelector(".gm-serving-note")).toHaveTextContent("Two thick slices");

    const bareServing = screen.getByTestId("text-public-menu-item-serving-bare");
    expect(bareServing.querySelector(".gm-serving-range")).toHaveTextContent("Serves 1 person");
    expect(bareServing.querySelector(".gm-serving-separator")).toBeNull();
    expect(bareServing.querySelector(".gm-serving-note")).toBeNull();
    listView.unmount();

    const detailLoc = memoryLocation({ path: "/cafe/test-cafe/menu/full" });
    render(
      <Router hook={detailLoc.hook}>
        <Route path="/cafe/:slug/menu/:itemId">{() => <PublicCafeMenu detail />}</Route>
      </Router>,
    );
    const detailBadges = screen.getByTestId("text-public-menu-item-detail-information-full");
    const detailChildren = Array.from(detailBadges.children);
    expect(detailChildren.map((el) => el.className)).toEqual([
      "gm-diet gm-diet-eggetarian",
      "gm-badge",
      "gm-allergen-badge",
      "gm-custom-badge",
    ]);
    expect(detailChildren[0]).toHaveTextContent("Eggetarian");
    expect(detailChildren[2]).toHaveTextContent("Wheat, Milk, Eggs");
    expect(detailChildren[2]).not.toHaveTextContent("Allergens:");
    expect(detailChildren[3]).toHaveTextContent("Weekend Only");
  });

  it("uses exactly two toggle buttons (Veg and Non-Veg) with Egg grouped under Non-Veg and unconfirmed diets excluded", () => {
    const items: CafeMenuItem[] = [
      { ...dish("veg-1", null), name: "Paneer Tikka", diet: "VEG", dietConfirmed: true },
      { ...dish("nonveg-1", null), name: "Chicken Roast", diet: "NON_VEG", dietConfirmed: true },
      { ...dish("egg-1", null), name: "Masala Omelette", diet: "EGGETARIAN", dietConfirmed: true },
      { ...dish("unconfirmed-1", null), name: "Mystery Soup", diet: "VEG", dietConfirmed: false },
      { ...dish("unknown-1", null), name: "House Special", diet: null, dietConfirmed: false },
    ];
    renderPublicMenu(items, []);

    const filterGroup = screen.getByRole("group", { name: "Dietary filters" });
    const buttons = within(filterGroup).getAllByRole("button");
    expect(buttons).toHaveLength(2);
    const vegBtn = screen.getByTestId("button-filter-public-menu-veg");
    const nonVegBtn = screen.getByTestId("button-filter-public-menu-non-veg");
    expect(vegBtn).toHaveAttribute("aria-pressed", "false");
    expect(nonVegBtn).toHaveAttribute("aria-pressed", "false");

    // Neither selected shows all 5 dishes
    expect(screen.getByText("Paneer Tikka")).toBeInTheDocument();
    expect(screen.getByText("Chicken Roast")).toBeInTheDocument();
    expect(screen.getByText("Masala Omelette")).toBeInTheDocument();
    expect(screen.getByText("Mystery Soup")).toBeInTheDocument();
    expect(screen.getByText("House Special")).toBeInTheDocument();

    // Select Veg: only confirmed Veg
    fireEvent.click(vegBtn);
    expect(vegBtn).toHaveAttribute("aria-pressed", "true");
    expect(nonVegBtn).toHaveAttribute("aria-pressed", "false");
    expect(screen.getByText("Paneer Tikka")).toBeInTheDocument();
    expect(screen.queryByText("Chicken Roast")).toBeNull();
    expect(screen.queryByText("Masala Omelette")).toBeNull();
    expect(screen.queryByText("Mystery Soup")).toBeNull();
    expect(screen.queryByText("House Special")).toBeNull();

    // Switch directly to Non-Veg: includes confirmed Non-Veg + confirmed Egg (retaining Egg badge)
    fireEvent.click(nonVegBtn);
    expect(vegBtn).toHaveAttribute("aria-pressed", "false");
    expect(nonVegBtn).toHaveAttribute("aria-pressed", "true");
    expect(screen.queryByText("Paneer Tikka")).toBeNull();
    expect(screen.getByText("Chicken Roast")).toBeInTheDocument();
    expect(screen.getByText("Masala Omelette")).toBeInTheDocument();
    expect(screen.getByTestId("text-public-menu-item-badges-egg-1")).toHaveTextContent("Egg");
    expect(screen.queryByText("Mystery Soup")).toBeNull();
    expect(screen.queryByText("House Special")).toBeNull();

    // Click Non-Veg again to clear
    fireEvent.click(nonVegBtn);
    expect(nonVegBtn).toHaveAttribute("aria-pressed", "false");
    expect(screen.getByText("Paneer Tikka")).toBeInTheDocument();
    expect(screen.getByText("Mystery Soup")).toBeInTheDocument();
  });

  it("removes Portion Label from the dish editor, supports optional Custom Badge with blue preview, and preserves legacy portionLabel", () => {
    apiMocks.updateItem.mockReset();
    const legacyDish: CafeMenuItem = {
      ...dish("legacy-1", null),
      name: "Classic Croissant",
      portionLabel: "Legacy 120g",
      badge: "Fresh",
      customBadge: "Morning Batch",
      allergens: ["Wheat", "Milk"],
    };
    apiMocks.getDraftMenu.mockReturnValue({
      data: {
        profileId: "profile-1",
        timeZone: "Asia/Kolkata",
        categories: [{ id: "category-1", name: "Bakery", sortOrder: 0, items: [legacyDish] }],
        chefSpecials: [],
        publication: null,
      },
      isLoading: false,
      isError: false,
      refetch: vi.fn(),
    });
    apiMocks.getPrivateImage.mockReturnValue({ data: undefined });
    apiMocks.getImage.mockReturnValue({ data: undefined });
    render(
      <QueryClientProvider client={new QueryClient()}>
        <CafeMenuManager profileId="profile-1" slug="test-cafe" canManage />
      </QueryClientProvider>,
    );

    // Draft preview shows customBadge
    fireEvent.click(screen.getByTestId("button-toggle-private-menu-draft-preview"));
    expect(screen.getByTestId("draft-preview-item-custom-badge-legacy-1")).toHaveTextContent("Morning Batch");
    const draftAllergenBadge = within(screen.getByTestId("draft-preview-item-badges-legacy-1")).getByText("Wheat, Milk");
    expect(draftAllergenBadge).toHaveClass("gm-allergen-badge");
    expect(draftAllergenBadge).not.toHaveTextContent("Allergens:");

    // Open editor: no Portion Label input, Custom Badge input + blue preview present
    fireEvent.click(screen.getByTestId("button-edit-menu-item-legacy-1"));
    expect(screen.queryByLabelText(/portion label/i)).toBeNull();
    const customInput = screen.getByTestId("input-menu-item-custom-badge") as HTMLInputElement;
    expect(customInput.value).toBe("Morning Batch");
    expect(screen.getByTestId("preview-menu-item-custom-badge")).toHaveTextContent("Morning Batch");

    // Clear Custom Badge to blank and save: sends customBadge: null while preserving legacy portionLabel
    fireEvent.change(customInput, { target: { value: "   " } });
    fireEvent.click(screen.getByTestId("button-save-menu-item"));
    expect(apiMocks.updateItem).toHaveBeenCalledWith(expect.objectContaining({
      profileId: "profile-1",
      itemId: "legacy-1",
      data: expect.objectContaining({
        portionLabel: "Legacy 120g",
        badge: "Fresh",
        customBadge: null,
      }),
    }));
  });
});


describe("Cafe manager photo upload recovery", () => {
  const originalPhoto = new File(["source photo"], "dish.jpg", { type: "image/jpeg" });
  const optimizedPhoto = new File([new Uint8Array(10_000)], "dish.webp", { type: "image/webp" });
  const optimized = { file: optimizedPhoto, bytes: optimizedPhoto.size, width: 320, height: 320, targetReached: true };

  beforeEach(() => {
    apiMocks.getDraftMenu.mockReturnValue({
      data: {
        profileId: "profile-1", timeZone: "Asia/Kolkata", chefSpecials: [], publication: null,
        categories: [{ id: "category-1", name: "All day", sortOrder: 0, items: [dish("upload-1", null)] }],
      },
      isLoading: false, isError: false, refetch: vi.fn(),
    });
    apiMocks.getPrivateImage.mockReturnValue({ data: undefined });
    apiMocks.getImage.mockReturnValue({ data: undefined });
    apiMocks.compressImage.mockReset().mockResolvedValue(optimized);
    apiMocks.requestImage.mockReset().mockResolvedValue({ uploadURL: "https://example.test/photo", objectPath: "/objects/test" });
    apiMocks.finalizeImage.mockReset().mockResolvedValue({ imageUrl: "/test/image", storedBytes: 9_800, width: 320, height: 320 });
    Object.defineProperty(URL, "createObjectURL", { configurable: true, value: vi.fn(() => "blob:optimized-menu-image") });
    Object.defineProperty(URL, "revokeObjectURL", { configurable: true, value: vi.fn() });
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue({ ok: true, status: 200 }));
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  function renderPhotoManager() {
    render(<QueryClientProvider client={new QueryClient()}>
      <CafeMenuManager profileId="profile-1" slug="test-cafe" canManage />
    </QueryClientProvider>);
    return screen.getByTestId("menu-item-upload-1");
  }

  it("keeps the preview and confirm action beside the selected dish and saves the optimized WebP", async () => {
    const row = renderPhotoManager();
    fireEvent.change(within(row).getByTestId("input-menu-item-photo-upload-1"), { target: { files: [originalPhoto] } });
    expect(await within(row).findByTestId("panel-optimized-menu-photo-upload-1")).toBeInTheDocument();
    expect(apiMocks.requestImage).not.toHaveBeenCalled();
    fireEvent.click(within(row).getByTestId("button-confirm-menu-photo-upload-1"));
    expect(await within(row).findByTestId("status-finalized-menu-photo-upload-1")).toHaveTextContent("Stored photo:");
    expect(apiMocks.requestImage).toHaveBeenCalledWith({ profileId: "profile-1", itemId: "upload-1", data: { name: "dish.webp", size: 10_000, contentType: "image/webp" } });
    expect(fetch).toHaveBeenCalledWith("https://example.test/photo", { method: "PUT", headers: { "Content-Type": "image/webp" }, body: optimizedPhoto });
    expect(apiMocks.finalizeImage).toHaveBeenCalledWith({ profileId: "profile-1", itemId: "upload-1", data: { objectPath: "/objects/test" } });
  });

  it("keeps the page usable and allows upload if object URL preview creation throws", async () => {
    vi.mocked(URL.createObjectURL).mockImplementation(() => { throw new TypeError("Invalid object URL"); });
    const row = renderPhotoManager();
    fireEvent.change(within(row).getByTestId("input-menu-item-photo-upload-1"), { target: { files: [originalPhoto] } });
    expect(await within(row).findByText(/Preview unavailable/)).toBeInTheDocument();
    expect(screen.getByText("Dish upload-1")).toBeInTheDocument();
    fireEvent.click(within(row).getByTestId("button-confirm-menu-photo-upload-1"));
    expect(await within(row).findByTestId("status-finalized-menu-photo-upload-1")).toBeInTheDocument();
  });

  it("shows a failed upload beside the selected dish, does not finalize it, and allows retry", async () => {
    vi.mocked(fetch).mockResolvedValueOnce({ ok: false, status: 403 } as Response);
    const row = renderPhotoManager();
    fireEvent.change(within(row).getByTestId("input-menu-item-photo-upload-1"), { target: { files: [originalPhoto] } });
    fireEvent.click(await within(row).findByTestId("button-confirm-menu-photo-upload-1"));
    expect(await within(row).findByTestId("status-menu-photo-upload-error-upload-1")).toHaveTextContent("HTTP 403");
    expect(apiMocks.finalizeImage).not.toHaveBeenCalled();
    fireEvent.click(within(row).getByTestId("button-confirm-menu-photo-upload-1"));
    expect(await within(row).findByTestId("status-finalized-menu-photo-upload-1")).toBeInTheDocument();
  });

  it("shows failed optimization beside the selected dish without requesting an upload", async () => {
    apiMocks.compressImage.mockRejectedValueOnce(new Error("The selected image could not be opened."));
    const row = renderPhotoManager();
    fireEvent.change(within(row).getByTestId("input-menu-item-photo-upload-1"), { target: { files: [originalPhoto] } });
    expect(await within(row).findByTestId("status-menu-photo-error")).toHaveTextContent("The selected image could not be opened.");
    expect(apiMocks.requestImage).not.toHaveBeenCalled();
    expect(screen.getByText("Dish upload-1")).toBeInTheDocument();
  });

  it("anchors the hidden file input to the dish label and allows immediate retry after a failed photo without losing search state", async () => {
    apiMocks.compressImage
      .mockRejectedValueOnce(new Error("The selected image could not be opened."))
      .mockResolvedValueOnce(optimized);
    const row = renderPhotoManager();
    const label = within(row).getByTestId("label-menu-item-photo-upload-1");
    expect(label.className).toContain("relative");
    const search = screen.getByTestId("input-search-draft-menu");
    fireEvent.change(search, { target: { value: "upload-1" } });

    fireEvent.change(within(row).getByTestId("input-menu-item-photo-upload-1"), { target: { files: [originalPhoto] } });
    expect(await within(row).findByTestId("status-menu-photo-error")).toHaveTextContent("The selected image could not be opened.");
    expect((search as HTMLInputElement).value).toBe("upload-1");

    fireEvent.change(within(row).getByTestId("input-menu-item-photo-upload-1"), { target: { files: [originalPhoto] } });
    expect(await within(row).findByTestId("panel-optimized-menu-photo-upload-1")).toBeInTheDocument();
    expect((search as HTMLInputElement).value).toBe("upload-1");
  });

  it("surfaces reload-surviving Development diagnostics for an interrupted photo step without logging filenames or credentials", () => {
    window.sessionStorage.setItem(
      "rms_dev_menu_photo_diag_v1",
      JSON.stringify({
        attemptId: "p-test",
        inFlight: true,
        lastStep: "decode_started",
        updatedAt: "2026-12-20T12:00:00.000Z",
        steps: [
          { step: "picker_clicked", ts: "2026-12-20T11:59:58.000Z" },
          { step: "file_selected", ts: "2026-12-20T11:59:59.000Z", mimeCategory: "jpeg", sizeBucket: "<5MB" },
          { step: "decode_started", ts: "2026-12-20T12:00:00.000Z", megapixelBucket: "12-50MP" },
        ],
      }),
    );
    renderPhotoManager();
    const banner = screen.getByTestId("banner-dev-photo-diagnostics");
    expect(banner).toHaveTextContent("decode_started");
    expect(banner).toHaveTextContent("picker_clicked → file_selected → decode_started");
    expect(banner.textContent).not.toContain("dish.jpg");
    fireEvent.click(screen.getByTestId("button-dismiss-dev-photo-diagnostics"));
    expect(screen.queryByTestId("banner-dev-photo-diagnostics")).not.toBeInTheDocument();
    expect(window.sessionStorage.getItem("rms_dev_menu_photo_diag_v1")).toBeNull();
  });
});
