import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { Route, Router } from "wouter";
import { memoryLocation } from "wouter/memory-location";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { CafeMenuItem, PublicCafeMenu } from "@workspace/api-client-react";

const apiMocks = vi.hoisted(() => ({
  getMenu: vi.fn(),
  getImage: vi.fn(),
  getPrivateImage: vi.fn(),
}));

vi.mock("@workspace/api-client-react", async (importOriginal) => {
  const actual =
    await importOriginal<typeof import("@workspace/api-client-react")>();
  return {
    ...actual,
    useGetPublicCafeMenu: apiMocks.getMenu,
    useGetPublicCafeMenuItemImage: apiMocks.getImage,
    useGetCafeMenuItemImage: apiMocks.getPrivateImage,
  };
});

import { PublicCafeMenu } from "./CafeMenu";

const variant = {
  id: "variant-1",
  label: "Regular",
  pricePaise: 12500,
  sortOrder: 0,
};

function dish(id: string, imageUrl: string | null): CafeMenuItem {
  return {
    id,
    categoryId: "category-1",
    name: `Dish ${id}`,
    description: "Made fresh for guests.",
    diet: "VEG",
    allergens: [],
    portionLabel: null,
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

  it("renders dishes with photos, without photos, and in a mixed menu", async () => {
    renderPublicMenu(
      [dish("photo-1", "/images/one"), dish("text-1", null), dish("photo-2", "/images/two")],
      ["photo-1", "photo-2"],
    );

    expect(await screen.findByText("Dish photo-1")).toBeInTheDocument();
    expect(screen.getByText("Dish text-1")).toBeInTheDocument();
    expect(screen.getByText("Dish photo-2")).toBeInTheDocument();
    await waitFor(() => expect(screen.getAllByRole("img")).toHaveLength(2));
    expect(screen.getByTestId("link-public-menu-item-text-1")).toBeInTheDocument();
    expect(screen.getAllByText("Made fresh for guests.")).toHaveLength(3);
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

  it("removes a failed photo rather than reserving empty image space", async () => {
    const { container } = renderPublicMenu([dish("photo-1", "/images/one")], ["photo-1"]);
    const image = await screen.findByRole("img", { name: "Dish photo-1" });

    fireEvent.error(image);

    await waitFor(() => expect(container.querySelectorAll("img")).toHaveLength(0));
    expect(screen.getByText("Dish photo-1")).toBeInTheDocument();
    expect(screen.queryByText(/placeholder/i)).not.toBeInTheDocument();
  });
});
