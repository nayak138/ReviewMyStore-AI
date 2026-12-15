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
    minPartySize: 1,
    maxPartySize: 10,
    minBudgetPaise: 10_000,
    maxBudgetPaise: 500_000,
    allowedDiets: ["VEG", "NON_VEG", "BOTH"] as const,
    mealStyles: ["FULL_MEAL", "SNACKS", "BEVERAGES", "ANYTHING"] as const,
    customPreferencesEnabled: true,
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
            allergens: [],
            portionLabel: null,
            badge: null,
            available: true,
            sortOrder: 0,
            imageUrl: null,
            variants: [
              { id: "var-1", label: "Regular", pricePaise: 24_000, sortOrder: 0 },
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
            servesPeople: null,
            imageUrl: null,
          },
        ],
        tableBudgetPaise: 500_000,
        subtotalPaise: 24_000,
        remainingPaise: 476_000,
        perPersonPaise: 24_000,
        unresolvedRequirements: [],
        taxInclusiveConfirmed: false,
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

  it("renders required custom request label, placeholder, 300-char counter, quick chips, preserves text on retry, and hides stale items on staff revalidation", () => {
    render(wrap(<CafeSurpriseMe />));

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
    expect(screen.getByTestId("text-surprise-character-count").textContent).toBe(
      "7/300",
    );

    // Submit and verify result appears and custom request is preserved
    fireEvent.click(screen.getByTestId("button-get-surprise-recommendation"));
    expect(createMutate).toHaveBeenCalledTimes(1);
    expect(screen.getByTestId("panel-surprise-result")).toBeTruthy();
    expect(textarea.value).toBe("No rice");

    // Try another preserves custom request and sends previous token
    fireEvent.click(screen.getByTestId("button-try-another-spread"));
    expect(createMutate).toHaveBeenCalledTimes(2);
    expect(textarea.value).toBe("No rice");

    // Staff revalidation returning STALE hides prior dish rows
    fireEvent.click(screen.getByTestId("button-show-staff"));
    expect(revalidateMutate).toHaveBeenCalledTimes(1);
    expect(screen.queryByTestId("row-surprise-item-item-1-0")).toBeNull();
    expect(screen.getByTestId("status-surprise-message").textContent).toContain(
      "The published menu changed",
    );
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
