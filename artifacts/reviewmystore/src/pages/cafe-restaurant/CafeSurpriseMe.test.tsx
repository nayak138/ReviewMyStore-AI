import { describe, expect, it, vi, beforeEach } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { ReactNode } from "react";

const createMutate = vi.fn();
const revalidateMutate = vi.fn();
const updateMutate = vi.fn();

const mockState = {
  publicSettings: {
    cafeName: "Spice Garden",
    brandColor: "#253c68",
    guestTheme: { secondary: "#e0e7f5", accent: "#d7a64a", background: "#f5f7fc" },
    minPartySize: 1,
    maxPartySize: 10,
    minBudgetPaise: 10_000,
    maxBudgetPaise: 500_000,
    allowedDiets: ["VEG", "NON_VEG", "BOTH"] as const,
    mealStyles: ["FULL_MEAL", "SNACKS", "BEVERAGES", "ANYTHING"] as const,
    customPreferencesEnabled: true,
    quickRequests: ["No rice", "Two mocktails"],
    taxInclusiveConfirmed: false,
    allergenOptions: ["peanut", "milk"],
    menuRevision: 3,
  },
  management: {
    profileId: "profile-1",
    canManage: true,
    settingsVersion: 2,
    settings: {
      enabled: false,
      customPreferencesEnabled: true,
      quickRequests: ["No rice", "Two mocktails"],
      minPartySize: 1,
      maxPartySize: 10,
      minBudgetPaise: 10_000,
      maxBudgetPaise: 500_000,
      allowedDiets: ["VEG", "NON_VEG", "BOTH"],
      mealStyles: ["FULL_MEAL", "SNACKS", "BEVERAGES", "ANYTHING"],
      excludedCategoryIds: [],
      excludedItemIds: [],
      prioritizeChefSpecials: true,
      preferCategoryDiversity: true,
      taxInclusiveConfirmed: false,
      categoryMetadata: [],
      itemMetadata: [],
    },
    categories: [],
    items: [],
    usage: {
      requestsToday: 4,
      fallbackCountToday: 0,
      remainingRequestsToday: 196,
    },
  },
  menu: {
    displayName: "Spice Garden",
    timeZone: "Asia/Kolkata",
    categories: [
      {
        id: "cat-1",
        name: "Starters",
        sortOrder: 0,
        items: [
          {
            id: "item-1",
            categoryId: "cat-1",
            name: "Tandoori Paneer Tikka",
            description: null,
            diet: "VEG",
            dietConfirmed: false,
            courseRole: "STARTER",
            courseRoleConfirmed: false,
            servesPeopleMin: 2, servesPeopleMax: 3, servingNote: "Draft only", servingConfirmed: false,
            allergens: [],
            portionLabel: null,
            badge: null,
            available: true,
            sortOrder: 0,
            imageUrl: null,
            variants: [
              { id: "var-1", label: "Regular", pricePaise: 24_000, sortOrder: 0, servingNote: "Private variant", servingConfirmed: false },
            ],
          },
        ],
      },
    ],
    chefSpecials: [],
    publication: { revision: 3, publishedAt: "2026-12-15T00:00:00.000Z" },
  },
};

vi.mock("wouter", () => ({
  useParams: () => ({ slug: "spice-garden" }),
  Link: ({ href, children, ...props }: { href: string; children: ReactNode }) => (
    <a href={href} {...props}>
      {children}
    </a>
  ),
}));

vi.mock("@workspace/api-client-react", () => ({
  getGetCafeSurpriseMeSettingsQueryKey: (id: string) => ["sm-settings", id],
  getGetPublicCafeSurpriseMeSettingsQueryKey: (slug: string) => [
    "public-sm-settings",
    slug,
  ],
  getGetCafeRestaurantMenuQueryKey: (id: string) => ["cafe-menu", id],
  useGetPublicCafeSurpriseMeSettings: () => ({
    data: mockState.publicSettings,
    isLoading: false,
    isError: false,
    refetch: vi.fn(),
  }),
  useGetCafeSurpriseMeSettings: () => ({
    data: mockState.management,
    isLoading: false,
    isError: false,
    refetch: vi.fn(),
  }),
  useGetCafeRestaurantMenu: () => ({
    data: mockState.menu,
    isLoading: false,
    isError: false,
    refetch: vi.fn(),
  }),
  useCreatePublicCafeSurpriseMeRecommendation: (opts?: {
    mutation?: { onSuccess?: (value: unknown) => void };
  }) => ({
    isPending: false,
    isError: false,
    mutate: (vars: unknown) => {
      createMutate(vars);
      opts?.mutation?.onSuccess?.({
        status: "RECOMMENDED",
        message: "A menu suggestion is ready.",
        recommendationToken: "token-1",
        isFallback: false,
        menuRevision: 3,
        items: [
          {
            itemId: "item-1",
            variantId: "var-1",
            name: "Tandoori Paneer Tikka",
            categoryName: "Starters",
            course: "STARTER",
            cuisineTags: ["North Indian"],
            variantLabel: "Regular",
            quantity: 1,
            unitPricePaise: 24_000,
            lineTotalPaise: 24_000,
            isChefSpecial: false,
            portionLabel: null,
            servingNote: null,
            servesPeopleMin: null,
            servesPeopleMax: null,
            imageUrl: null,
            guestGroup: "ALL",
          },
        ],
        tableBudgetPaise: 500_000,
        subtotalPaise: 24_000,
        remainingPaise: 476_000,
        perPersonPaise: 24_000,
        unresolvedRequirements: [],
        taxInclusiveConfirmed: false,
        isCompleteMeal: false,
        portionCoverageConfirmed: false,
      });
    },
  }),
  useRevalidatePublicCafeSurpriseMeRecommendation: (opts?: {
    mutation?: { onSuccess?: (value: unknown) => void };
  }) => ({
    isPending: false,
    mutate: (vars: unknown) => {
      revalidateMutate(vars);
      opts?.mutation?.onSuccess?.({
        status: "STALE",
        message: "The published menu changed. Create a new recommendation.",
        recommendationToken: null,
        isFallback: true,
        menuRevision: 4,
        items: [],
        tableBudgetPaise: 500_000,
        subtotalPaise: 0,
        remainingPaise: 500_000,
        perPersonPaise: 0,
        unresolvedRequirements: [],
        taxInclusiveConfirmed: false,
        isCompleteMeal: false,
        portionCoverageConfirmed: false,
      });
    },
  }),
  useUpdateCafeSurpriseMeSettings: () => ({
    isPending: false,
    mutate: updateMutate,
  }),
}));

import CafeSurpriseMe, { CafeSurpriseMeManager } from "./CafeSurpriseMe";

function wrap(node: ReactNode) {
  const client = new QueryClient();
  return <QueryClientProvider client={client}>{node}</QueryClientProvider>;
}

describe("CafeSurpriseMe UI", () => {
  beforeEach(() => {
    createMutate.mockClear();
    revalidateMutate.mockClear();
    updateMutate.mockClear();
  });

  it("renders Waiter AI heading, compact guest stepper defaulting to 2, sensible default budget, diet cards, segmented budget mode, meal buttons, custom request preservation, and a single Try another action", () => {
    render(wrap(<CafeSurpriseMe />));

    expect(screen.getByRole("heading", { name: "Waiter AI" })).toBeTruthy();
    expect(document.querySelector(".gu-page")).toHaveStyle({ "--gv-primary": "#253c68", "--gv-bg": "#f5f7fc" });
    expect(document.querySelector(".gu-header img")).toBeNull();
    expect(document.querySelector(".gu-art")).toBeInTheDocument();

    const partyInput = screen.getByTestId(
      "input-surprise-party-size",
    ) as HTMLInputElement;
    expect(partyInput.value).toBe("2");
    fireEvent.click(screen.getByTestId("button-party-increment"));
    expect(partyInput.value).toBe("3");
    fireEvent.click(screen.getByTestId("button-party-decrement"));
    expect(partyInput.value).toBe("2");

    // Sensible ₹1,000 default (not ₹5,000 max)
    const budgetInput = screen.getByTestId(
      "input-surprise-budget",
    ) as HTMLInputElement;
    expect(budgetInput.value).toBe("1000");
    expect(screen.getByTestId("button-budget-chip-1500")).toHaveTextContent("₹1,500");
    expect(screen.getByTestId("button-budget-chip-1500")).not.toHaveTextContent(".00");
    fireEvent.click(screen.getByTestId("button-budget-chip-1500"));
    expect(budgetInput.value).toBe("1500");
    fireEvent.click(screen.getByTestId("button-budget-mode-per_person"));
    expect(budgetInput.value).toBe("500");
    fireEvent.click(screen.getByTestId("button-budget-mode-total"));

    // Diet icon cards & meal style buttons
    fireEvent.click(screen.getByTestId("button-diet-both"));
    expect(
      screen.getByTestId("button-diet-both").getAttribute("aria-pressed"),
    ).toBe("true");
    const vegGuests = screen.getByTestId("input-mixed-veg-guests") as HTMLInputElement;
    const nonVegGuests = screen.getByTestId("input-mixed-non-veg-guests") as HTMLInputElement;
    expect(vegGuests.value).toBe("1");
    expect(nonVegGuests.value).toBe("1");
    fireEvent.change(vegGuests, { target: { value: "2" } });
    fireEvent.change(nonVegGuests, { target: { value: "3" } });
    expect(vegGuests.value).toBe("2");
    expect(nonVegGuests.value).toBe("3");

    fireEvent.click(screen.getByTestId("button-meal-style-snacks"));
    expect(
      screen.getByTestId("button-meal-style-snacks").getAttribute("aria-pressed"),
    ).toBe("true");

    const textarea = screen.getByTestId(
      "textarea-surprise-custom-request",
    ) as HTMLTextAreaElement;
    expect(screen.getByLabelText(/Any special requests\?/i)).toBe(textarea);
    expect(textarea.placeholder).toBe(
      "I want Tandoori starters and Chinese main course.",
    );
    expect(screen.getByTestId("text-surprise-character-count").textContent).toBe(
      "0/300",
    );

    fireEvent.click(screen.getByTestId("button-add-request-no-rice"));
    expect(textarea.value).toBe("No rice");
    expect(screen.getByTestId("button-add-request-two-mocktails")).toHaveTextContent("Two mocktails");
    expect(screen.getByTestId("text-surprise-character-count").textContent).toBe(
      "7/300",
    );

    // Submit and verify result appears, mixed counts were sent, and custom request is preserved
    fireEvent.click(screen.getByTestId("button-get-surprise-recommendation"));
    expect(createMutate).toHaveBeenCalledTimes(1);
    expect(createMutate).toHaveBeenLastCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          partySize: 5,
          diet: "BOTH",
          vegGuestCount: 2,
          nonVegGuestCount: 3,
          previousRecommendationToken: null,
        }),
      }),
    );
    expect(screen.getByTestId("panel-surprise-result")).toBeTruthy();
    expect(screen.getByTestId("status-portion-coverage").textContent).toContain(
      "Serving coverage is not confirmed",
    );
    expect(textarea.value).toBe("No rice");

    // Try another preserves custom request and sends previous token
    fireEvent.click(screen.getByTestId("button-try-another-spread"));
    expect(createMutate).toHaveBeenCalledTimes(2);
    expect(createMutate).toHaveBeenLastCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          customRequest: "No rice",
          previousRecommendationToken: "token-1",
        }),
      }),
    );
    expect(textarea.value).toBe("No rice");

    // Try another is the only result action; the optional staff revalidation is no longer exposed.
    expect(screen.queryByTestId("button-show-staff")).toBeNull();
    const tryAnother = screen.getByTestId("button-try-another-spread");
    expect(tryAnother.parentElement?.querySelectorAll("button")).toHaveLength(1);
    expect(tryAnother).not.toBeDisabled();
    expect(revalidateMutate).not.toHaveBeenCalled();
  });

  it("smoothly scrolls the new recommendation into view after Find a spread succeeds", () => {
    const original = Object.getOwnPropertyDescriptor(HTMLElement.prototype, "scrollIntoView");
    const scrollIntoView = vi.fn();
    Object.defineProperty(HTMLElement.prototype, "scrollIntoView", {
      configurable: true,
      value: scrollIntoView,
    });

    try {
      render(wrap(<CafeSurpriseMe />));
      fireEvent.click(screen.getByTestId("button-get-surprise-recommendation"));

      expect(screen.getByTestId("panel-surprise-result")).toBeInTheDocument();
      expect(scrollIntoView).toHaveBeenCalledWith({ behavior: "smooth", block: "start" });
    } finally {
      if (original) Object.defineProperty(HTMLElement.prototype, "scrollIntoView", original);
      else Reflect.deleteProperty(HTMLElement.prototype, "scrollIntoView");
    }
  });

  it("does not call imported suggestions verified in recommendation settings", () => {
    render(wrap(<CafeSurpriseMeManager profileId="profile-1" slug="spice-garden" canManage />));
    const summary = screen.getByTestId("text-surprise-menu-serving-item-1-var-1");
    expect(summary.textContent).toBe("Serving range not specified");
    expect(summary.parentElement?.parentElement?.textContent).not.toMatch(/Private variant|Draft only| · VEG| · starter/);
  });

  it("lets managers edit, add, and remove guest request suggestions before saving", () => {
    render(wrap(<CafeSurpriseMeManager profileId="profile-1" slug="spice-garden" canManage />));

    fireEvent.change(screen.getByTestId("input-surprise-quick-request-0"), {
      target: { value: "No onions" },
    });
    fireEvent.click(screen.getByTestId("button-remove-surprise-quick-request-1"));
    fireEvent.click(screen.getByTestId("button-add-surprise-quick-request"));
    fireEvent.change(screen.getByTestId("input-surprise-quick-request-1"), {
      target: { value: "Mild only" },
    });
    fireEvent.click(screen.getByTestId("button-save-surprise-me-settings"));

    expect(updateMutate).toHaveBeenCalledWith(expect.objectContaining({
      profileId: "profile-1",
      data: expect.objectContaining({
        quickRequests: ["No onions", "Mild only"],
      }),
    }));
  });

  it("enforces read-only VIEW access in CafeSurpriseMeManager", () => {
    render(
      wrap(
        <CafeSurpriseMeManager
          profileId="profile-1"
          slug="spice-garden"
          canManage={false}
        />,
      ),
    );
    expect(screen.queryByTestId("button-save-surprise-me-settings")).toBeNull();
    expect(
      (screen.getByTestId("toggle-surprise-me-enabled") as HTMLInputElement)
        .disabled,
    ).toBe(true);
  });
});
