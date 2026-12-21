import { and, eq, isNull, sql } from "drizzle-orm";
import type {
  CafeSurpriseMeManagement,
  CafeSurpriseMeManagementInput,
  PublicCafeSurpriseMeSettings,
  CafeSurpriseMeCategoryMetadata,
  CafeSurpriseMeItemMetadata,
  CafeSurpriseMeDiet,
  CafeSurpriseMeMealStyle,
} from "@workspace/api-zod";
import {
  organizationsTable,
  cafeRestaurantProfilesTable,
  cafeRestaurantSurpriseMeCategoryMetadataTable,
  cafeRestaurantSurpriseMeItemMetadataTable,
  cafeRestaurantSurpriseMeSettingsTable,
  db,
  type User,
} from "@workspace/db";
import {
  CafeForbiddenError,
  CafeInvalidInputError,
  CafeNotFoundError,
  getCafeProfileAccess,
  getPublicCafeRestaurant,
} from "./cafeRestaurantService";
import {
  getCafeRestaurantMenu,
  getPublicCafeMenu,
} from "./cafeRestaurantMenuService";
import { assertCafeSurpriseMeSchemaReady } from "./cafeSurpriseMeSchemaReadiness";
import {
  buildPublishedCandidates,
  categorySourceFingerprint,
  itemSourceFingerprint,
  canonicalAllergen,
  ingredientContainsAllergen,
} from "./cafeSurpriseMeLogic";
import {
  DEFAULT_SURPRISE_ME_SETTINGS,
  type PublishedCafeMenu,
  type SurpriseSettings,
} from "./cafeSurpriseMeTypes";
import { getCafeSurpriseMeUsageSummary } from "./cafeSurpriseMeUsage";

const ALLERGEN_OPTIONS = [
  "peanut",
  "tree nuts",
  "milk",
  "egg",
  "fish",
  "shellfish",
  "soy",
  "wheat/gluten",
  "sesame",
  "mustard",
  "celery",
  "sulphites",
];

function defaultSettings(profileId: string): SurpriseSettings {
  return {
    ...DEFAULT_SURPRISE_ME_SETTINGS,
    profileId,
    version: 1,
    updatedAt: new Date(0),
  };
}

function settingsFromRow(
  profileId: string,
  row: typeof cafeRestaurantSurpriseMeSettingsTable.$inferSelect | undefined,
): SurpriseSettings {
  if (!row) return defaultSettings(profileId);
  return {
    enabled: row.enabled,
    customPreferencesEnabled: row.customPreferencesEnabled,
    quickRequests: row.quickRequests,
    minPartySize: row.minPartySize,
    maxPartySize: row.maxPartySize,
    minBudgetPaise: row.minBudgetPaise,
    maxBudgetPaise: row.maxBudgetPaise,
    allowedDiets: row.allowedDiets as CafeSurpriseMeDiet[],
    mealStyles: row.mealStyles as CafeSurpriseMeMealStyle[],
    excludedCategoryIds: row.excludedCategoryIds,
    excludedItemIds: row.excludedItemIds,
    prioritizeChefSpecials: row.prioritizeChefSpecials,
    preferCategoryDiversity: row.preferCategoryDiversity,
    taxInclusiveConfirmed: row.taxInclusiveConfirmed,
    categoryMetadata: [],
    itemMetadata: [],
    profileId,
    version: row.version,
    updatedAt: row.updatedAt,
  };
}

async function loadDraftMenu(
  profileId: string,
  user: User,
) {
  const menu = await getCafeRestaurantMenu(profileId, user, "verified");
  return menu;
}

export async function getCafeSurpriseMeManagement(
  profileId: string,
  user: User,
): Promise<CafeSurpriseMeManagement> {
  await assertCafeSurpriseMeSchemaReady();
  const access = await getCafeProfileAccess(profileId, user);
  const menu = await loadDraftMenu(profileId, user);
  const [row] = await db
    .select()
    .from(cafeRestaurantSurpriseMeSettingsTable)
    .where(eq(cafeRestaurantSurpriseMeSettingsTable.profileId, profileId))
    .limit(1);
  const settings = settingsFromRow(profileId, row);
  const categoryRows = await db
    .select()
    .from(cafeRestaurantSurpriseMeCategoryMetadataTable)
    .where(eq(cafeRestaurantSurpriseMeCategoryMetadataTable.profileId, profileId));
  const itemRows = await db
    .select()
    .from(cafeRestaurantSurpriseMeItemMetadataTable)
    .where(eq(cafeRestaurantSurpriseMeItemMetadataTable.profileId, profileId));
  const categoryMetadata: CafeSurpriseMeCategoryMetadata[] = menu.categories.map(
    (category) => {
      const row = categoryRows.find((candidate) => candidate.categoryId === category.id);
      const metadataValid =
        row?.sourceFingerprint === categorySourceFingerprint(category);
      return {
        categoryId: category.id,
        categoryName: category.name,
        cuisineTags: metadataValid ? row!.cuisineTags : [],
        course:
          metadataValid &&
          ["STARTER", "MAIN", "SIDE", "BEVERAGE", "DESSERT"].includes(row!.course ?? "")
            ? (row!.course as CafeSurpriseMeCategoryMetadata["course"])
            : null,
        metadataValid,
      };
    },
  );
  const items: CafeSurpriseMeItemMetadata[] = menu.categories.flatMap((category) =>
    category.items.flatMap((item) => {
      const itemRowsForItem = itemRows.filter((candidate) => candidate.itemId === item.id);
      const entries: CafeSurpriseMeItemMetadata[] = [];
      for (const variant of item.variants) {
        const row = itemRowsForItem.find(
          (candidate) => candidate.variantId === variant.id,
        );
        const itemOnlyRow = itemRowsForItem.find(
          (candidate) => candidate.variantId === null,
        );
        const variantFingerprint = itemSourceFingerprint(item, category, variant);
        const itemFingerprint = itemSourceFingerprint(item, category, null);
        const candidate =
          row?.sourceFingerprint === variantFingerprint
            ? row
            : itemOnlyRow?.sourceFingerprint === itemFingerprint
              ? itemOnlyRow
              : undefined;
        const metadataValid = Boolean(candidate);
        entries.push({
          itemId: item.id,
          itemName: item.name,
          categoryId: category.id,
          variantId: variant.id,
          variantLabel: variant.label,
          servesPeopleMin:
            variant.servesPeopleMin ?? item.servesPeopleMin ?? null,
          servesPeopleMax:
            variant.servesPeopleMax ?? item.servesPeopleMax ?? null,
          servingNote: variant.servingNote ?? item.servingNote ?? null,
          ingredientListComplete: metadataValid && candidate!.ingredientListComplete,
          verifiedIngredients:
            metadataValid && candidate!.ingredientListComplete
              ? candidate!.verifiedIngredients
              : [],
          verifiedAllergenAbsence:
            metadataValid
              ? candidate!.verifiedAllergenAbsence
              : [],
          metadataValid,
        });
      }
      if (item.variants.length === 0) {
        const row = itemRowsForItem.find((candidate) => candidate.variantId === null);
        const metadataValid =
          row?.sourceFingerprint === itemSourceFingerprint(item, category, null);
        entries.push({
          itemId: item.id,
          itemName: item.name,
          categoryId: category.id,
          variantId: null,
          variantLabel: null,
          servesPeopleMin: item.servesPeopleMin ?? null,
          servesPeopleMax: item.servesPeopleMax ?? null,
          servingNote: item.servingNote ?? null,
          ingredientListComplete: metadataValid && row!.ingredientListComplete,
          verifiedIngredients:
            metadataValid && row!.ingredientListComplete
              ? row!.verifiedIngredients
              : [],
          verifiedAllergenAbsence:
            metadataValid
              ? row!.verifiedAllergenAbsence
              : [],
          metadataValid,
        });
      }
      return entries;
    }),
  );
  const canManage =
    access.isOwner || access.permission === "MANAGE";
  const visibleItems = canManage
    ? items
    : items.map((entry) => ({
        ...entry,
        verifiedIngredients: [],
        verifiedAllergenAbsence: [],
      }));
  return {
    profileId,
    canManage,
    settings: {
      ...settings,
      categoryMetadata: categoryMetadata.map((entry) => ({
        categoryId: entry.categoryId,
        cuisineTags: entry.cuisineTags,
        course: entry.course,
      })),
       itemMetadata: visibleItems.map((entry) => ({
        itemId: entry.itemId,
        variantId: entry.variantId,
        ingredientListComplete: entry.ingredientListComplete,
        verifiedIngredients: entry.verifiedIngredients,
        verifiedAllergenAbsence: entry.verifiedAllergenAbsence,
      })),
    },
    settingsVersion: settings.version,
    categories: categoryMetadata,
    items: visibleItems,
    usage: canManage ? await getCafeSurpriseMeUsageSummary(profileId) : null,
  };
}

function normalizedList(values: string[], maxItems: number, maxLength: number) {
  const result = [...new Set(values.map((value) => value.normalize("NFKC").trim()).filter(Boolean))];
  if (
    result.length > maxItems ||
    result.some((value) => value.length > maxLength || /[\u0000-\u001f\u007f]/.test(value))
  ) {
    throw new CafeInvalidInputError("Review the category tags or verified ingredients.");
  }
  return result;
}

function validateInputBounds(input: CafeSurpriseMeManagementInput) {
  if (
    input.minPartySize > input.maxPartySize ||
    input.minBudgetPaise > input.maxBudgetPaise ||
    input.allowedDiets.length === 0 ||
    input.mealStyles.length === 0
  ) {
    throw new CafeInvalidInputError("Minimum values must not exceed maximum values.");
  }
}

function normalizeQuickRequests(values: string[]) {
  if (values.length > 12) {
    throw new CafeInvalidInputError("Use no more than 12 guest request suggestions.");
  }
  const result: string[] = [];
  const seen = new Set<string>();
  for (const raw of values) {
    const value = raw.normalize("NFKC").trim();
    if (!value) continue;
    if (value.length > 48 || /[\u0000-\u001f\u007f]/.test(value)) {
      throw new CafeInvalidInputError(
        "Each guest request suggestion must be 48 characters or fewer.",
      );
    }
    const key = value.toLowerCase();
    if (!seen.has(key)) {
      seen.add(key);
      result.push(value);
    }
  }
  return result;
}

export async function updateCafeSurpriseMeSettings(
  profileId: string,
  user: User,
  input: CafeSurpriseMeManagementInput,
): Promise<CafeSurpriseMeManagement> {
  await assertCafeSurpriseMeSchemaReady();
  const access = await getCafeProfileAccess(profileId, user);
  if (!access.isOwner && access.permission !== "MANAGE") {
    throw new CafeForbiddenError("Cafe manager permission is required.");
  }
  validateInputBounds(input);
  // Legacy clients omit the field. Use the DB default on insert and leave
  // the current row untouched on conflict, including concurrent edits.
  const suggestions = input.quickRequests === undefined
    ? {}
    : { quickRequests: normalizeQuickRequests(input.quickRequests) };
  const menu = await loadDraftMenu(profileId, user);
  const categoryById = new Map(menu.categories.map((category) => [category.id, category]));
  const itemById = new Map(
    menu.categories.flatMap((category) =>
      category.items.map((item) => [item.id, { item, category }] as const),
    ),
  );
  if (
    input.excludedCategoryIds.some((id) => !categoryById.has(id)) ||
    input.excludedItemIds.some((id) => !itemById.has(id))
  ) {
    throw new CafeInvalidInputError("The exclusion list must use items in this Cafe menu.");
  }
  const categoryIds = new Set<string>();
  const categoryValues = input.categoryMetadata.map((metadata) => {
    const category = categoryById.get(metadata.categoryId);
    if (!category || categoryIds.has(metadata.categoryId)) {
      throw new CafeInvalidInputError("A category tag refers to a menu category that is not available.");
    }
    categoryIds.add(metadata.categoryId);
    if (
      metadata.course !== null &&
      !["STARTER", "MAIN", "SIDE", "BEVERAGE", "DESSERT"].includes(metadata.course)
    ) {
      throw new CafeInvalidInputError("Choose a supported course classification.");
    }
    return {
      profileId,
      categoryId: category.id,
      sourceFingerprint: categorySourceFingerprint(category),
      cuisineTags: normalizedList(metadata.cuisineTags, 10, 48),
      course: metadata.course,
      updatedByUserId: user.id,
      updatedAt: new Date(),
    };
  });

  const itemKeys = new Set<string>();
  const itemValues = input.itemMetadata.map((metadata) => {
    const match = itemById.get(metadata.itemId);
    if (!match) {
      throw new CafeInvalidInputError("Verified information must refer to an item in this Cafe menu.");
    }
    const variant = metadata.variantId
      ? match.item.variants.find((candidate) => candidate.id === metadata.variantId) ?? null
      : null;
    if (metadata.variantId && !variant) {
      throw new CafeInvalidInputError("Choose a variant that belongs to this menu item.");
    }
    const key = `${metadata.itemId}:${metadata.variantId ?? ""}`;
    if (itemKeys.has(key)) {
      throw new CafeInvalidInputError("Each menu item and variant can have one verified record.");
    }
    itemKeys.add(key);
    const verifiedIngredients = metadata.ingredientListComplete
      ? normalizedList(metadata.verifiedIngredients, 40, 48)
      : [];
    if (metadata.ingredientListComplete && verifiedIngredients.length === 0) {
      throw new CafeInvalidInputError("Enter the complete ingredient list before marking it verified.");
    }
    const requestedAllergenAbsence = normalizedList(
      metadata.verifiedAllergenAbsence,
      24,
      48,
    );
    const verifiedAllergenAbsence = requestedAllergenAbsence.map((value) => {
      const normalized = canonicalAllergen(value);
      if (!normalized) {
        throw new CafeInvalidInputError(
          "Choose a supported allergen before confirming its absence.",
        );
      }
      return normalized;
    });
    if (new Set(verifiedAllergenAbsence).size !== verifiedAllergenAbsence.length) {
      throw new CafeInvalidInputError("Each verified allergen absence can appear once.");
    }
    if (
      verifiedAllergenAbsence.some((allergen) =>
        verifiedIngredients.some((ingredient) =>
          ingredientContainsAllergen(ingredient, allergen),
        ),
      )
    ) {
      throw new CafeInvalidInputError(
        "An allergen cannot be marked absent when it appears in the verified ingredient list.",
      );
    }
    const sourceFingerprint = itemSourceFingerprint(
      match.item,
      match.category,
      variant,
    );
    return {
      profileId,
      itemId: metadata.itemId,
      variantId: metadata.variantId,
      sourceFingerprint,
      servesPeople: null,
      servingNote: null,
      ingredientListComplete: metadata.ingredientListComplete,
      verifiedIngredients,
      verifiedAllergenAbsence,
      verifiedByUserId: user.id,
      verifiedAt: new Date(),
      updatedAt: new Date(),
    };
  });

  const now = new Date();
  await db.transaction(async (tx) => {
    await tx
      .insert(cafeRestaurantSurpriseMeSettingsTable)
      .values({
        profileId,
        enabled: input.enabled,
        customPreferencesEnabled: input.customPreferencesEnabled,
        ...suggestions,
        minPartySize: input.minPartySize,
        maxPartySize: input.maxPartySize,
        minBudgetPaise: input.minBudgetPaise,
        maxBudgetPaise: input.maxBudgetPaise,
        allowedDiets: input.allowedDiets,
        mealStyles: input.mealStyles,
        excludedCategoryIds: input.excludedCategoryIds,
        excludedItemIds: input.excludedItemIds,
        prioritizeChefSpecials: input.prioritizeChefSpecials,
        preferCategoryDiversity: input.preferCategoryDiversity,
        taxInclusiveConfirmed: input.taxInclusiveConfirmed,
        updatedAt: now,
      })
      .onConflictDoUpdate({
        target: cafeRestaurantSurpriseMeSettingsTable.profileId,
        set: {
          enabled: input.enabled,
          customPreferencesEnabled: input.customPreferencesEnabled,
          ...suggestions,
          minPartySize: input.minPartySize,
          maxPartySize: input.maxPartySize,
          minBudgetPaise: input.minBudgetPaise,
          maxBudgetPaise: input.maxBudgetPaise,
          allowedDiets: input.allowedDiets,
          mealStyles: input.mealStyles,
          excludedCategoryIds: input.excludedCategoryIds,
          excludedItemIds: input.excludedItemIds,
          prioritizeChefSpecials: input.prioritizeChefSpecials,
          preferCategoryDiversity: input.preferCategoryDiversity,
          taxInclusiveConfirmed: input.taxInclusiveConfirmed,
          version: sql`${cafeRestaurantSurpriseMeSettingsTable.version} + 1`,
          updatedAt: now,
        },
      });
    await tx
      .delete(cafeRestaurantSurpriseMeCategoryMetadataTable)
      .where(eq(cafeRestaurantSurpriseMeCategoryMetadataTable.profileId, profileId));
    if (categoryValues.length) {
      await tx.insert(cafeRestaurantSurpriseMeCategoryMetadataTable).values(categoryValues);
    }
    await tx
      .delete(cafeRestaurantSurpriseMeItemMetadataTable)
      .where(eq(cafeRestaurantSurpriseMeItemMetadataTable.profileId, profileId));
    if (itemValues.length) {
      await tx.insert(cafeRestaurantSurpriseMeItemMetadataTable).values(itemValues);
    }
  });
  return getCafeSurpriseMeManagement(profileId, user);
}

async function loadPublicProfileId(slug: string): Promise<{
  profileId: string;
  snapshot: Record<string, unknown>;
}> {
  const [row] = await db
    .select({
      id: cafeRestaurantProfilesTable.id,
      publishedSnapshot: cafeRestaurantProfilesTable.publishedSnapshot,
    })
    .from(cafeRestaurantProfilesTable)
    .innerJoin(
      organizationsTable,
      eq(organizationsTable.id, cafeRestaurantProfilesTable.organizationId),
    )
    .where(
      and(
        eq(cafeRestaurantProfilesTable.slug, slug),
        eq(cafeRestaurantProfilesTable.status, "PUBLISHED"),
        isNull(cafeRestaurantProfilesTable.disabledAt),
        eq(organizationsTable.status, "ACTIVE"),
      ),
    )
    .limit(1);
  if (!row?.publishedSnapshot) {
    throw new CafeNotFoundError("Published Cafe page not found.");
  }
  return { profileId: row.id, snapshot: row.publishedSnapshot };
}

function hasEligiblePublishedCandidates(
  menu: PublishedCafeMenu,
  settings: SurpriseSettings,
  categoryMetadata: typeof cafeRestaurantSurpriseMeCategoryMetadataTable.$inferSelect[],
  itemMetadata: typeof cafeRestaurantSurpriseMeItemMetadataTable.$inferSelect[],
): boolean {
  const candidates = buildPublishedCandidates({
    categories: menu.categories,
    chefSpecials: menu.chefSpecials,
    categoryMetadata,
    itemMetadata,
  });
  return candidates.some((candidate) => {
    if (settings.excludedCategoryIds.includes(candidate.category.id)) return false;
    if (settings.excludedItemIds.includes(candidate.item.id)) return false;
    const type = candidate.item.diet;
    if (settings.allowedDiets.includes("VEG") && (type === "VEG" || type === "VEGAN")) {
      return true;
    }
    if (
      (settings.allowedDiets.includes("NON_VEG") || settings.allowedDiets.includes("BOTH")) &&
      (type === "NON_VEG" || type === "VEG" || type === "VEGAN")
    ) {
      return true;
    }
    return false;
  });
}

export async function getPublicCafeSurpriseMeSettings(
  slug: string,
): Promise<PublicCafeSurpriseMeSettings> {
  await assertCafeSurpriseMeSchemaReady();
  const [profile, publicProfile] = await Promise.all([
    loadPublicProfileId(slug),
    getPublicCafeRestaurant(slug),
  ]);
  if (!publicProfile.features.menu || !publicProfile.features.surpriseMe) {
    throw new CafeNotFoundError("Surprise Me is not available for this Cafe.");
  }
  const [row, categoryMetadata, itemMetadata] = await Promise.all([
    db
      .select()
      .from(cafeRestaurantSurpriseMeSettingsTable)
      .where(
        eq(cafeRestaurantSurpriseMeSettingsTable.profileId, profile.profileId),
      )
      .limit(1)
      .then(([result]) => result),
    db
      .select()
      .from(cafeRestaurantSurpriseMeCategoryMetadataTable)
      .where(eq(cafeRestaurantSurpriseMeCategoryMetadataTable.profileId, profile.profileId)),
    db
      .select()
      .from(cafeRestaurantSurpriseMeItemMetadataTable)
      .where(eq(cafeRestaurantSurpriseMeItemMetadataTable.profileId, profile.profileId)),
  ]);
  const settings = settingsFromRow(profile.profileId, row);
  if (!settings.enabled) {
    throw new CafeNotFoundError("Surprise Me is not available for this Cafe.");
  }
  const menu = (await getPublicCafeMenu(slug)) as PublishedCafeMenu;
  if (
    !menu.publication ||
    !hasEligiblePublishedCandidates(menu, settings, categoryMetadata, itemMetadata)
  ) {
    throw new CafeNotFoundError(
      "This Cafe has no eligible published menu items for Surprise Me.",
    );
  }
  return {
    cafeName: publicProfile.displayName,
    brandColor: publicProfile.brandColor,
    guestTheme: publicProfile.guestTheme ?? null,
    minPartySize: settings.minPartySize,
    maxPartySize: settings.maxPartySize,
    minBudgetPaise: settings.minBudgetPaise,
    maxBudgetPaise: settings.maxBudgetPaise,
    allowedDiets: settings.allowedDiets,
    mealStyles: settings.mealStyles,
    customPreferencesEnabled: settings.customPreferencesEnabled,
    quickRequests: settings.customPreferencesEnabled ? settings.quickRequests : [],
    taxInclusiveConfirmed: settings.taxInclusiveConfirmed,
    allergenOptions: ALLERGEN_OPTIONS,
    menuRevision: menu.publication.revision,
  };
}

export async function loadPublicCafeSurpriseMeState(slug: string): Promise<{
  profileId: string;
  cafeName: string;
  features: { menu: boolean; surpriseMe: boolean };
  menu: PublishedCafeMenu;
  settings: SurpriseSettings;
  categoryMetadata: typeof cafeRestaurantSurpriseMeCategoryMetadataTable.$inferSelect[];
  itemMetadata: typeof cafeRestaurantSurpriseMeItemMetadataTable.$inferSelect[];
}> {
  await assertCafeSurpriseMeSchemaReady();
  const [profile, publicProfile] = await Promise.all([
    loadPublicProfileId(slug),
    getPublicCafeRestaurant(slug),
  ]);
  if (!publicProfile.features.menu || !publicProfile.features.surpriseMe) {
    throw new CafeNotFoundError("Surprise Me is not available for this Cafe.");
  }
  const [row, categories, items] = await Promise.all([
    db
      .select()
      .from(cafeRestaurantSurpriseMeSettingsTable)
      .where(eq(cafeRestaurantSurpriseMeSettingsTable.profileId, profile.profileId))
      .limit(1)
      .then(([result]) => result),
    db
      .select()
      .from(cafeRestaurantSurpriseMeCategoryMetadataTable)
      .where(eq(cafeRestaurantSurpriseMeCategoryMetadataTable.profileId, profile.profileId)),
    db
      .select()
      .from(cafeRestaurantSurpriseMeItemMetadataTable)
      .where(eq(cafeRestaurantSurpriseMeItemMetadataTable.profileId, profile.profileId)),
  ]);
  const settings = settingsFromRow(profile.profileId, row);
  if (!settings.enabled) {
    throw new CafeNotFoundError("Surprise Me is not available for this Cafe.");
  }
  const menu = (await getPublicCafeMenu(slug)) as PublishedCafeMenu;
  if (
    !menu.publication ||
    !hasEligiblePublishedCandidates(menu, settings, categories, items)
  ) {
    throw new CafeNotFoundError(
      "This Cafe has no eligible published menu items for Surprise Me.",
    );
  }
  return {
    profileId: profile.profileId,
    cafeName: publicProfile.displayName,
    features: {
      menu: publicProfile.features.menu,
      surpriseMe: publicProfile.features.surpriseMe,
    },
    menu,
    settings,
    categoryMetadata: categories,
    itemMetadata: items,
  };
}
