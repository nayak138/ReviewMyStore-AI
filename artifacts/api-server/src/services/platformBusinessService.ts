import { randomUUID } from "node:crypto";
import { and, asc, count, desc, eq, ilike, inArray, isNull, or, sql } from "drizzle-orm";
import {
  db, businessesTable, campaignsTable, keywordsTable, organizationsTable,
  platformBusinessAuditTable, platformBusinessStaffTable, platformBusinessWorkspaceTable,
  publicReviewUsageAccountsTable, usersTable,
} from "@workspace/db";
import type {
  ManagedBusinessCreateInput, ManagedBusinessSaveInput,
} from "@workspace/api-zod";
import { businessNeedsKeywords } from "@workspace/product-catalog";
import { normalizeBusinessUrls } from "./businessUrlValidation";
import { withDerivedBusinessSubscriptionStatus } from "./businessService";
import { PlatformBusinessError, requirePlatformBusinessAccess } from "./platformBusinessAccess";
import { ensureCampaignQrLink, redirectPathForCode } from "./redirectService";

type Transaction = Parameters<Parameters<typeof db.transaction>[0]>[0];
type Reader = Pick<typeof db, "select">;
const PAGE_SIZE = 20;
const slugify = (value: string) => value.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 70) || "business";

async function workspaceId(reader: Reader): Promise<string | null> {
  const [workspace] = await reader.select().from(platformBusinessWorkspaceTable)
    .where(eq(platformBusinessWorkspaceTable.key, "direct")).limit(1);
  return workspace?.organizationId ?? null;
}

async function ensureWorkspace(tx: Transaction) {
  const existing = await workspaceId(tx);
  if (existing) return existing;
  const [organization] = await tx.insert(organizationsTable).values({
    name: "5-STAR.AI Direct Businesses",
    slug: `platform-direct-${randomUUID()}`,
    status: "ACTIVE",
    plan: "ENTERPRISE",
    subscriptionStatus: "ACTIVE",
    // Manual configuration only. Paid lifetime entitlements belong to the
    // separately approved checkout milestone, not this management feature.
    aiQuota: 50,
    businessesLimit: 10000,
  }).returning();
  await tx.insert(platformBusinessWorkspaceTable).values({ key: "direct", organizationId: organization.id });
  return organization.id;
}

async function detail(reader: Reader, id: string) {
  const organizationId = await workspaceId(reader);
  const [business] = organizationId ? await reader.select().from(businessesTable).where(and(
    eq(businessesTable.id, id), eq(businessesTable.organizationId, organizationId),
    isNull(businessesTable.deletedAt),
  )).limit(1) : [];
  if (!business) throw new PlatformBusinessError(404, "NOT_FOUND", "Managed business not found.");
  const [campaign] = await reader.select().from(campaignsTable).where(and(
    eq(campaignsTable.businessId, id), isNull(campaignsTable.deletedAt),
  )).orderBy(asc(campaignsTable.createdAt), asc(campaignsTable.id)).limit(1);
  if (!campaign) throw new PlatformBusinessError(409, "CAMPAIGN_MISSING", "The initial campaign is missing. Contact the platform administrator.");
  const keywords = await reader.select().from(keywordsTable).where(eq(keywordsTable.campaignId, campaign.id))
    .orderBy(asc(keywordsTable.sortOrder), asc(keywordsTable.createdAt));
  return {
    business: withDerivedBusinessSubscriptionStatus(business),
    campaign,
    keywords,
    needsKeywords: businessNeedsKeywords(business.businessCategory, keywords),
    reviewPath: `/review/${business.slug}/${campaign.slug}`,
  };
}

type ManagedBusinessDetailRecord = Awaited<ReturnType<typeof detail>>;

async function withShortReviewPath(value: ManagedBusinessDetailRecord): Promise<ManagedBusinessDetailRecord> {
  const link = await ensureCampaignQrLink(value.campaign.id);
  return { ...value, reviewPath: redirectPathForCode(link.code) };
}

function normalizeInput(input: ManagedBusinessSaveInput, allowMissingPhone = false) {
  const business = normalizeBusinessUrls({
    ...input.business,
    name: input.business.name.trim(),
    category: input.business.category.trim(),
    googlePlaceId: input.business.googlePlaceId?.trim() || null,
    address: input.business.address?.trim() || null,
  });
  const campaign = {
    ...input.campaign,
    name: input.campaign.name.trim(),
    description: input.campaign.description?.trim() || null,
    keywords: input.campaign.keywords.map(keyword => ({ ...keyword, label: keyword.label.trim() })),
  };
  if (!business.name || !business.category || (!allowMissingPhone && !business.phone) ||
      !campaign.name || campaign.keywords.some(k => !k.label)) {
    throw new PlatformBusinessError(400, "INVALID_DETAILS", "Business name, category, phone, campaign name and keyword labels must not be blank.");
  }
  if (new Set(campaign.keywords.map(k => `${k.category}:${k.label.toLowerCase()}`)).size !== campaign.keywords.length) {
    throw new PlatformBusinessError(400, "DUPLICATE_KEYWORDS", "Remove duplicate keywords within each category.");
  }
  return { business, campaign };
}

async function checkPlace(tx: Transaction, organizationId: string, placeId: string | null, exceptId?: string) {
  if (!placeId) return;
  const matches = await tx.select({ id: businessesTable.id }).from(businessesTable).where(and(
    eq(businessesTable.organizationId, organizationId), eq(businessesTable.googlePlaceId, placeId),
    isNull(businessesTable.deletedAt),
  ));
  if (matches.some(row => row.id !== exceptId)) {
    throw new PlatformBusinessError(409, "DUPLICATE_GOOGLE_PLACE", "This Google business is already managed by your platform team.");
  }
}

async function saveKeywords(tx: Transaction, campaignId: string, input: ManagedBusinessSaveInput["campaign"]["keywords"]) {
  const existing = await tx.select().from(keywordsTable).where(eq(keywordsTable.campaignId, campaignId));
  const keep: string[] = [];
  for (const [sortOrder, keyword] of input.entries()) {
    const match = existing.find(k => k.category === keyword.category && k.label === keyword.label && !keep.includes(k.id));
    if (match) {
      await tx.update(keywordsTable).set({ enabled: true, sortOrder, updatedAt: new Date() }).where(eq(keywordsTable.id, match.id));
      keep.push(match.id);
    } else {
      const [inserted] = await tx.insert(keywordsTable).values({ ...keyword, campaignId, sortOrder }).returning({ id: keywordsTable.id });
      keep.push(inserted.id);
    }
  }
  const remove = existing.filter(k => !keep.includes(k.id)).map(k => k.id);
  if (remove.length) await tx.delete(keywordsTable).where(inArray(keywordsTable.id, remove));
}

export async function listManagedBusinesses(actorId: string, search = "", page = 1) {
  await requirePlatformBusinessAccess(actorId);
  const organizationId = await workspaceId(db);
  if (!organizationId) return { businesses: [], total: 0, pageSize: PAGE_SIZE };
  // Treat SQL wildcard characters as text in a name/address search.
  const query = `%${search.trim().replace(/[\\%_]/g, "\\$&")}%`;
  const where = and(eq(businessesTable.organizationId, organizationId), isNull(businessesTable.deletedAt),
    search.trim() ? or(ilike(businessesTable.name, query), ilike(businessesTable.address, query),
      ilike(businessesTable.category, query), ilike(businessesTable.phone, query)) : undefined);
  const [total] = await db.select({ value: count() }).from(businessesTable).where(where);
  const rows = await db.select({ id: businessesTable.id }).from(businessesTable).where(where)
    .orderBy(desc(businessesTable.createdAt), asc(businessesTable.id)).limit(PAGE_SIZE).offset((page - 1) * PAGE_SIZE);
  return {
    businesses: await Promise.all(rows.map(async row => withShortReviewPath(await detail(db, row.id)))),
    total: total.value,
    pageSize: PAGE_SIZE,
  };
}

export async function getManagedBusiness(actorId: string, id: string) {
  await requirePlatformBusinessAccess(actorId);
  return withShortReviewPath(await detail(db, id));
}

export async function createManagedBusiness(actorId: string, input: ManagedBusinessCreateInput) {
  await requirePlatformBusinessAccess(actorId);
  const created = await db.transaction(tx => createPlatformBusinessInTransaction(tx, input, actorId));
  return withShortReviewPath(created);
}

/** Internal only: checkout calls this after verifying captured payment. */
export async function createPlatformBusinessInTransaction(
  tx: Transaction, input: ManagedBusinessCreateInput, actorId: string | null,
  allowSeparateBusiness = false,
  allowMissingBusinessPhone = false,
) {
  const normalized = normalizeInput(input, allowMissingBusinessPhone);
    // Transaction-scoped, released on commit/rollback; serializes admin writes
    // to keep workspace creation, place uniqueness and retry checks atomic.
    await tx.execute(sql`SELECT pg_advisory_xact_lock(5301801)`);
    const organizationId = await ensureWorkspace(tx);
    const [prior] = await tx.select({ organizationId: businessesTable.organizationId, deletedAt: businessesTable.deletedAt })
      .from(businessesTable).where(eq(businessesTable.id, input.requestId)).limit(1);
    if (prior) {
      if (prior.organizationId !== organizationId || prior.deletedAt) {
        throw new PlatformBusinessError(409, "REQUEST_CONFLICT", "This request identifier cannot be reused.");
      }
      return detail(tx, input.requestId);
    }
    if (!allowSeparateBusiness) await checkPlace(tx, organizationId, normalized.business.googlePlaceId);
    const usageAccountId = randomUUID();
    await tx.insert(publicReviewUsageAccountsTable).values({
      id: usageAccountId,
      organizationId,
    });
    const [business] = await tx.insert(businessesTable).values({
      ...normalized.business,
      id: input.requestId,
      organizationId,
      publicReviewUsageAccountId: usageAccountId,
      slug: `${slugify(normalized.business.name)}-${input.requestId}`,
      subscriptionCurrency: "INR",
      renewalDate: null,
    }).returning();
    const { keywords, ...campaignFields } = normalized.campaign;
    const [campaign] = await tx.insert(campaignsTable).values({
      ...campaignFields, businessId: business.id, slug: slugify(campaignFields.name),
    }).returning();
    await saveKeywords(tx, campaign.id, keywords);
    await tx.insert(platformBusinessAuditTable).values({ actorUserId: actorId, action: "BUSINESS_CREATED", targetId: business.id });
    return detail(tx, business.id);
}

export async function updateManagedBusiness(actorId: string, id: string, input: ManagedBusinessSaveInput) {
  await requirePlatformBusinessAccess(actorId);
  const normalized = normalizeInput(input);
  const updated = await db.transaction(async tx => {
    await tx.execute(sql`SELECT pg_advisory_xact_lock(5301801)`);
    const current = await detail(tx, id);
    await checkPlace(tx, current.business.organizationId, normalized.business.googlePlaceId, id);
    await tx.update(businessesTable).set({ ...normalized.business, updatedAt: new Date() })
      .where(and(eq(businessesTable.id, id), eq(businessesTable.organizationId, current.business.organizationId)));
    const { keywords, ...campaignFields } = normalized.campaign;
    await tx.update(campaignsTable).set({ ...campaignFields, updatedAt: new Date() }).where(eq(campaignsTable.id, current.campaign.id));
    await saveKeywords(tx, current.campaign.id, keywords);
    await tx.insert(platformBusinessAuditTable).values({ actorUserId: actorId, action: "BUSINESS_UPDATED", targetId: id });
    return detail(tx, id);
  });
  return withShortReviewPath(updated);
}

export async function listPlatformBusinessStaff(actorId: string) {
  await requirePlatformBusinessAccess(actorId, true);
  const staff = await db.select({
    userId: usersTable.id, name: usersTable.name, email: usersTable.email,
    status: usersTable.status, grantedAt: platformBusinessStaffTable.grantedAt,
  }).from(platformBusinessStaffTable).innerJoin(usersTable, eq(usersTable.id, platformBusinessStaffTable.userId))
    .orderBy(desc(platformBusinessStaffTable.grantedAt));
  return { staff };
}

export async function grantPlatformBusinessStaff(actorId: string, email: string) {
  await requirePlatformBusinessAccess(actorId, true);
  const [user] = await db.select().from(usersTable).where(and(
    sql`lower(${usersTable.email}) = ${email.trim().toLowerCase()}`, eq(usersTable.status, "ACTIVE"),
  )).limit(1);
  if (!user) throw new PlatformBusinessError(404, "ACCOUNT_NOT_FOUND", "No active app account has this email. The team member must already have an account.");
  if (user.role === "SUPER_ADMIN") throw new PlatformBusinessError(409, "ALREADY_ADMIN", "Super Admin already has access.");
  await db.transaction(async tx => {
    const added = await tx.insert(platformBusinessStaffTable).values({ userId: user.id, grantedBy: actorId })
      .onConflictDoNothing().returning();
    if (added.length) await tx.insert(platformBusinessAuditTable).values({
      actorUserId: actorId, action: "STAFF_GRANTED", targetId: user.id,
    });
  });
  return listPlatformBusinessStaff(actorId);
}

export async function revokePlatformBusinessStaff(actorId: string, userId: string) {
  await requirePlatformBusinessAccess(actorId, true);
  await db.transaction(async tx => {
    const removed = await tx.delete(platformBusinessStaffTable).where(eq(platformBusinessStaffTable.userId, userId)).returning();
    if (removed.length) await tx.insert(platformBusinessAuditTable).values({
      actorUserId: actorId, action: "STAFF_REVOKED", targetId: userId,
    });
  });
  return listPlatformBusinessStaff(actorId);
}
