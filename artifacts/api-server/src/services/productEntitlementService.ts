import { db, productEntitlementsTable, businessesTable } from "@workspace/db";
import { and, eq } from "drizzle-orm";

/** Entitlements exist only after transactional captured-payment fulfilment.
 * Reversals are reviewed manually: never silently delete a purchased business. */
export async function hasLifetimeReviewEntitlement(businessId: string) {
  const [row] = await db.select({ businessId: productEntitlementsTable.businessId })
    .from(productEntitlementsTable).where(and(
      eq(productEntitlementsTable.businessId, businessId),
      process.env.NODE_ENV === "production" ? eq(productEntitlementsTable.mode, "LIVE") : undefined,
    )).limit(1);
  return Boolean(row);
}

export async function hasLifetimeReviewSlug(slug: string) {
  const [row] = await db.select({ id: businessesTable.id }).from(businessesTable)
    .innerJoin(productEntitlementsTable, eq(businessesTable.id, productEntitlementsTable.businessId))
    .where(and(eq(businessesTable.slug, slug),
      process.env.NODE_ENV === "production" ? eq(productEntitlementsTable.mode, "LIVE") : undefined)).limit(1);
  return Boolean(row);
}
