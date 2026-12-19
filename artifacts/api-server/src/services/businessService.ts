import { randomUUID } from "node:crypto";
import { and, desc, eq, isNull, ne } from "drizzle-orm";
import {
  db,
  businessesTable,
  publicReviewUsageAccountsTable,
  type Business,
} from "@workspace/db";
import { normalizeBusinessUrls } from "./businessUrlValidation";
import {
  deriveBusinessSubscriptionStatus,
  isBusinessSubscriptionReminderDays,
  isValidCalendarDate,
  type DerivedBusinessSubscriptionStatus,
} from "./businessSubscription";

export class BusinessNotFoundError extends Error {
  constructor(id: string) {
    super(`Business ${id} not found`);
    this.name = "BusinessNotFoundError";
  }
}

export class DuplicateBusinessPlaceError extends Error {
  constructor(placeId: string) {
    super(`This Google Places business is already connected to another business in this workspace.`);
    this.name = "DuplicateBusinessPlaceError";
  }
}

function slugify(input: string): string {
  return (
    input
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "") || "business"
  );
}

/**
 * Slugs are globally unique (not just per-organization) since they will back
 * a future public review-page URL (e.g. the configured site URL/b/<slug>).
 */
export async function generateUniqueBusinessSlug(base: string): Promise<string> {
  const baseSlug = slugify(base);
  let candidate = baseSlug;
  let suffix = 1;

  while (true) {
    const [existing] = await db
      .select({ id: businessesTable.id })
      .from(businessesTable)
      .where(eq(businessesTable.slug, candidate))
      .limit(1);
    if (!existing) return candidate;
    suffix += 1;
    candidate = `${baseSlug}-${suffix}`;
  }
}

/** Always scopes by organizationId and excludes soft-deleted rows — the only
 * path any route/service should use to read or mutate a Business, so a
 * caller from one Organization can never see or touch another's rows. */
async function findOrgBusiness(
  organizationId: string,
  id: string,
): Promise<Business> {
  const [business] = await db
    .select()
    .from(businessesTable)
    .where(
      and(
        eq(businessesTable.id, id),
        eq(businessesTable.organizationId, organizationId),
        isNull(businessesTable.deletedAt),
      ),
    )
    .limit(1);
  if (!business) throw new BusinessNotFoundError(id);
  return business;
}

async function ensureUniqueGooglePlace(
  organizationId: string,
  googlePlaceId: string | null | undefined,
  excludeBusinessId?: string,
): Promise<void> {
  if (!googlePlaceId) return;

  const conditions = [
    eq(businessesTable.organizationId, organizationId),
    eq(businessesTable.googlePlaceId, googlePlaceId),
    isNull(businessesTable.deletedAt),
  ];
  if (excludeBusinessId) {
    conditions.push(ne(businessesTable.id, excludeBusinessId));
  }

  const [existing] = await db
    .select({ id: businessesTable.id })
    .from(businessesTable)
    .where(and(...conditions))
    .limit(1);

  if (existing) throw new DuplicateBusinessPlaceError(googlePlaceId);
}

export async function listBusinesses(
  organizationId: string,
  includeArchived: boolean,
): Promise<Business[]> {
  const conditions = [
    eq(businessesTable.organizationId, organizationId),
    isNull(businessesTable.deletedAt),
  ];
  if (!includeArchived) conditions.push(isNull(businessesTable.archivedAt));

  const businesses = await db
    .select()
    .from(businessesTable)
    .where(and(...conditions))
    .orderBy(desc(businessesTable.createdAt));
  return businesses.map(withDerivedBusinessSubscriptionStatus);
}

export async function getBusiness(
  organizationId: string,
  id: string,
): Promise<Business> {
  return withDerivedBusinessSubscriptionStatus(
    await findOrgBusiness(organizationId, id),
  );
}

export interface CreateBusinessInput {
  name: string;
  category: string;
  googlePlaceId?: string | null;
  slug: string;
  address?: string | null;
  phone?: string | null;
  website?: string | null;
  instagramUrl?: string | null;
  facebookUrl?: string | null;
  whatsappNumber?: string | null;
  latitude?: number | null;
  longitude?: number | null;
  googleRating?: number | null;
  googleReviewCount?: number | null;
  placeImageUrl?: string | null;
  defaultLanguage?: string;
}

export async function createBusiness(
  organizationId: string,
  input: CreateBusinessInput,
): Promise<Business> {
  const normalizedInput = normalizeBusinessUrls(input);
  await ensureUniqueGooglePlace(organizationId, normalizedInput.googlePlaceId);
  const business = await db.transaction(async (tx) => {
    const usageAccountId = randomUUID();
    await tx.insert(publicReviewUsageAccountsTable).values({
      id: usageAccountId,
      organizationId,
    });
    const [created] = await tx
      .insert(businessesTable)
      .values({
        organizationId,
        publicReviewUsageAccountId: usageAccountId,
        ...normalizedInput,
      })
      .returning();
    return created;
  });
  return withDerivedBusinessSubscriptionStatus(business);
}

export type UpdateBusinessInput = Partial<CreateBusinessInput> &
  Partial<
    Pick<
      Business,
      | "subscriptionPeriod"
      | "subscriptionPlan"
      | "subscriptionPriceCents"
      | "subscriptionCurrency"
      | "renewalDate"
      | "renewalReminderDays"
      | "agencyNotes"
    >
  >;

export async function updateBusiness(
  organizationId: string,
  id: string,
  input: UpdateBusinessInput,
): Promise<Business> {
  const normalizedInput = normalizeBusinessUrls(input);
  if (
    normalizedInput.renewalDate !== undefined &&
    !isValidCalendarDate(normalizedInput.renewalDate)
  ) {
    throw new InvalidBusinessRenewalDateError();
  }
  if (
    normalizedInput.renewalReminderDays !== undefined &&
    !isBusinessSubscriptionReminderDays(normalizedInput.renewalReminderDays)
  ) {
    throw new InvalidBusinessRenewalReminderDaysError();
  }
  await findOrgBusiness(organizationId, id);
  await ensureUniqueGooglePlace(
    organizationId,
    normalizedInput.googlePlaceId,
    id,
  );
  const [updated] = await db
    .update(businessesTable)
    .set({ ...normalizedInput, updatedAt: new Date() })
    .where(eq(businessesTable.id, id))
    .returning();
  return withDerivedBusinessSubscriptionStatus(updated);
}

export async function softDeleteBusiness(
  organizationId: string,
  id: string,
): Promise<void> {
  await findOrgBusiness(organizationId, id);
  await db
    .update(businessesTable)
    .set({ deletedAt: new Date(), updatedAt: new Date() })
    .where(eq(businessesTable.id, id));
}

export async function archiveBusiness(
  organizationId: string,
  id: string,
): Promise<Business> {
  await findOrgBusiness(organizationId, id);
  const [updated] = await db
    .update(businessesTable)
    .set({ archivedAt: new Date(), updatedAt: new Date() })
    .where(eq(businessesTable.id, id))
    .returning();
  return withDerivedBusinessSubscriptionStatus(updated);
}

export async function restoreBusiness(
  organizationId: string,
  id: string,
): Promise<Business> {
  await findOrgBusiness(organizationId, id);
  const [updated] = await db
    .update(businessesTable)
    .set({ archivedAt: null, updatedAt: new Date() })
    .where(eq(businessesTable.id, id))
    .returning();
  return withDerivedBusinessSubscriptionStatus(updated);
}

export async function setBusinessStatus(
  organizationId: string,
  id: string,
  status: Business["status"],
): Promise<Business> {
  await findOrgBusiness(organizationId, id);
  const [updated] = await db
    .update(businessesTable)
    .set({ status, updatedAt: new Date() })
    .where(eq(businessesTable.id, id))
    .returning();
  return withDerivedBusinessSubscriptionStatus(updated);
}

export class InvalidBusinessRenewalDateError extends Error {
  constructor() {
    super("Renewal date must be a valid calendar date in YYYY-MM-DD format.");
    this.name = "InvalidBusinessRenewalDateError";
  }
}

export class InvalidBusinessRenewalReminderDaysError extends Error {
  constructor() {
    super("Renewal reminders must be set to 7, 14, 30, or 60 days before renewal.");
    this.name = "InvalidBusinessRenewalReminderDaysError";
  }
}

export function withDerivedBusinessSubscriptionStatus<T extends Business>(
  business: T,
): Omit<T, "subscriptionStatus"> & {
  subscriptionStatus: DerivedBusinessSubscriptionStatus;
} {
  return {
    ...business,
    subscriptionStatus: deriveBusinessSubscriptionStatus(business.renewalDate),
  };
}
