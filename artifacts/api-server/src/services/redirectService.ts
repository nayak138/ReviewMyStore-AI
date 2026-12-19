import { randomBytes } from "node:crypto";
import { and, eq, isNull } from "drizzle-orm";
import {
  db,
  businessesTable,
  campaignsTable,
  cafeRestaurantProfilesTable,
  cafeRestaurantQrEventsTable,
  organizationsTable,
  redirectLinksTable,
  type RedirectLink,
} from "@workspace/db";
import {
  issueGoogleRedirectTrackingToken,
  logScanEvent,
  type RequestMeta,
} from "./scanEventService";
import { logger } from "../lib/logger";

type Transaction = Parameters<Parameters<typeof db.transaction>[0]>[0];

export class RedirectNotFoundError extends Error {
  constructor(code: string) {
    super(`No active redirect for code ${code}`);
    this.name = "RedirectNotFoundError";
  }
}

const CODE_ALPHABET =
  "0123456789abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ";
const CODE_LENGTH = 10;

/** Unbiased base-62 short code. 62^10 ≈ 8.4e17 — collision odds are
 * negligible, but the unique index on redirect_links.code is the backstop. */
function generateCode(): string {
  let out = "";
  while (out.length < CODE_LENGTH) {
    for (const byte of randomBytes(16)) {
      // Reject bytes outside the largest multiple of 62 to avoid modulo bias.
      if (byte >= 248) continue;
      out += CODE_ALPHABET[byte % 62];
      if (out.length === CODE_LENGTH) break;
    }
  }
  return out;
}

/** Creates the campaign short link inside the product-order provisioning
 * transaction. This is only called for campaigns created by new paid orders. */
export async function ensureCampaignQrLinkInTransaction(
  tx: Transaction,
  campaignId: string,
): Promise<RedirectLink> {
  for (let attempt = 0; attempt < 3; attempt++) {
    const [existing] = await tx
      .select()
      .from(redirectLinksTable)
      .where(
        and(
          eq(redirectLinksTable.campaignId, campaignId),
          eq(redirectLinksTable.sourceType, "QR"),
          eq(redirectLinksTable.targetType, "CAMPAIGN"),
        ),
      )
      .limit(1);
    if (existing) return existing;

    const [created] = await tx
      .insert(redirectLinksTable)
      .values({ code: generateCode(), sourceType: "QR", targetType: "CAMPAIGN", campaignId })
      .onConflictDoNothing()
      .returning();
    if (created) return created;
  }
  throw new Error(`Failed to create QR link for campaign ${campaignId}`);
}

export function redirectPathForCode(code: string): string {
  return `/r/${code}`;
}

/** Returns the campaign's QR redirect link, creating it on first request.
 * One QR link per campaign; the printed QR never needs regenerating because
 * resolution happens at scan time. */
export async function ensureCampaignQrLink(
  campaignId: string,
): Promise<RedirectLink> {
  // The partial unique index (one QR link per campaign) makes this safe under
  // concurrency: losers of the insert race fall through to the re-select.
  // A code collision (astronomically rare) also lands in the retry loop.
  for (let attempt = 0; attempt < 3; attempt++) {
    const [existing] = await db
      .select()
      .from(redirectLinksTable)
      .where(
        and(
          eq(redirectLinksTable.campaignId, campaignId),
          eq(redirectLinksTable.sourceType, "QR"),
          eq(redirectLinksTable.targetType, "CAMPAIGN"),
        ),
      )
      .limit(1);
    if (existing) return existing;

    const [created] = await db
      .insert(redirectLinksTable)
      .values({ code: generateCode(), sourceType: "QR", targetType: "CAMPAIGN", campaignId })
      .onConflictDoNothing()
      .returning();
    if (created) return created;
  }
  throw new Error(`Failed to create QR link for campaign ${campaignId}`);
}

export async function ensureCafeQrLinkInTransaction(
  tx: Transaction,
  profileId: string,
): Promise<RedirectLink> {
  for (let attempt = 0; attempt < 3; attempt++) {
    const [existing] = await tx
      .select()
      .from(redirectLinksTable)
      .where(
        and(
          eq(redirectLinksTable.cafeProfileId, profileId),
          eq(redirectLinksTable.sourceType, "QR"),
          eq(redirectLinksTable.targetType, "CAFE"),
          isNull(redirectLinksTable.retiredAt),
        ),
      )
      .limit(1);
    if (existing) return existing;

    const [created] = await tx
      .insert(redirectLinksTable)
      .values({
        code: generateCode(),
        sourceType: "QR",
        targetType: "CAFE",
        cafeProfileId: profileId,
        campaignId: null,
      })
      .onConflictDoNothing()
      .returning();
    if (created) return created;
  }
  throw new Error(`Failed to create QR link for Cafe profile ${profileId}`);
}

export async function ensureCafeQrLink(profileId: string): Promise<RedirectLink> {
  for (let attempt = 0; attempt < 3; attempt++) {
    const [existing] = await db
      .select()
      .from(redirectLinksTable)
      .where(
        and(
          eq(redirectLinksTable.cafeProfileId, profileId),
          eq(redirectLinksTable.sourceType, "QR"),
          eq(redirectLinksTable.targetType, "CAFE"),
          isNull(redirectLinksTable.retiredAt),
        ),
      )
      .limit(1);
    if (existing) return existing;

    const [created] = await db
      .insert(redirectLinksTable)
      .values({
        code: generateCode(),
        sourceType: "QR",
        targetType: "CAFE",
        cafeProfileId: profileId,
        campaignId: null,
      })
      .onConflictDoNothing()
      .returning();
    if (created) return created;
  }
  throw new Error(`Failed to create QR link for Cafe profile ${profileId}`);
}

export async function retireCafeQrInTransaction(
  tx: Transaction,
  profileId: string,
): Promise<void> {
  await tx
    .update(redirectLinksTable)
    .set({
      active: false,
      cafeProfileId: null,
      campaignId: null,
      retiredAt: new Date(),
      updatedAt: new Date(),
    })
    .where(
      and(
        eq(redirectLinksTable.cafeProfileId, profileId),
        eq(redirectLinksTable.targetType, "CAFE"),
        isNull(redirectLinksTable.retiredAt),
      ),
    );
}

export function isLiveRedirect(input: {
  linkActive: boolean;
  campaignStatus: string;
  businessStatus: string;
  organizationStatus: string;
  campaignDeletedAt?: Date | null;
  campaignArchivedAt?: Date | null;
  businessDeletedAt?: Date | null;
  businessArchivedAt?: Date | null;
}): boolean {
  return (
    input.linkActive &&
    input.campaignStatus === "ACTIVE" &&
    input.businessStatus === "ACTIVE" &&
    input.organizationStatus === "ACTIVE" &&
    !input.campaignDeletedAt &&
    !input.campaignArchivedAt &&
    !input.businessDeletedAt &&
    !input.businessArchivedAt
  );
}

/** Shared read-only lookup. Neither scans nor tracking sessions are written. */
async function findRedirect(code: string) {
  const [row] = await db
    .select({
      link: redirectLinksTable,
      campaign: campaignsTable,
      business: businessesTable,
      organization: organizationsTable,
    })
    .from(redirectLinksTable)
    .innerJoin(
      campaignsTable,
      eq(redirectLinksTable.campaignId, campaignsTable.id),
    )
    .innerJoin(
      businessesTable,
      eq(campaignsTable.businessId, businessesTable.id),
    )
    .innerJoin(
      organizationsTable,
      eq(businessesTable.organizationId, organizationsTable.id),
    )
    .where(
      and(
        eq(redirectLinksTable.code, code),
        eq(redirectLinksTable.targetType, "CAMPAIGN"),
      ),
    )
    .limit(1);

  if (!row) throw new RedirectNotFoundError(code);
  return row;
}

async function findCafeRedirect(code: string) {
  const [row] = await db
    .select({
      link: redirectLinksTable,
      profile: cafeRestaurantProfilesTable,
      organization: organizationsTable,
    })
    .from(redirectLinksTable)
    .innerJoin(
      cafeRestaurantProfilesTable,
      eq(redirectLinksTable.cafeProfileId, cafeRestaurantProfilesTable.id),
    )
    .innerJoin(
      organizationsTable,
      eq(cafeRestaurantProfilesTable.organizationId, organizationsTable.id),
    )
    .where(
      and(
        eq(redirectLinksTable.code, code),
        eq(redirectLinksTable.targetType, "CAFE"),
        isNull(redirectLinksTable.retiredAt),
      ),
    )
    .limit(1);
  return row ?? null;
}

function redirectIsLive({ link, campaign, business, organization }: Awaited<ReturnType<typeof findRedirect>>) {
  return isLiveRedirect({
    linkActive: link.active,
    campaignStatus: campaign.status,
    businessStatus: business.status,
    organizationStatus: organization.status,
    campaignDeletedAt: campaign.deletedAt,
    campaignArchivedAt: campaign.archivedAt,
    businessDeletedAt: business.deletedAt,
    businessArchivedAt: business.archivedAt,
  });
}

/** Safe for crawler GET/HEAD requests; intentionally performs no writes. */
export async function lookupRedirect(code: string): Promise<{ targetPath: string }> {
  const cafeRow = await findCafeRedirect(code);
  if (cafeRow) {
    if (
      !cafeRow.link.active ||
      cafeRow.profile.status !== "PUBLISHED" ||
      cafeRow.profile.disabledAt ||
      !cafeRow.profile.publishedSnapshot ||
      cafeRow.organization.status !== "ACTIVE"
    ) {
      throw new RedirectNotFoundError(code);
    }
    return { targetPath: `/cafe/${encodeURIComponent(cafeRow.profile.slug)}` };
  }
  const row = await findRedirect(code);
  if (!redirectIsLive(row)) throw new RedirectNotFoundError(code);
  return {
    targetPath: `/review/${encodeURIComponent(row.business.slug)}/${encodeURIComponent(row.campaign.slug)}`,
  };
}

/** Browser-only scan operation. Unavailable destinations still log a failed
 * scan so owners can see demand on a paused surface. */
export async function resolveRedirect(
  code: string,
  meta: RequestMeta,
): Promise<{ targetPath: string; trackingToken?: string }> {
  const cafeRow = await findCafeRedirect(code);
  if (cafeRow) {
    const success = Boolean(
      cafeRow.link.active &&
      cafeRow.profile.status === "PUBLISHED" &&
      !cafeRow.profile.disabledAt &&
      cafeRow.profile.publishedSnapshot &&
      cafeRow.organization.status === "ACTIVE",
    );
    try {
      await db.insert(cafeRestaurantQrEventsTable).values({
        organizationId: cafeRow.profile.organizationId,
        profileId: cafeRow.profile.id,
        profileIdSnapshot: cafeRow.profile.id,
        cafeNameSnapshot: cafeRow.profile.displayName,
        cafeSlugSnapshot: cafeRow.profile.slug,
        redirectLinkId: cafeRow.link.id,
        codeSnapshot: cafeRow.link.code,
        redirectSuccess: success ? "SUCCESS" : "UNAVAILABLE",
        referrer: meta.referrer,
        userAgent: meta.userAgent,
        country: meta.country,
        region: meta.region,
        city: meta.city,
      });
    } catch (error) {
      logger.warn(
        { err: error, redirectLinkId: cafeRow.link.id },
        "Could not record public Cafe QR analytics",
      );
    }
    if (!success) throw new RedirectNotFoundError(code);
    return { targetPath: `/cafe/${encodeURIComponent(cafeRow.profile.slug)}` };
  }

  const row = await findRedirect(code);
  const { link, campaign, business, organization } = row;

  const success = redirectIsLive(row);

  try {
    await logScanEvent({
      eventType: "QR_SCAN",
      organizationId: business.organizationId,
      businessId: business.id,
      businessName: business.name,
      campaignId: campaign.id,
      campaignName: campaign.name,
      redirectLinkId: link.id,
      redirectSuccess: success,
      meta,
    });
  } catch (error) {
    // Analytics persistence is best-effort and must not interrupt navigation.
    logger.warn(
      { err: error, redirectLinkId: link.id },
      "Could not record public QR scan analytics",
    );
  }

  if (!success) throw new RedirectNotFoundError(code);

  let trackingToken: string | undefined;
  if (link.sourceType === "QR") {
    try {
      trackingToken = await issueGoogleRedirectTrackingToken({
        redirectLinkId: link.id,
        campaignId: campaign.id,
      });
    } catch (error) {
      // The review page still loads; a missing token only disables this
      // best-effort click-through measurement.
      logger.warn(
        { err: error, redirectLinkId: link.id },
        "Could not issue public Google click-through token",
      );
    }
  }

  return {
    targetPath: `/review/${business.slug}/${campaign.slug}`,
    ...(trackingToken ? { trackingToken } : {}),
  };
}
