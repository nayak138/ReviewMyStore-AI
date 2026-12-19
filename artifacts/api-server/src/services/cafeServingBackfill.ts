import { and, eq, isNull, sql } from "drizzle-orm";
import {
  cafeRestaurantMenuCategoriesTable,
  cafeRestaurantMenuItemsTable,
  cafeRestaurantMenuVariantsTable,
  cafeRestaurantSurpriseMeItemMetadataTable,
  db,
} from "@workspace/db";
import { itemSourceFingerprint } from "./cafeSurpriseMeLogic";

/**
 * Move only current, staff-verified legacy serving facts onto their Cafe menu
 * rows. The old metadata stays in place for the verified-ingredient flow.
 * A dry run counts eligible writes without modifying rows.
 */
export async function backfillCafeServingFacts(dryRun = false) {
  return db.transaction(async (tx) => {
    if (!dryRun)
      await tx.execute(
        sql`LOCK TABLE cafe_restaurant_menu_items, cafe_restaurant_menu_variants, cafe_restaurant_menu_categories, cafe_restaurant_surprise_me_item_metadata IN SHARE ROW EXCLUSIVE MODE`,
      );
    const categories = await tx
      .select()
      .from(cafeRestaurantMenuCategoriesTable);
    const items = await tx.select().from(cafeRestaurantMenuItemsTable);
    const variants = await tx.select().from(cafeRestaurantMenuVariantsTable);
    const legacyFacts = await tx
      .select()
      .from(cafeRestaurantSurpriseMeItemMetadataTable);
    const itemById = new Map(items.map((item) => [item.id, item]));
    const categoryById = new Map(
      categories.map((category) => [category.id, category]),
    );
    const variantById = new Map(
      variants.map((variant) => [variant.id, variant]),
    );
    let migrated = 0;
    let stale = 0;
    let alreadyPresent = 0;

    for (const fact of legacyFacts) {
      if (
        fact.verifiedAt === null ||
        fact.servesPeople === null ||
        fact.servesPeople < 1 ||
        fact.servesPeople > 50
      ) {
        continue;
      }
      const item = itemById.get(fact.itemId);
      const category = item ? categoryById.get(item.categoryId) : undefined;
      const variant = fact.variantId
        ? (variantById.get(fact.variantId) ?? null)
        : null;
      if (
        !item ||
        !category ||
        item.profileId !== fact.profileId ||
        category.profileId !== fact.profileId ||
        (fact.variantId && (!variant || variant.itemId !== item.id))
      ) {
        stale += 1;
        continue;
      }
      const itemVariants = variants
        .filter((candidate) => candidate.itemId === item.id)
        .map((candidate) => ({
          id: candidate.id,
          label: candidate.label,
          pricePaise: candidate.pricePaise,
          sortOrder: candidate.sortOrder,
          servesPeopleMin: candidate.servesPeopleMin,
          servesPeopleMax: candidate.servesPeopleMax,
          servingNote: candidate.servingNote,
        }));
      const fingerprintItem = {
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
        variants: itemVariants,
      };
      const fingerprintCategory = {
        id: category.id,
        name: category.name,
        sortOrder: category.sortOrder,
        items: [],
      };
      if (
        fact.sourceFingerprint !==
        itemSourceFingerprint(fingerprintItem, fingerprintCategory, variant)
      ) {
        stale += 1;
        continue;
      }

      const target = variant ?? item;
      if (
        target.servingVerifiedAt ||
        target.servingSourceFingerprint ||
        target.servingVerifiedByUserId ||
        target.servesPeopleMin != null ||
        target.servesPeopleMax != null ||
        target.servingNote != null
      ) {
        alreadyPresent++;
        continue;
      }
      if (dryRun) {
        migrated++;
        continue;
      }
      if (fact.variantId) {
        const [updated] = await tx
          .update(cafeRestaurantMenuVariantsTable)
          .set({
            updatedAt: sql`updated_at`,
            servesPeopleMin: fact.servesPeople,
            servesPeopleMax: fact.servesPeople,
            servingNote: fact.servingNote,
            servingSourceFingerprint: fact.sourceFingerprint,
            servingVerifiedByUserId: fact.verifiedByUserId,
            servingVerifiedAt: fact.verifiedAt,
          })
          .where(
            and(
              eq(cafeRestaurantMenuVariantsTable.id, fact.variantId),
              eq(cafeRestaurantMenuVariantsTable.itemId, item.id),
              isNull(cafeRestaurantMenuVariantsTable.servingVerifiedAt),
            ),
          )
          .returning({ id: cafeRestaurantMenuVariantsTable.id });
        if (updated) migrated += 1;
        else alreadyPresent += 1;
      } else {
        const [updated] = await tx
          .update(cafeRestaurantMenuItemsTable)
          .set({
            updatedAt: sql`updated_at`,
            servesPeopleMin: fact.servesPeople,
            servesPeopleMax: fact.servesPeople,
            servingNote: fact.servingNote,
            servingSourceFingerprint: fact.sourceFingerprint,
            servingVerifiedByUserId: fact.verifiedByUserId,
            servingVerifiedAt: fact.verifiedAt,
          })
          .where(
            and(
              eq(cafeRestaurantMenuItemsTable.id, item.id),
              isNull(cafeRestaurantMenuItemsTable.servingVerifiedAt),
            ),
          )
          .returning({ id: cafeRestaurantMenuItemsTable.id });
        if (updated) migrated += 1;
        else alreadyPresent += 1;
      }
    }
    return { migrated, stale, alreadyPresent };
  });
}
