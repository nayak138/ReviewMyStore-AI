import {
  and,
  asc,
  eq,
  inArray,
  isNull,
  sql,
} from "drizzle-orm";
import {
  cafeRestaurantChefSpecialItemsTable,
  cafeRestaurantChefSpecialsTable,
  cafeRestaurantMenuCategoriesTable,
  cafeRestaurantMenuItemsTable,
  cafeRestaurantMenuRevisionAssetsTable,
  cafeRestaurantMenuRevisionsTable,
  cafeRestaurantMenuSettingsTable,
  cafeRestaurantMenuVariantsTable,
  cafeRestaurantProfilesTable,
  organizationsTable,
  db,
  objectUploadsTable,
  type CafePublishedMenuSnapshot,
  type User,
} from "@workspace/db";
import type {
  CafeChefSpecialInput,
  CafeMenuItemInput,
  CafeMenuOrderInput,
} from "@workspace/api-zod";
import {
  CafeConflictError,
  CafeForbiddenError,
  CafeInvalidInputError,
  CafeNotFoundError,
  getCafeProfileAccess,
  readGuestTheme,
} from "./cafeRestaurantService";
import {
  CafeMenuSchemaNotReadyError,
  assertCafeMenuSchemaReady,
} from "./cafeMenuSchemaReadiness";
import { itemSourceFingerprint } from "./cafeSurpriseMeLogic";
import { CafeMenuImageValidationError, optimizeCafeMenuImage } from "./cafeMenuImageOptimization";
import { ObjectNotFoundError, ObjectStorageService } from "../lib/objectStorage";
import { getObjectAclPolicy, setObjectAclPolicy } from "../lib/objectAcl";
import {
  appendImageVersion,
  readPublicMenuWebpBytes,
  type PublicImagePayload,
} from "./cafePublicImageDelivery";

const objectStorage = new ObjectStorageService();
const DEFAULT_TIME_ZONE = "Asia/Kolkata";
const IMAGE_PATH_PREFIX = "/objects/uploads/";

type DbExecutor = typeof db;
type RawMenuData = {
  settings: typeof cafeRestaurantMenuSettingsTable.$inferSelect;
  categories: (typeof cafeRestaurantMenuCategoriesTable.$inferSelect)[];
  items: (typeof cafeRestaurantMenuItemsTable.$inferSelect)[];
  variants: (typeof cafeRestaurantMenuVariantsTable.$inferSelect)[];
  specials: (typeof cafeRestaurantChefSpecialsTable.$inferSelect)[];
  specialItems: (typeof cafeRestaurantChefSpecialItemsTable.$inferSelect)[];
  publication: (typeof cafeRestaurantMenuRevisionsTable.$inferSelect) | null;
};

function internalMenuImageUrl(profileId: string, itemId: string) {
  return `/api/v1/cafe-restaurant/profiles/${encodeURIComponent(profileId)}/menu/items/${encodeURIComponent(itemId)}/image`;
}

function publicMenuImageUrl(
  slug: string,
  itemId: string,
  objectPath?: string | null,
) {
  const base = `/api/v1/public/cafes/${encodeURIComponent(slug)}/menu/items/${encodeURIComponent(itemId)}/image`;
  return objectPath ? appendImageVersion(base, objectPath) : base;
}

function assertValidTimeZone(timeZone: string) {
  const clean = timeZone.trim();
  if (!clean || clean.length > 100) {
    throw new CafeInvalidInputError("Enter a valid IANA timezone.");
  }
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: clean }).format(new Date());
  } catch {
    throw new CafeInvalidInputError("Enter a valid IANA timezone.");
  }
  return clean;
}

async function requireCafeAccess(
  profileId: string,
  user: User,
  manage = false,
) {
  const access = await getCafeProfileAccess(profileId, user);
  if (manage && !access.isOwner && access.permission !== "MANAGE") {
    throw new CafeForbiddenError("Cafe manager permission is required.");
  }
  await assertCafeMenuSchemaReady();
  return access;
}

async function ensureMenuSettings(
  profileId: string,
  executor: DbExecutor = db,
) {
  await executor
    .insert(cafeRestaurantMenuSettingsTable)
    .values({ profileId, timeZone: DEFAULT_TIME_ZONE })
    .onConflictDoNothing();
  const [settings] = await executor
    .select()
    .from(cafeRestaurantMenuSettingsTable)
    .where(eq(cafeRestaurantMenuSettingsTable.profileId, profileId))
    .limit(1);
  if (!settings) throw new CafeMenuSchemaNotReadyError();
  return settings;
}

async function loadRawMenu(
  profileId: string,
  executor: DbExecutor = db,
): Promise<RawMenuData> {
  const settings = await ensureMenuSettings(profileId, executor);
  const categories = await executor
    .select()
    .from(cafeRestaurantMenuCategoriesTable)
    .where(eq(cafeRestaurantMenuCategoriesTable.profileId, profileId))
    .orderBy(
      asc(cafeRestaurantMenuCategoriesTable.sortOrder),
      asc(cafeRestaurantMenuCategoriesTable.createdAt),
    );
  const items = await executor
    .select()
    .from(cafeRestaurantMenuItemsTable)
    .where(eq(cafeRestaurantMenuItemsTable.profileId, profileId))
    .orderBy(
      asc(cafeRestaurantMenuItemsTable.sortOrder),
      asc(cafeRestaurantMenuItemsTable.createdAt),
    );
  const itemIds = items.map((item) => item.id);
  const variants = itemIds.length
    ? await executor
        .select()
        .from(cafeRestaurantMenuVariantsTable)
        .where(inArray(cafeRestaurantMenuVariantsTable.itemId, itemIds))
        .orderBy(
          asc(cafeRestaurantMenuVariantsTable.sortOrder),
          asc(cafeRestaurantMenuVariantsTable.createdAt),
        )
    : [];
  const specials = await executor
    .select()
    .from(cafeRestaurantChefSpecialsTable)
    .where(eq(cafeRestaurantChefSpecialsTable.profileId, profileId))
    .orderBy(
      asc(cafeRestaurantChefSpecialsTable.startsAt),
      asc(cafeRestaurantChefSpecialsTable.createdAt),
    );
  const specialIds = specials.map((special) => special.id);
  const specialItems = specialIds.length
    ? await executor
        .select()
        .from(cafeRestaurantChefSpecialItemsTable)
        .where(inArray(cafeRestaurantChefSpecialItemsTable.specialId, specialIds))
        .orderBy(
          asc(cafeRestaurantChefSpecialItemsTable.sortOrder),
          asc(cafeRestaurantChefSpecialItemsTable.id),
        )
    : [];
  const [publication] = settings.publishedRevisionId
    ? await executor
        .select()
        .from(cafeRestaurantMenuRevisionsTable)
        .where(
          and(
            eq(cafeRestaurantMenuRevisionsTable.id, settings.publishedRevisionId),
            eq(cafeRestaurantMenuRevisionsTable.profileId, profileId),
          ),
        )
        .limit(1)
    : [];

  return {
    settings,
    categories,
    items,
    variants,
    specials,
    specialItems,
    publication: publication ?? null,
  };
}

function fingerprintMenuItem(
  item: RawMenuData["items"][number],
  variants: RawMenuData["variants"],
) {
  return {
    id: item.id,
    categoryId: item.categoryId,
    name: item.name,
    description: item.description,
    diet: item.diet,
    allergens: item.allergens,
    portionLabel: item.portionLabel,
    badge: item.badge,
    available: item.available,
    sortOrder: item.sortOrder,
    imageUrl: null,
    variants: variants
      .filter((variant) => variant.itemId === item.id)
      .map((variant) => ({
        id: variant.id,
        label: variant.label,
        pricePaise: variant.pricePaise,
        sortOrder: variant.sortOrder,
        servesPeopleMin: variant.servesPeopleMin,
        servesPeopleMax: variant.servesPeopleMax,
        servingNote: variant.servingNote,
      })),
  };
}

function fingerprintMenuCategory(
  category: RawMenuData["categories"][number],
) {
  return { id: category.id, name: category.name, sortOrder: category.sortOrder, items: [] };
}

async function saveServingFingerprints(
  profileId: string,
  itemId: string,
  executor: DbExecutor = db,
) {
  const raw = await loadRawMenu(profileId, executor);
  const item = raw.items.find((candidate) => candidate.id === itemId);
  const category = item
    ? raw.categories.find((candidate) => candidate.id === item.categoryId)
    : undefined;
  if (!item || !category) throw new CafeNotFoundError("Menu item not found.");
  const fingerprintItem = fingerprintMenuItem(item, raw.variants);
  if (item.servingVerifiedAt) {
    await executor
      .update(cafeRestaurantMenuItemsTable)
      .set({
        servingSourceFingerprint: itemSourceFingerprint(
          fingerprintItem,
          fingerprintMenuCategory(category),
          null,
        ),
      })
      .where(eq(cafeRestaurantMenuItemsTable.id, itemId));
  }
  for (const variant of raw.variants.filter((candidate) => candidate.itemId === itemId)) {
    if (!variant.servingVerifiedAt) continue;
    await executor
      .update(cafeRestaurantMenuVariantsTable)
      .set({
        servingSourceFingerprint: itemSourceFingerprint(
          fingerprintItem,
          fingerprintMenuCategory(category),
          variant,
        ),
      })
      .where(eq(cafeRestaurantMenuVariantsTable.id, variant.id));
  }
}

function toItemDto(
  item: RawMenuData["items"][number],
  variants: RawMenuData["variants"],
  category: RawMenuData["categories"][number],
  imageUrl: (itemId: string) => string,
  includeSuggestions = true,
) {
  const itemVariants = variants.filter((variant) => variant.itemId === item.id);
  const fingerprintItem = fingerprintMenuItem(item, variants);
  const itemServingCurrent = Boolean(
    item.servingVerifiedAt &&
      item.servingSourceFingerprint ===
        itemSourceFingerprint(fingerprintItem, fingerprintMenuCategory(category), null),
  );
  return {
    id: item.id,
    categoryId: item.categoryId,
    name: item.name,
    description: item.description,
    diet: includeSuggestions || item.dietVerifiedAt ? item.diet : null,
    dietConfirmed: Boolean(item.dietVerifiedAt),
    courseRole: includeSuggestions || item.courseRoleVerifiedAt ? item.courseRole : null,
    courseRoleConfirmed: Boolean(item.courseRole && item.courseRoleVerifiedAt),
    servingConfirmed: itemServingCurrent,
    allergens: item.allergens,
    portionLabel: item.portionLabel,
    servesPeopleMin: includeSuggestions || itemServingCurrent ? item.servesPeopleMin : null,
    servesPeopleMax: includeSuggestions || itemServingCurrent ? item.servesPeopleMax : null,
    servingNote: includeSuggestions || itemServingCurrent ? item.servingNote : null,
    badge: item.badge,
    customBadge: item.customBadge,
    available: item.available,
    sortOrder: item.sortOrder,
    imageUrl: item.imageObjectPath ? imageUrl(item.id) : null,
    variants: itemVariants.map((variant) => {
      const variantServingCurrent = Boolean(
        variant.servingVerifiedAt &&
          variant.servingSourceFingerprint ===
            itemSourceFingerprint(fingerprintItem, fingerprintMenuCategory(category), variant),
      );
      return {
        id: variant.id,
        label: variant.label,
        pricePaise: variant.pricePaise,
        sortOrder: variant.sortOrder,
        servingConfirmed: variantServingCurrent,
        servesPeopleMin: includeSuggestions || variantServingCurrent ? variant.servesPeopleMin : null,
        servesPeopleMax: includeSuggestions || variantServingCurrent ? variant.servesPeopleMax : null,
        servingNote: includeSuggestions || variantServingCurrent ? variant.servingNote : null,
      };
    }),
  };
}

function toDraftDto(profileId: string, raw: RawMenuData, includeSuggestions: boolean) {
  const imageUrl = (itemId: string) => internalMenuImageUrl(profileId, itemId);
  return {
    profileId,
    timeZone: raw.settings.timeZone,
    categories: raw.categories.map((category) => ({
      id: category.id,
      name: category.name,
      sortOrder: category.sortOrder,
      items: raw.items
        .filter((item) => item.categoryId === category.id)
        .map((item) => toItemDto(item, raw.variants, category, imageUrl, includeSuggestions)),
    })),
    chefSpecials: raw.specials.map((special) => ({
      id: special.id,
      description: special.description,
      startsAt: special.startsAt,
      endsAt: special.endsAt,
      timeZone: special.timeZone,
      enabled: special.enabled,
      items: raw.specialItems
        .filter((item) => item.specialId === special.id)
        .map((item) => ({
          itemId: item.itemId,
          specialPricePaise: item.specialPricePaise,
          sortOrder: item.sortOrder,
        })),
    })),
    publication: raw.publication
      ? {
          revision: raw.publication.revision,
          publishedAt: raw.publication.publishedAt,
        }
      : null,
  };
}

function toSnapshot(raw: RawMenuData): CafePublishedMenuSnapshot {
  return {
    timeZone: raw.settings.timeZone,
    categories: raw.categories.map((category) => ({
      id: category.id,
      name: category.name,
      sortOrder: category.sortOrder,
      items: raw.items
        .filter((item) => item.categoryId === category.id)
        .map((item) => {
          const itemVariants = raw.variants.filter((variant) => variant.itemId === item.id);
          const fingerprintItem = fingerprintMenuItem(item, raw.variants);
          const itemServingCurrent = Boolean(
            item.servingVerifiedAt &&
              item.servingSourceFingerprint ===
                itemSourceFingerprint(fingerprintItem, fingerprintMenuCategory(category), null),
          );
          return ({
          id: item.id,
          categoryId: item.categoryId,
          name: item.name,
          description: item.description,
          diet: item.dietVerifiedAt ? item.diet : null,
          dietConfirmed: Boolean(item.dietVerifiedAt),
          courseRole: item.courseRoleVerifiedAt ? item.courseRole : null,
          allergens: item.allergens,
          portionLabel: item.portionLabel,
          servesPeopleMin: itemServingCurrent ? item.servesPeopleMin : null,
          servesPeopleMax: itemServingCurrent ? item.servesPeopleMax : null,
          servingNote: itemServingCurrent ? item.servingNote : null,
          badge: item.badge,
          customBadge: item.customBadge,
          available: item.available,
          sortOrder: item.sortOrder,
          imageObjectPath: item.imageObjectPath,
          variants: itemVariants.map((variant) => {
            const variantServingCurrent = Boolean(
              variant.servingVerifiedAt &&
                variant.servingSourceFingerprint ===
                    itemSourceFingerprint(fingerprintItem, fingerprintMenuCategory(category), variant),
            );
            return ({
              id: variant.id,
              label: variant.label,
              pricePaise: variant.pricePaise,
              sortOrder: variant.sortOrder,
              servesPeopleMin: variantServingCurrent ? variant.servesPeopleMin : null,
              servesPeopleMax: variantServingCurrent ? variant.servesPeopleMax : null,
              servingNote: variantServingCurrent ? variant.servingNote : null,
            });
          }),
        });
        }),
    })),
    chefSpecials: raw.specials.map((special) => ({
      id: special.id,
      description: special.description,
      startsAt: special.startsAt.toISOString(),
      endsAt: special.endsAt.toISOString(),
      timeZone: special.timeZone,
      enabled: special.enabled,
      items: raw.specialItems
        .filter((item) => item.specialId === special.id)
        .map((item) => ({
          itemId: item.itemId,
          specialPricePaise: item.specialPricePaise,
          sortOrder: item.sortOrder,
        })),
    })),
  };
}

function categoryDto(row: typeof cafeRestaurantMenuCategoriesTable.$inferSelect) {
  return { id: row.id, name: row.name, sortOrder: row.sortOrder, items: [] };
}

async function assertCategoryBelongsToProfile(
  profileId: string,
  categoryId: string,
  executor: DbExecutor = db,
) {
  const [category] = await executor
    .select({ id: cafeRestaurantMenuCategoriesTable.id })
    .from(cafeRestaurantMenuCategoriesTable)
    .where(
      and(
        eq(cafeRestaurantMenuCategoriesTable.id, categoryId),
        eq(cafeRestaurantMenuCategoriesTable.profileId, profileId),
      ),
    )
    .limit(1);
  if (!category) throw new CafeNotFoundError("Menu category not found.");
}

function normalizeItemInput(input: CafeMenuItemInput) {
  const name = input.name.trim();
  if (!name) throw new CafeInvalidInputError("Enter a dish name.");
  const variants = input.variants.map((variant, index) => {
    const servesPeopleMin = variant.servesPeopleMin ?? null;
    const servesPeopleMax = variant.servesPeopleMax ?? null;
    const servingNote = variant.servingNote?.trim() || null;
    const hasServing = servesPeopleMin !== null || servingNote !== null;
    return {
      label: variant.label.trim(),
      pricePaise: variant.pricePaise,
      sortOrder: index,
      servesPeopleMin,
      servesPeopleMax,
      servingNote,
      servingConfirmed: Boolean(variant.servingConfirmed && hasServing),
    };
  });
  if (variants.some((variant) => !variant.label)) {
    throw new CafeInvalidInputError("Every price option needs a label.");
  }
  const variantLabels = variants.map((variant) => variant.label.toLowerCase());
  if (new Set(variantLabels).size !== variantLabels.length) {
    throw new CafeInvalidInputError("Price option labels must be unique.");
  }
  const validateServingRange = (min: number | null, max: number | null) => {
    if (min === null && max === null) return;
    if (
      !Number.isInteger(min) ||
      !Number.isInteger(max) ||
      min! < 1 ||
      max! < min! ||
      max! > 50
    ) {
      throw new CafeInvalidInputError(
        "Serving ranges must include both numbers, from 1 to 50, with the minimum no greater than the maximum.",
      );
    }
  };
  validateServingRange(
    input.servesPeopleMin ?? null,
    input.servesPeopleMax ?? null,
  );
  for (const variant of variants) {
    validateServingRange(variant.servesPeopleMin, variant.servesPeopleMax);
  }
  const itemServesPeopleMin = input.servesPeopleMin ?? null;
  const itemServesPeopleMax = input.servesPeopleMax ?? null;
  const itemServingNote = input.servingNote?.trim() || null;
  const hasItemServing = itemServesPeopleMin !== null || itemServingNote !== null;
  return {
    categoryId: input.categoryId,
    name,
    description: input.description?.trim() || null,
    diet: input.diet ?? null,
    dietConfirmed: Boolean(input.dietConfirmed && input.diet !== null),
    courseRole: input.courseRole ?? null,
    courseRoleConfirmed: Boolean(input.courseRole && input.courseRoleConfirmed),
    allergens: [...new Set(input.allergens.map((value) => value.trim()).filter(Boolean))],
    portionLabel: input.portionLabel?.trim() || null,
    servesPeopleMin: itemServesPeopleMin,
    servesPeopleMax: itemServesPeopleMax,
    servingNote: itemServingNote,
    servingConfirmed: Boolean(input.servingConfirmed && hasItemServing),
    badge: input.badge?.trim() || null,
    customBadge: input.customBadge === undefined
      ? undefined
      : input.customBadge?.trim() || null,
    available: input.available,
    variants,
  };
}

async function insertVariants(
  itemId: string,
  variants: Array<{
    label: string;
    pricePaise: number;
    sortOrder: number;
    servesPeopleMin: number | null;
    servesPeopleMax: number | null;
    servingNote: string | null;
    servingConfirmed: boolean;
  }>,
  userId: string,
  executor: DbExecutor = db,
) {
  await executor.insert(cafeRestaurantMenuVariantsTable).values(
    variants.map((variant) => ({
      itemId,
      label: variant.label,
      pricePaise: variant.pricePaise,
      sortOrder: variant.sortOrder,
      servesPeopleMin: variant.servesPeopleMin,
      servesPeopleMax: variant.servesPeopleMax,
      servingNote: variant.servingNote,
      servingVerifiedByUserId: variant.servingConfirmed ? userId : null,
      servingVerifiedAt: variant.servingConfirmed ? new Date() : null,
    })),
  );
}

export async function getCafeRestaurantMenu(
  profileId: string,
  user: User,
  projection: "draft" | "verified" = "draft",
) {
  const access = await requireCafeAccess(profileId, user);
  const raw = await loadRawMenu(profileId);
  return toDraftDto(profileId, raw, projection === "draft" && (access.isOwner || access.permission === "MANAGE"));
}

export async function updateCafeRestaurantMenuSettings(
  profileId: string,
  timeZone: string,
  user: User,
) {
  await requireCafeAccess(profileId, user, true);
  const validatedTimeZone = assertValidTimeZone(timeZone);
  await ensureMenuSettings(profileId);
  await db
    .update(cafeRestaurantMenuSettingsTable)
    .set({ timeZone: validatedTimeZone, updatedAt: new Date() })
    .where(eq(cafeRestaurantMenuSettingsTable.profileId, profileId));
  return getCafeRestaurantMenu(profileId, user);
}

export async function createCafeMenuCategory(
  profileId: string,
  rawName: string,
  user: User,
) {
  await requireCafeAccess(profileId, user, true);
  const name = rawName.trim();
  if (!name) throw new CafeInvalidInputError("Enter a category name.");
  const existing = await db
    .select({ id: cafeRestaurantMenuCategoriesTable.id })
    .from(cafeRestaurantMenuCategoriesTable)
    .where(
      and(
        eq(cafeRestaurantMenuCategoriesTable.profileId, profileId),
        sql`lower(${cafeRestaurantMenuCategoriesTable.name}) = lower(${name})`,
      ),
    )
    .limit(1);
  if (existing.length) {
    throw new CafeConflictError("A category with this name already exists.");
  }
  const [order] = await db
    .select({
      nextOrder: sql<number>`coalesce(max(${cafeRestaurantMenuCategoriesTable.sortOrder}), -1) + 1`,
    })
    .from(cafeRestaurantMenuCategoriesTable)
    .where(eq(cafeRestaurantMenuCategoriesTable.profileId, profileId));
  const [category] = await db
    .insert(cafeRestaurantMenuCategoriesTable)
    .values({ profileId, name, sortOrder: Number(order?.nextOrder ?? 0) })
    .returning();
  if (!category) throw new CafeInvalidInputError("The category could not be saved.");
  await ensureMenuSettings(profileId);
  return categoryDto(category);
}

export async function updateCafeMenuCategory(
  profileId: string,
  categoryId: string,
  rawName: string,
  user: User,
) {
  await requireCafeAccess(profileId, user, true);
  const name = rawName.trim();
  if (!name) throw new CafeInvalidInputError("Enter a category name.");
  const [category] = await db
    .select()
    .from(cafeRestaurantMenuCategoriesTable)
    .where(
      and(
        eq(cafeRestaurantMenuCategoriesTable.id, categoryId),
        eq(cafeRestaurantMenuCategoriesTable.profileId, profileId),
      ),
    )
    .limit(1);
  if (!category) throw new CafeNotFoundError("Menu category not found.");
  const [duplicate] = await db
    .select({ id: cafeRestaurantMenuCategoriesTable.id })
    .from(cafeRestaurantMenuCategoriesTable)
    .where(
      and(
        eq(cafeRestaurantMenuCategoriesTable.profileId, profileId),
        sql`lower(${cafeRestaurantMenuCategoriesTable.name}) = lower(${name})`,
        sql`${cafeRestaurantMenuCategoriesTable.id} <> ${categoryId}`,
      ),
    )
    .limit(1);
  if (duplicate) {
    throw new CafeConflictError("A category with this name already exists.");
  }
  const [updated] = await db
    .update(cafeRestaurantMenuCategoriesTable)
    .set({ name, updatedAt: new Date() })
    .where(eq(cafeRestaurantMenuCategoriesTable.id, categoryId))
    .returning();
  if (!updated) throw new CafeNotFoundError("Menu category not found.");
  return categoryDto(updated);
}

export async function deleteCafeMenuCategory(
  profileId: string,
  categoryId: string,
  user: User,
) {
  await requireCafeAccess(profileId, user, true);
  const [category] = await db
    .select({ id: cafeRestaurantMenuCategoriesTable.id })
    .from(cafeRestaurantMenuCategoriesTable)
    .where(
      and(
        eq(cafeRestaurantMenuCategoriesTable.id, categoryId),
        eq(cafeRestaurantMenuCategoriesTable.profileId, profileId),
      ),
    )
    .limit(1);
  if (!category) throw new CafeNotFoundError("Menu category not found.");
  const [itemCount] = await db
    .select({ count: sql<number>`count(*)` })
    .from(cafeRestaurantMenuItemsTable)
    .where(eq(cafeRestaurantMenuItemsTable.categoryId, categoryId));
  if (Number(itemCount?.count ?? 0) > 0) {
    throw new CafeConflictError(
      "Move or delete this category's menu items before deleting the category.",
    );
  }
  await db
    .delete(cafeRestaurantMenuCategoriesTable)
    .where(eq(cafeRestaurantMenuCategoriesTable.id, categoryId));
  return { id: categoryId, status: "deleted", profileId };
}

export async function createCafeMenuItem(
  profileId: string,
  input: CafeMenuItemInput,
  user: User,
) {
  await requireCafeAccess(profileId, user, true);
  const normalized = normalizeItemInput(input);
  await assertCategoryBelongsToProfile(profileId, normalized.categoryId);
  await ensureMenuSettings(profileId);
  const [order] = await db
    .select({
      nextOrder: sql<number>`coalesce(max(${cafeRestaurantMenuItemsTable.sortOrder}), -1) + 1`,
    })
    .from(cafeRestaurantMenuItemsTable)
    .where(
      and(
        eq(cafeRestaurantMenuItemsTable.profileId, profileId),
        eq(cafeRestaurantMenuItemsTable.categoryId, normalized.categoryId),
      ),
    );
  const [item] = await db.transaction(async (tx) => {
    const [created] = await tx
      .insert(cafeRestaurantMenuItemsTable)
      .values({
        profileId,
        categoryId: normalized.categoryId,
        name: normalized.name,
        description: normalized.description,
        diet: normalized.diet,
        dietVerifiedByUserId: normalized.diet ? user.id : null,
        dietVerifiedAt: normalized.diet ? new Date() : null,
        courseRole: normalized.courseRole,
        courseRoleVerifiedByUserId: normalized.courseRole ? user.id : null,
        courseRoleVerifiedAt: normalized.courseRole ? new Date() : null,
        allergens: normalized.allergens,
        portionLabel: normalized.portionLabel,
        servesPeopleMin: normalized.servesPeopleMin,
        servesPeopleMax: normalized.servesPeopleMax,
        servingNote: normalized.servingNote,
        servingVerifiedByUserId:
          normalized.servesPeopleMin !== null || normalized.servesPeopleMax !== null || normalized.servingNote !== null
            ? user.id
            : null,
        servingVerifiedAt:
          normalized.servesPeopleMin !== null || normalized.servesPeopleMax !== null || normalized.servingNote !== null
            ? new Date()
            : null,
        badge: normalized.badge,
        customBadge: normalized.customBadge ?? null,
        available: normalized.available,
        sortOrder: Number(order?.nextOrder ?? 0),
      })
      .returning();
    if (!created) return [];
    await insertVariants(
      created.id,
      normalized.variants.map((variant) => ({
        ...variant,
        servingConfirmed:
          variant.servesPeopleMin !== null ||
          variant.servesPeopleMax !== null ||
          variant.servingNote !== null,
      })),
      user.id,
      tx as unknown as DbExecutor,
    );
    await saveServingFingerprints(profileId, created.id, tx as unknown as DbExecutor);
    return [created];
  });
  if (!item) throw new CafeInvalidInputError("The menu item could not be saved.");
  const raw = await loadRawMenu(profileId);
  const itemDto = raw.items.find((row) => row.id === item.id);
  const category = raw.categories.find((row) => row.id === itemDto?.categoryId);
  if (!itemDto || !category) throw new CafeNotFoundError("Menu item not found after saving.");
  return toItemDto(itemDto, raw.variants, category, (id) => internalMenuImageUrl(profileId, id));
}

export async function updateCafeMenuItem(
  profileId: string,
  itemId: string,
  input: CafeMenuItemInput,
  user: User,
) {
  await requireCafeAccess(profileId, user, true);
  await assertCategoryBelongsToProfile(profileId, input.categoryId);
  const [existing] = await db
    .select()
    .from(cafeRestaurantMenuItemsTable)
    .where(
      and(
        eq(cafeRestaurantMenuItemsTable.id, itemId),
        eq(cafeRestaurantMenuItemsTable.profileId, profileId),
      ),
    )
    .limit(1);
  if (!existing) throw new CafeNotFoundError("Menu item not found.");
  // Older PATCH clients may omit optional fields. Only explicit null clears them.
  const storedVariants = await db.select().from(cafeRestaurantMenuVariantsTable)
    .where(eq(cafeRestaurantMenuVariantsTable.itemId, itemId));
  const normalized = normalizeItemInput({
    courseRole: existing.courseRole,
    servesPeopleMin: existing.servesPeopleMin,
    servesPeopleMax: existing.servesPeopleMax,
    servingNote: existing.servingNote,
    ...input,
    variants: input.variants.map((variant) => {
      const stored = storedVariants.find((row) => row.label.toLowerCase() === variant.label.trim().toLowerCase());
      return {
        servesPeopleMin: stored?.servesPeopleMin,
        servesPeopleMax: stored?.servesPeopleMax,
        servingNote: stored?.servingNote,
        ...variant,
      };
    }),
  });
  const existingRaw = await loadRawMenu(profileId);
  const existingCategory = existingRaw.categories.find((category) => category.id === existing.categoryId);
  const existingFingerprintItem = fingerprintMenuItem(existing, existingRaw.variants);
  const existingServingCurrent = Boolean(
    existingCategory &&
      existing.servingVerifiedAt &&
      existing.servingSourceFingerprint ===
        itemSourceFingerprint(existingFingerprintItem, fingerprintMenuCategory(existingCategory), null),
  );
  const dietTrusted = Boolean(
    normalized.diet &&
      (normalized.dietConfirmed ||
        normalized.diet !== existing.diet ||
        (normalized.diet === existing.diet && existing.dietVerifiedAt)),
  );
  const courseRoleTrusted = Boolean(
    normalized.courseRole &&
      (normalized.courseRoleConfirmed ||
        normalized.courseRole !== existing.courseRole ||
        (normalized.courseRole === existing.courseRole && existing.courseRoleVerifiedAt)),
  );
  const itemHasServing =
    normalized.servesPeopleMin !== null ||
    normalized.servesPeopleMax !== null ||
    normalized.servingNote !== null;
  const itemServingValuesUnchanged =
    normalized.servesPeopleMin === existing.servesPeopleMin &&
    normalized.servesPeopleMax === existing.servesPeopleMax &&
    normalized.servingNote === existing.servingNote;
  const itemServingValuesChanged = !itemServingValuesUnchanged;
  const itemServingTrusted = Boolean(
    itemHasServing &&
      (normalized.servingConfirmed ||
        itemServingValuesChanged ||
        (existingServingCurrent && itemServingValuesUnchanged)),
  );
  const variantsForSave = normalized.variants.map((variant) => {
    const stored = storedVariants.find(
      (row) => row.label.toLowerCase() === variant.label.toLowerCase(),
    );
    const storedServingCurrent = Boolean(
      existingCategory &&
        stored?.servingVerifiedAt &&
        stored.servingSourceFingerprint ===
          itemSourceFingerprint(existingFingerprintItem, fingerprintMenuCategory(existingCategory), stored),
    );
    const variantHasServing =
      variant.servesPeopleMin !== null ||
      variant.servesPeopleMax !== null ||
      variant.servingNote !== null;
    const unchangedServing =
      stored?.servesPeopleMin === variant.servesPeopleMin &&
      stored?.servesPeopleMax === variant.servesPeopleMax &&
      stored?.servingNote === variant.servingNote &&
      stored?.pricePaise === variant.pricePaise &&
      stored?.label === variant.label;
    const servingChanged =
      stored?.servesPeopleMin !== variant.servesPeopleMin ||
      stored?.servesPeopleMax !== variant.servesPeopleMax ||
      stored?.servingNote !== variant.servingNote;
    return {
      ...variant,
      servingConfirmed: Boolean(
        variantHasServing &&
          (variant.servingConfirmed ||
            servingChanged ||
            !stored ||
            (storedServingCurrent && unchangedServing)),
      ),
    };
  });
  const [order] = existing.categoryId !== normalized.categoryId
    ? await db
        .select({
          nextOrder: sql<number>`coalesce(max(${cafeRestaurantMenuItemsTable.sortOrder}), -1) + 1`,
        })
        .from(cafeRestaurantMenuItemsTable)
        .where(
          and(
            eq(cafeRestaurantMenuItemsTable.profileId, profileId),
            eq(cafeRestaurantMenuItemsTable.categoryId, normalized.categoryId),
          ),
        )
    : [{ nextOrder: existing.sortOrder }];

  await db.transaction(async (tx) => {
    await tx
      .update(cafeRestaurantMenuItemsTable)
      .set({
        categoryId: normalized.categoryId,
        name: normalized.name,
        description: normalized.description,
        diet: normalized.diet,
        dietVerifiedByUserId: dietTrusted ? user.id : null,
        dietVerifiedAt: dietTrusted ? new Date() : null,
        courseRole: normalized.courseRole,
        courseRoleVerifiedByUserId: courseRoleTrusted ? user.id : null,
        courseRoleVerifiedAt: courseRoleTrusted ? new Date() : null,
        allergens: normalized.allergens,
        portionLabel: normalized.portionLabel,
        servesPeopleMin: normalized.servesPeopleMin,
        servesPeopleMax: normalized.servesPeopleMax,
        servingNote: normalized.servingNote,
        servingSourceFingerprint: null,
        servingVerifiedByUserId: itemServingTrusted ? user.id : null,
        servingVerifiedAt: itemServingTrusted ? new Date() : null,
        badge: normalized.badge,
        ...(normalized.customBadge !== undefined
          ? { customBadge: normalized.customBadge }
          : {}),
        available: normalized.available,
        sortOrder: Number(order?.nextOrder ?? 0),
        updatedAt: new Date(),
      })
      .where(
        and(
          eq(cafeRestaurantMenuItemsTable.id, itemId),
          eq(cafeRestaurantMenuItemsTable.profileId, profileId),
        ),
      );
    await tx
      .delete(cafeRestaurantMenuVariantsTable)
      .where(eq(cafeRestaurantMenuVariantsTable.itemId, itemId));
    await insertVariants(
      itemId,
      variantsForSave,
      user.id,
      tx as unknown as DbExecutor,
    );
    await saveServingFingerprints(profileId, itemId, tx as unknown as DbExecutor);
  });
  const raw = await loadRawMenu(profileId);
  const item = raw.items.find((row) => row.id === itemId);
  const category = raw.categories.find((row) => row.id === item?.categoryId);
  if (!item || !category) throw new CafeNotFoundError("Menu item not found.");
  return toItemDto(item, raw.variants, category, (id) => internalMenuImageUrl(profileId, id));
}

export async function duplicateCafeMenuItem(
  profileId: string,
  itemId: string,
  user: User,
) {
  await requireCafeAccess(profileId, user, true);
  const [source] = await db
    .select()
    .from(cafeRestaurantMenuItemsTable)
    .where(
      and(
        eq(cafeRestaurantMenuItemsTable.id, itemId),
        eq(cafeRestaurantMenuItemsTable.profileId, profileId),
      ),
    )
    .limit(1);
  if (!source) throw new CafeNotFoundError("Menu item not found.");
  const sourceVariants = await db
    .select()
    .from(cafeRestaurantMenuVariantsTable)
    .where(eq(cafeRestaurantMenuVariantsTable.itemId, itemId))
    .orderBy(
      asc(cafeRestaurantMenuVariantsTable.sortOrder),
      asc(cafeRestaurantMenuVariantsTable.createdAt),
    );
  const [order] = await db
    .select({
      nextOrder: sql<number>`coalesce(max(${cafeRestaurantMenuItemsTable.sortOrder}), -1) + 1`,
    })
    .from(cafeRestaurantMenuItemsTable)
    .where(
      and(
        eq(cafeRestaurantMenuItemsTable.profileId, profileId),
        eq(cafeRestaurantMenuItemsTable.categoryId, source.categoryId),
      ),
    );
  const copyName = `${source.name.slice(0, 113).trim()} (copy)`;
  const [copy] = await db.transaction(async (tx) => {
    const [created] = await tx
      .insert(cafeRestaurantMenuItemsTable)
      .values({
        profileId,
        categoryId: source.categoryId,
        name: copyName,
        description: source.description,
        diet: source.diet,
        dietVerifiedByUserId: null,
        dietVerifiedAt: null,
        courseRole: null,
        courseRoleVerifiedByUserId: null,
        courseRoleVerifiedAt: null,
        allergens: source.allergens,
        portionLabel: source.portionLabel,
        badge: source.badge,
        customBadge: source.customBadge,
        available: source.available,
        sortOrder: Number(order?.nextOrder ?? 0),
        imageObjectPath: source.imageObjectPath,
      })
      .returning();
    if (!created) return [];
    if (sourceVariants.length) {
      await insertVariants(
        created.id,
        sourceVariants.map((variant, sortOrder) => ({
          label: variant.label,
          pricePaise: variant.pricePaise,
          sortOrder,
          servesPeopleMin: null,
          servesPeopleMax: null,
          servingNote: null,
          servingConfirmed: false,
        })),
        user.id,
        tx as unknown as DbExecutor,
      );
    }
    return [created];
  });
  if (!copy) throw new CafeInvalidInputError("The menu item could not be duplicated.");
  const raw = await loadRawMenu(profileId);
  const item = raw.items.find((row) => row.id === copy.id);
  const category = raw.categories.find((row) => row.id === item?.categoryId);
  if (!item || !category) throw new CafeNotFoundError("Menu item not found after duplicating.");
  return toItemDto(item, raw.variants, category, (id) => internalMenuImageUrl(profileId, id));
}

async function cleanupMenuImageIfUnreferenced(objectPath: string | null | undefined) {
  if (!objectPath?.startsWith(IMAGE_PATH_PREFIX)) return;
  const [draftReference] = await db
    .select({ id: cafeRestaurantMenuItemsTable.id })
    .from(cafeRestaurantMenuItemsTable)
    .where(eq(cafeRestaurantMenuItemsTable.imageObjectPath, objectPath))
    .limit(1);
  const [revisionReference] = await db
    .select({ id: cafeRestaurantMenuRevisionAssetsTable.id })
    .from(cafeRestaurantMenuRevisionAssetsTable)
    .where(eq(cafeRestaurantMenuRevisionAssetsTable.objectPath, objectPath))
    .limit(1);
  if (draftReference || revisionReference) return;
  try {
    const file = await objectStorage.getObjectEntityFile(objectPath);
    await file.delete({ ignoreNotFound: true });
  } catch (error) {
    if (!(error instanceof ObjectNotFoundError)) throw error;
  }
  await db
    .delete(objectUploadsTable)
    .where(eq(objectUploadsTable.objectPath, objectPath));
}

export async function deleteCafeMenuItem(
  profileId: string,
  itemId: string,
  user: User,
) {
  await requireCafeAccess(profileId, user, true);
  const [item] = await db
    .select()
    .from(cafeRestaurantMenuItemsTable)
    .where(
      and(
        eq(cafeRestaurantMenuItemsTable.id, itemId),
        eq(cafeRestaurantMenuItemsTable.profileId, profileId),
      ),
    )
    .limit(1);
  if (!item) throw new CafeNotFoundError("Menu item not found.");

  await db.transaction(async (tx) => {
    const affectedSpecialItems = await tx
      .select({
        specialId: cafeRestaurantChefSpecialItemsTable.specialId,
        id: cafeRestaurantChefSpecialItemsTable.id,
      })
      .from(cafeRestaurantChefSpecialItemsTable)
      .where(
        and(
          eq(cafeRestaurantChefSpecialItemsTable.profileId, profileId),
          eq(cafeRestaurantChefSpecialItemsTable.itemId, itemId),
        ),
      );
    for (const specialItem of affectedSpecialItems) {
      const [count] = await tx
        .select({
          itemCount: sql<number>`count(*)`,
        })
        .from(cafeRestaurantChefSpecialItemsTable)
        .where(eq(cafeRestaurantChefSpecialItemsTable.specialId, specialItem.specialId));
      if (Number(count?.itemCount ?? 0) <= 1) {
        await tx
          .delete(cafeRestaurantChefSpecialsTable)
          .where(eq(cafeRestaurantChefSpecialsTable.id, specialItem.specialId));
      } else {
        await tx
          .delete(cafeRestaurantChefSpecialItemsTable)
          .where(eq(cafeRestaurantChefSpecialItemsTable.id, specialItem.id));
      }
    }
    await tx
      .delete(cafeRestaurantMenuItemsTable)
      .where(eq(cafeRestaurantMenuItemsTable.id, itemId));
  });
  await cleanupMenuImageIfUnreferenced(item.imageObjectPath);
  return { id: itemId, status: "deleted", profileId };
}

export async function removeCafeMenuItemImage(
  profileId: string,
  itemId: string,
  user: User,
) {
  await requireCafeAccess(profileId, user, true);
  const [item] = await db
    .select()
    .from(cafeRestaurantMenuItemsTable)
    .where(
      and(
        eq(cafeRestaurantMenuItemsTable.id, itemId),
        eq(cafeRestaurantMenuItemsTable.profileId, profileId),
      ),
    )
    .limit(1);
  if (!item) throw new CafeNotFoundError("Menu item not found.");
  if (!item.imageObjectPath) {
    return { id: itemId, status: "unchanged", profileId };
  }
  await db
    .update(cafeRestaurantMenuItemsTable)
    .set({ imageObjectPath: null, updatedAt: new Date() })
    .where(
      and(
        eq(cafeRestaurantMenuItemsTable.id, itemId),
        eq(cafeRestaurantMenuItemsTable.profileId, profileId),
      ),
    );
  await cleanupMenuImageIfUnreferenced(item.imageObjectPath);
  return { id: itemId, status: "image-removed", profileId };
}

export async function reorderCafeMenu(
  profileId: string,
  input: CafeMenuOrderInput,
  user: User,
) {
  await requireCafeAccess(profileId, user, true);
  const currentCategories = await db
    .select({ id: cafeRestaurantMenuCategoriesTable.id })
    .from(cafeRestaurantMenuCategoriesTable)
    .where(eq(cafeRestaurantMenuCategoriesTable.profileId, profileId));
  const currentItems = await db
    .select({
      id: cafeRestaurantMenuItemsTable.id,
      categoryId: cafeRestaurantMenuItemsTable.categoryId,
    })
    .from(cafeRestaurantMenuItemsTable)
    .where(eq(cafeRestaurantMenuItemsTable.profileId, profileId));
  const categorySet = new Set(currentCategories.map((category) => category.id));
  const itemSet = new Set(currentItems.map((item) => item.id));
  const categoryIds = input.categoryIds;
  const itemIds = input.categories.flatMap((category) => category.itemIds);
  const categoryOrderIds = input.categories.map((category) => category.categoryId);
  if (
    categoryIds.length !== categorySet.size ||
    new Set(categoryIds).size !== categoryIds.length ||
    categoryIds.some((id) => !categorySet.has(id)) ||
    categoryOrderIds.length !== categorySet.size ||
    new Set(categoryOrderIds).size !== categoryOrderIds.length ||
    categoryOrderIds.some((id) => !categorySet.has(id)) ||
    categoryIds.some((id, index) => id !== categoryOrderIds[index]) ||
    itemIds.length !== itemSet.size ||
    new Set(itemIds).size !== itemIds.length ||
    itemIds.some((id) => !itemSet.has(id))
  ) {
    throw new CafeInvalidInputError(
      "The menu order must contain every category and item exactly once.",
    );
  }
  await db.transaction(async (tx) => {
    for (const [sortOrder, categoryId] of categoryIds.entries()) {
      await tx
        .update(cafeRestaurantMenuCategoriesTable)
        .set({ sortOrder, updatedAt: new Date() })
        .where(
          and(
            eq(cafeRestaurantMenuCategoriesTable.id, categoryId),
            eq(cafeRestaurantMenuCategoriesTable.profileId, profileId),
          ),
        );
    }
    for (const category of input.categories) {
      for (const [sortOrder, itemId] of category.itemIds.entries()) {
        await tx
          .update(cafeRestaurantMenuItemsTable)
          .set({
            categoryId: category.categoryId,
            sortOrder,
            updatedAt: new Date(),
          })
          .where(
            and(
              eq(cafeRestaurantMenuItemsTable.id, itemId),
              eq(cafeRestaurantMenuItemsTable.profileId, profileId),
            ),
          );
      }
    }
  });
  return getCafeRestaurantMenu(profileId, user);
}

function validateSpecialInput(input: CafeChefSpecialInput) {
  const startsAt = new Date(input.startsAt.valueOf());
  const endsAt = new Date(input.endsAt.valueOf());
  if (
    !Number.isFinite(startsAt.getTime()) ||
    !Number.isFinite(endsAt.getTime()) ||
    startsAt >= endsAt
  ) {
    throw new CafeInvalidInputError(
      "Choose a valid one-time start and end. The end must be after the start.",
    );
  }
  const uniqueItems = new Set(input.items.map((item) => item.itemId));
  if (uniqueItems.size !== input.items.length) {
    throw new CafeInvalidInputError("A dish can only appear once in a special.");
  }
  return { startsAt, endsAt };
}

async function assertSpecialItemsBelongToProfile(
  profileId: string,
  itemIds: string[],
  executor: DbExecutor = db,
) {
  const rows = itemIds.length
    ? await executor
        .select({ id: cafeRestaurantMenuItemsTable.id })
        .from(cafeRestaurantMenuItemsTable)
        .where(
          and(
            eq(cafeRestaurantMenuItemsTable.profileId, profileId),
            inArray(cafeRestaurantMenuItemsTable.id, itemIds),
          ),
        )
    : [];
  if (rows.length !== itemIds.length) {
    throw new CafeInvalidInputError(
      "Every Chef's Special dish must belong to this Cafe menu.",
    );
  }
}

function specialItemRows(
  profileId: string,
  specialId: string,
  items: CafeChefSpecialInput["items"],
) {
  return items.map((item, sortOrder) => ({
    profileId,
    specialId,
    itemId: item.itemId,
    specialPricePaise: item.specialPricePaise,
    sortOrder,
  }));
}

function toSpecialDto(
  special: typeof cafeRestaurantChefSpecialsTable.$inferSelect,
  items: typeof cafeRestaurantChefSpecialItemsTable.$inferSelect[],
) {
  return {
    id: special.id,
    description: special.description,
    startsAt: special.startsAt,
    endsAt: special.endsAt,
    timeZone: special.timeZone,
    enabled: special.enabled,
    items: items
      .filter((item) => item.specialId === special.id)
      .map((item) => ({
        itemId: item.itemId,
        specialPricePaise: item.specialPricePaise,
        sortOrder: item.sortOrder,
      })),
  };
}

export async function createCafeChefSpecial(
  profileId: string,
  input: CafeChefSpecialInput,
  user: User,
) {
  await requireCafeAccess(profileId, user, true);
  const { startsAt, endsAt } = validateSpecialInput(input);
  await assertSpecialItemsBelongToProfile(
    profileId,
    input.items.map((item) => item.itemId),
  );
  const settings = await ensureMenuSettings(profileId);
  const [special] = await db.transaction(async (tx) => {
    const [created] = await tx
      .insert(cafeRestaurantChefSpecialsTable)
      .values({
        profileId,
        description: input.description?.trim() || null,
        timeZone: settings.timeZone,
        startsAt,
        endsAt,
        enabled: input.enabled,
      })
      .returning();
    if (!created) return [];
    await tx
      .insert(cafeRestaurantChefSpecialItemsTable)
      .values(specialItemRows(profileId, created.id, input.items));
    return [created];
  });
  if (!special) throw new CafeInvalidInputError("The Chef's Special could not be saved.");
  const items = await db
    .select()
    .from(cafeRestaurantChefSpecialItemsTable)
    .where(eq(cafeRestaurantChefSpecialItemsTable.specialId, special.id));
  return toSpecialDto(special, items);
}

export async function updateCafeChefSpecial(
  profileId: string,
  specialId: string,
  input: CafeChefSpecialInput,
  user: User,
) {
  await requireCafeAccess(profileId, user, true);
  const { startsAt, endsAt } = validateSpecialInput(input);
  await assertSpecialItemsBelongToProfile(
    profileId,
    input.items.map((item) => item.itemId),
  );
  const [existing] = await db
    .select()
    .from(cafeRestaurantChefSpecialsTable)
    .where(
      and(
        eq(cafeRestaurantChefSpecialsTable.id, specialId),
        eq(cafeRestaurantChefSpecialsTable.profileId, profileId),
      ),
    )
    .limit(1);
  if (!existing) throw new CafeNotFoundError("Chef's Special not found.");
  const settings = await ensureMenuSettings(profileId);
  const [updated] = await db.transaction(async (tx) => {
    const [saved] = await tx
      .update(cafeRestaurantChefSpecialsTable)
      .set({
        description: input.description?.trim() || null,
        timeZone: settings.timeZone,
        startsAt,
        endsAt,
        enabled: input.enabled,
        updatedAt: new Date(),
      })
      .where(
        and(
          eq(cafeRestaurantChefSpecialsTable.id, specialId),
          eq(cafeRestaurantChefSpecialsTable.profileId, profileId),
        ),
      )
      .returning();
    await tx
      .delete(cafeRestaurantChefSpecialItemsTable)
      .where(eq(cafeRestaurantChefSpecialItemsTable.specialId, specialId));
    await tx
      .insert(cafeRestaurantChefSpecialItemsTable)
      .values(specialItemRows(profileId, specialId, input.items));
    return [saved];
  });
  if (!updated) throw new CafeNotFoundError("Chef's Special not found.");
  const items = await db
    .select()
    .from(cafeRestaurantChefSpecialItemsTable)
    .where(eq(cafeRestaurantChefSpecialItemsTable.specialId, specialId));
  return toSpecialDto(updated, items);
}

export async function deleteCafeChefSpecial(
  profileId: string,
  specialId: string,
  user: User,
) {
  await requireCafeAccess(profileId, user, true);
  const [deleted] = await db
    .delete(cafeRestaurantChefSpecialsTable)
    .where(
      and(
        eq(cafeRestaurantChefSpecialsTable.id, specialId),
        eq(cafeRestaurantChefSpecialsTable.profileId, profileId),
      ),
    )
    .returning({ id: cafeRestaurantChefSpecialsTable.id });
  if (!deleted) throw new CafeNotFoundError("Chef's Special not found.");
  return { id: specialId, status: "deleted", profileId };
}

export async function publishCafeRestaurantMenu(
  profileId: string,
  user: User,
) {
  await requireCafeAccess(profileId, user, true);
  await ensureMenuSettings(profileId);
  await db.transaction(async (tx) => {
    const executor = tx as unknown as DbExecutor;
    const raw = await loadRawMenu(profileId, executor);
    const [next] = await tx
      .select({
        revision: sql<number>`coalesce(max(${cafeRestaurantMenuRevisionsTable.revision}), 0) + 1`,
      })
      .from(cafeRestaurantMenuRevisionsTable)
      .where(eq(cafeRestaurantMenuRevisionsTable.profileId, profileId));
    const snapshot = toSnapshot(raw);
    const [revision] = await tx
      .insert(cafeRestaurantMenuRevisionsTable)
      .values({
        profileId,
        revision: Number(next?.revision ?? 1),
        snapshot,
        publishedByUserId: user.id,
      })
      .returning();
    if (!revision) {
      throw new CafeInvalidInputError("The menu revision could not be published.");
    }
    await tx
      .update(cafeRestaurantMenuSettingsTable)
      .set({
        publishedRevisionId: revision.id,
        updatedAt: new Date(),
      })
      .where(eq(cafeRestaurantMenuSettingsTable.profileId, profileId));
    const paths = [
      ...new Set(
        raw.items
          .map((item) => item.imageObjectPath)
          .filter((path): path is string => Boolean(path)),
      ),
    ];
    if (paths.length) {
      await tx
        .insert(cafeRestaurantMenuRevisionAssetsTable)
        .values(paths.map((objectPath) => ({ revisionId: revision.id, objectPath })))
        .onConflictDoNothing();
    }
  });
  return getCafeRestaurantMenu(profileId, user);
}

async function getPublishedRecord(slug: string) {
  await assertCafeMenuSchemaReady();
  const [row] = await db
    .select({
      profile: cafeRestaurantProfilesTable,
      settings: cafeRestaurantMenuSettingsTable,
      revision: cafeRestaurantMenuRevisionsTable,
    })
    .from(cafeRestaurantProfilesTable)
    .innerJoin(
      organizationsTable,
      eq(organizationsTable.id, cafeRestaurantProfilesTable.organizationId),
    )
    .leftJoin(
      cafeRestaurantMenuSettingsTable,
      eq(cafeRestaurantMenuSettingsTable.profileId, cafeRestaurantProfilesTable.id),
    )
    .leftJoin(
      cafeRestaurantMenuRevisionsTable,
      eq(
        cafeRestaurantMenuRevisionsTable.id,
        cafeRestaurantMenuSettingsTable.publishedRevisionId,
      ),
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
  const snapshot = row?.profile.publishedSnapshot;
  const features =
    snapshot?.features && typeof snapshot.features === "object"
      ? (snapshot.features as Record<string, unknown>)
      : {};
  if (!row || !snapshot || features.menu !== true) {
    throw new CafeNotFoundError("Published Cafe menu not found.");
  }
  if (row.revision && row.revision.profileId !== row.profile.id) {
    throw new CafeNotFoundError("Published Cafe menu not found.");
  }
  return row;
}

function snapshotItemDto(
  slug: string,
  item: CafePublishedMenuSnapshot["categories"][number]["items"][number],
) {
  return {
    id: item.id,
    categoryId: item.categoryId,
    name: item.name,
    description: item.description,
    diet: item.dietConfirmed ? item.diet : null,
    dietConfirmed: item.dietConfirmed === true,
    courseRole: item.courseRole ?? null,
    allergens: item.allergens,
    portionLabel: item.portionLabel,
    servesPeopleMin: item.servesPeopleMin ?? null,
    servesPeopleMax: item.servesPeopleMax ?? null,
    servingNote: item.servingNote ?? null,
    badge: item.badge,
    customBadge: item.customBadge ?? null,
    available: item.available,
    sortOrder: item.sortOrder,
    imageUrl: item.imageObjectPath
      ? publicMenuImageUrl(slug, item.id, item.imageObjectPath)
      : null,
    variants: item.variants.map((variant) => ({
      ...variant,
      servesPeopleMin: variant.servesPeopleMin ?? null,
      servesPeopleMax: variant.servesPeopleMax ?? null,
      servingNote: variant.servingNote ?? null,
    })),
  };
}

export async function getPublicCafeMenu(slug: string) {
  const record = await getPublishedRecord(slug);
  const revision = record.revision;
  const snapshot = revision?.snapshot as CafePublishedMenuSnapshot | undefined;
  const now = Date.now();
  const availableItemIds = new Set(
    (snapshot?.categories ?? [])
      .flatMap((category) => category.items)
      .filter((item) => item.available)
      .map((item) => item.id),
  );
  const chefSpecials = (snapshot?.chefSpecials ?? [])
    .filter(
      (special) =>
        special.enabled &&
        new Date(special.startsAt).getTime() <= now &&
        new Date(special.endsAt).getTime() > now,
    )
    .map((special) => ({
      id: special.id,
      description: special.description,
      startsAt: new Date(special.startsAt),
      endsAt: new Date(special.endsAt),
      timeZone: special.timeZone,
      enabled: true,
      items: special.items
        .filter((item) => availableItemIds.has(item.itemId))
        .map((item) => ({ ...item })),
    }))
    .filter((special) => special.items.length > 0);
  return {
    displayName:
      typeof record.profile.publishedSnapshot?.displayName === "string"
        ? record.profile.publishedSnapshot.displayName
        : record.profile.displayName,
    brandColor: typeof record.profile.publishedSnapshot?.brandColor === "string" ? record.profile.publishedSnapshot.brandColor : null,
    guestTheme: readGuestTheme(record.profile.publishedSnapshot?.guestTheme),
    timeZone: snapshot?.timeZone ?? record.settings?.timeZone ?? DEFAULT_TIME_ZONE,
    categories: (snapshot?.categories ?? []).map((category) => ({
      id: category.id,
      name: category.name,
      sortOrder: category.sortOrder,
      items: category.items.map((item) => snapshotItemDto(slug, item)),
    })),
    chefSpecials,
    publication: revision
      ? { revision: revision.revision, publishedAt: revision.publishedAt }
      : null,
  };
}

export async function getCafeMenuItemImage(
  profileId: string,
  itemId: string,
  user: User,
) {
  await requireCafeAccess(profileId, user);
  const [item] = await db
    .select({ path: cafeRestaurantMenuItemsTable.imageObjectPath })
    .from(cafeRestaurantMenuItemsTable)
    .where(
      and(
        eq(cafeRestaurantMenuItemsTable.profileId, profileId),
        eq(cafeRestaurantMenuItemsTable.id, itemId),
      ),
    )
    .limit(1);
  if (!item?.path) throw new CafeNotFoundError("Menu item image not found.");
  const file = await objectStorage.getObjectEntityFile(item.path);
  return objectStorage.downloadObject(file);
}

export async function getPublicCafeMenuItemImage(
  slug: string,
  itemId: string,
): Promise<PublicImagePayload> {
  const record = await getPublishedRecord(slug);
  const snapshot = record.revision?.snapshot as CafePublishedMenuSnapshot | undefined;
  const item = snapshot?.categories
    .flatMap((category) => category.items)
    .find((candidate) => candidate.id === itemId);
  if (!item?.imageObjectPath) {
    throw new CafeNotFoundError("Published menu image not found.");
  }
  const objectPath = item.imageObjectPath;
  return readPublicMenuWebpBytes(objectPath, () =>
    objectStorage.getObjectEntityFile(objectPath),
  );
}

export async function requestCafeMenuImageUpload(
  profileId: string,
  itemId: string,
  input: { name: string; size: number; contentType: string },
  user: User,
) {
  await requireCafeAccess(profileId, user, true);
  if (
    input.contentType !== "image/webp" ||
    !Number.isInteger(input.size) ||
    input.size < 1 ||
    input.size > 20_000
  ) {
    throw new CafeInvalidInputError(
      "Menu photos must be optimized WebP files no larger than 20,000 bytes.",
    );
  }
  const [item] = await db
    .select({ id: cafeRestaurantMenuItemsTable.id })
    .from(cafeRestaurantMenuItemsTable)
    .where(
      and(
        eq(cafeRestaurantMenuItemsTable.id, itemId),
        eq(cafeRestaurantMenuItemsTable.profileId, profileId),
      ),
    )
    .limit(1);
  if (!item) throw new CafeNotFoundError("Menu item not found.");
  const uploadURL = await objectStorage.getObjectEntityUploadURL();
  const objectPath = objectStorage.normalizeObjectEntityPath(uploadURL);
  if (!objectPath.startsWith(IMAGE_PATH_PREFIX)) {
    throw new CafeInvalidInputError("A private menu image upload could not be created.");
  }
  await db.insert(objectUploadsTable).values({
    objectPath,
    ownerClerkUserId: user.clerkUserId,
    expiresAt: new Date(Date.now() + 15 * 60 * 1000),
  });
  return { uploadURL, objectPath };
}

async function discardInvalidMenuUpload(
  file: Awaited<ReturnType<ObjectStorageService["getObjectEntityFile"]>>,
  uploadId: string,
) {
  await file.delete({ ignoreNotFound: true });
  await db
    .delete(objectUploadsTable)
    .where(eq(objectUploadsTable.id, uploadId));
}

export async function finalizeCafeMenuImageUpload(
  profileId: string,
  itemId: string,
  objectPath: string,
  user: User,
) {
  await requireCafeAccess(profileId, user, true);
  if (!objectPath.startsWith(IMAGE_PATH_PREFIX)) {
    throw new CafeForbiddenError("This Cafe image upload is not available.");
  }
  const [item] = await db
    .select()
    .from(cafeRestaurantMenuItemsTable)
    .where(
      and(
        eq(cafeRestaurantMenuItemsTable.id, itemId),
        eq(cafeRestaurantMenuItemsTable.profileId, profileId),
      ),
    )
    .limit(1);
  if (!item) throw new CafeNotFoundError("Menu item not found.");
  const [pending] = await db
    .select()
    .from(objectUploadsTable)
    .where(
      and(
        eq(objectUploadsTable.objectPath, objectPath),
        sql`${objectUploadsTable.expiresAt} > now()`,
        isNull(objectUploadsTable.finalizedAt),
      ),
    )
    .limit(1);
  if (!pending || pending.ownerClerkUserId !== user.clerkUserId) {
    throw new CafeForbiddenError("This Cafe image upload is not available.");
  }
  const file = await objectStorage.getObjectEntityFile(objectPath);
  const [metadata] = await file.getMetadata();
  const size = Number(metadata.size ?? 0);
  const contentType =
    typeof metadata.contentType === "string"
      ? metadata.contentType.split(";", 1)[0].trim().toLowerCase()
      : "";
  if (
    !Number.isFinite(size) ||
    size < 1 ||
    size > 20_000 ||
    contentType !== "image/webp"
  ) {
    await discardInvalidMenuUpload(file, pending.id);
    throw new CafeInvalidInputError(
      "Menu photos must be readable WebP files no larger than 20,000 bytes.",
    );
  }

  let optimized;
  try {
    const [bytes] = await file.download();
    optimized = await optimizeCafeMenuImage(bytes);
  } catch (error) {
    await discardInvalidMenuUpload(file, pending.id);
    if (error instanceof CafeMenuImageValidationError) {
      throw new CafeInvalidInputError(error.message);
    }
    throw error;
  }

  await file.save(optimized.buffer, {
    resumable: false,
    metadata: {
      contentType: "image/webp",
      cacheControl: "private, no-store",
    },
  });
  const currentAcl = await getObjectAclPolicy(file);
  await setObjectAclPolicy(file, {
    ...(currentAcl ?? {}),
    owner: user.clerkUserId,
    visibility: "private",
  });

  await db.transaction(async (tx) => {
    await tx
      .update(cafeRestaurantMenuItemsTable)
      .set({ imageObjectPath: objectPath, updatedAt: new Date() })
      .where(
        and(
          eq(cafeRestaurantMenuItemsTable.id, itemId),
          eq(cafeRestaurantMenuItemsTable.profileId, profileId),
        ),
      );
    await tx
      .update(objectUploadsTable)
      .set({ finalizedAt: new Date() })
      .where(eq(objectUploadsTable.id, pending.id));
  });
  if (item.imageObjectPath && item.imageObjectPath !== objectPath) {
    await cleanupMenuImageIfUnreferenced(item.imageObjectPath);
  }
  return {
    imageUrl: internalMenuImageUrl(profileId, itemId),
    storedBytes: optimized.bytes,
    width: optimized.width,
    height: optimized.height,
  };
}
