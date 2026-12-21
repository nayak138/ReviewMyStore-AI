import type {
  CafeSurpriseMeCategoryMetadataInput,
  CafeSurpriseMeDiet,
  CafeSurpriseMeItemMetadataInput,
  CafeSurpriseMeManagementInput,
  CafeSurpriseMeMealStyle,
  CafeSurpriseMeRequest,
  CafeChefSpecial,
  CafeMenuCategory,
  CafeMenuItem,
  CafeMenuVariant,
} from "@workspace/api-zod";
import type {
  cafeRestaurantSurpriseMeCategoryMetadataTable,
  cafeRestaurantSurpriseMeItemMetadataTable,
} from "@workspace/db";

export const DEFAULT_SURPRISE_ME_SETTINGS: CafeSurpriseMeManagementInput = {
  enabled: false,
  customPreferencesEnabled: true,
  quickRequests: [
    "No rice",
    "Two mocktails",
    "Light / less spicy",
    "Dessert for everyone",
    "More starters, fewer mains",
    "No mushrooms",
    "Prefer North Indian",
  ],
  minPartySize: 1,
  maxPartySize: 12,
  minBudgetPaise: 10_000,
  maxBudgetPaise: 1_000_000,
  allowedDiets: ["VEG", "NON_VEG", "BOTH"],
  mealStyles: ["FULL_MEAL", "SNACKS", "BEVERAGES", "ANYTHING"],
  excludedCategoryIds: [],
  excludedItemIds: [],
  prioritizeChefSpecials: true,
  preferCategoryDiversity: true,
  taxInclusiveConfirmed: false,
  categoryMetadata: [],
  itemMetadata: [],
};

export type SurpriseSettings = CafeSurpriseMeManagementInput & {
  profileId: string;
  version: number;
  updatedAt: Date;
};

export type SurpriseCategoryMetadataRow =
  typeof cafeRestaurantSurpriseMeCategoryMetadataTable.$inferSelect;
export type SurpriseItemMetadataRow =
  typeof cafeRestaurantSurpriseMeItemMetadataTable.$inferSelect;

export type PublishedCafeMenu = {
  displayName: string;
  timeZone: string;
  categories: CafeMenuCategory[];
  chefSpecials: CafeChefSpecial[];
  publication: { revision: number; publishedAt: Date | string } | null;
};

export type MenuItemWithCategory = {
  item: CafeMenuItem;
  category: CafeMenuCategory;
};

export type SurpriseCandidate = MenuItemWithCategory & {
  variant: CafeMenuVariant;
  course: CafeSurpriseMeCategoryMetadataInput["course"];
  cuisineTags: string[];
  unitPricePaise: number;
  isChefSpecial: boolean;
  verifiedServing: {
    servesPeopleMin: number | null;
    servesPeopleMax: number | null;
    servingNote: string | null;
    ingredientListComplete: boolean;
    verifiedIngredients: string[];
    verifiedAllergenAbsence: string[];
  } | null;
  ingredientsKnownComplete: boolean;
};

export type ParsedCustomRequest = {
  requiredTerms: string[];
  excludedTerms: string[];
  softPreferences: string[];
  unsupportedExplicit: string[];
  requestedCounts: Array<{ term: string; quantity: number }>;
  onlyTerms: string[];
  unresolved: string[];
};

export type CandidateSelection = {
  itemId: string;
  variantId: string;
  quantity: number;
};

export type NormalizedGuestRequest = CafeSurpriseMeRequest & {
  tableBudgetPaise: number;
  customRequest: string;
  customDigest: string;
  previousItemIds: string[];
};

export type SafeCachedRecommendation = {
  profileId: string;
  sessionDigest: string;
  menuRevision: number;
  settingsVersion: number;
  requestDigest: string;
  tokenDigest: string;
  subtotalPaise: number;
  items: CandidateSelection[];
  isFallback: boolean;
  createdAt: number;
};

export type DietPreference = CafeSurpriseMeDiet;
export type MealStylePreference = CafeSurpriseMeMealStyle;
