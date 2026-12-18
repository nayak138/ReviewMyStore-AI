import { db, productEntitlementsTable, businessesTable } from "@workspace/db";
import { and, eq } from "drizzle-orm";

/** Entitlements exist only after transactional captured-payment fulfilment.
 * Reversals are reviewed manually: never silently delete a purchased business. */
export async function hasLifetimeReviewEntitlement(businessId: string) {
  const [business] = await db.select({
    usageAccountId: businessesTable.publicReviewUsageAccountId,
  }).from(businessesTable).where(eq(businessesTable.id, businessId)).limit(1);
  return business?.usageAccountId ? hasAccountLifetimeReviews(business.usageAccountId) : false;
}

export async function hasAccountLifetimeReviews(usageAccountId: string) {
  const [row] = await db.select({ usageAccountId: productEntitlementsTable.usageAccountId })
    .from(productEntitlementsTable).where(and(
      eq(productEntitlementsTable.usageAccountId, usageAccountId),
      process.env.NODE_ENV === "production" ? eq(productEntitlementsTable.mode, "LIVE") : undefined,
    )).limit(1);
  return Boolean(row);
}

export async function hasLifetimeReviewSlug(slug: string) {
  const [row] = await db.select({ id: businessesTable.id }).from(businessesTable)
    .innerJoin(productEntitlementsTable, eq(businessesTable.publicReviewUsageAccountId, productEntitlementsTable.usageAccountId))
    .where(and(eq(businessesTable.slug, slug),
      process.env.NODE_ENV === "production" ? eq(productEntitlementsTable.mode, "LIVE") : undefined)).limit(1);
  return Boolean(row);
}
