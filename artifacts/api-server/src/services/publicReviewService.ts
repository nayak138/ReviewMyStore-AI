import { randomUUID } from "node:crypto";
import { and, asc, eq, isNull, lt, sql } from "drizzle-orm";
import {
  db,
  businessesTable,
  campaignsTable,
  keywordsTable,
  organizationsTable,
  cafeRestaurantProfilesTable,
  cafeRestaurantReviewSessionsTable,
  reviewGenerationReservationsTable,
  reviewSessionsTable,
} from "@workspace/db";
import { AIGenerationError, generateReviewText } from "./aiService";
import { selectReviewStyleVariation } from "./promptService";
import { hasLifetimeReviewEntitlement } from "./productEntitlementService";
import {
  safePublicHttpUrl,
  safePublicPhoneNumber,
  safePublicSocialUrl,
  safePublicWhatsappNumber,
} from "./businessUrlValidation";
import { logger } from "../lib/logger";
import {
  consumeGoogleRedirectTrackingToken,
  logScanEvent,
  type RequestMeta,
} from "./scanEventService";
import { getPlaceDetails } from "./googleBusinessService";
import {
  reservePublicReviewUsageInTransaction,
  settlePublicReviewUsageInTransaction,
} from "./publicReviewUsageService";

const GENERIC_REVIEW_KEYWORDS = [
  { id: "00000000-0000-4000-8000-000000000001", label: "Good quality", category: "PRODUCT_SERVICE" as const },
  { id: "00000000-0000-4000-8000-000000000002", label: "Good value", category: "PRODUCT_SERVICE" as const },
  { id: "00000000-0000-4000-8000-000000000003", label: "Friendly service", category: "EXPERIENCE" as const },
  { id: "00000000-0000-4000-8000-000000000004", label: "Would recommend", category: "EXPERIENCE" as const },
];

export class PublicCampaignNotFoundError extends Error {
  constructor(businessSlug: string, campaignSlug: string) {
    super(`No active campaign at ${businessSlug}/${campaignSlug}`);
    this.name = "PublicCampaignNotFoundError";
  }
}

export class RegenerationLimitReachedError extends Error {
  constructor(readonly maxGenerations: number) {
    super(`Regeneration limit of ${maxGenerations} reached for this session`);
    this.name = "RegenerationLimitReachedError";
  }
}

export class SessionCampaignMismatchError extends Error {
  constructor() {
    super("This review session is not valid for this public page.");
    this.name = "SessionCampaignMismatchError";
  }
}

export class PublicReviewUsageAccountUnavailableError extends Error {
  constructor() {
    super("AI review drafting is not available for this Cafe or Business.");
    this.name = "PublicReviewUsageAccountUnavailableError";
  }
}

export class OrganizationQuotaExhaustedError extends Error {
  constructor() {
    super("AI generation quota exhausted");
    this.name = "OrganizationQuotaExhaustedError";
  }
}

const MAX_GENERATIONS = 3;
const PENDING_RESERVATION = "PENDING" as const;
const SUCCEEDED_RESERVATION = "SUCCEEDED" as const;
const FAILED_RESERVATION = "FAILED" as const;

/** Completed reservation rows are retained for 30 days for operational
 * auditing, then removed by the bounded cleanup job. Pending rows are never
 * eligible for retention cleanup. */
export const COMPLETED_RESERVATION_RETENTION_DAYS = 30;
export const COMPLETED_RESERVATION_CLEANUP_BATCH_SIZE = 500;
/**
 * The provider request is bounded well below this threshold. A PENDING row
 * older than this can only be left by a process interruption or failed
 * handoff, so its reserved quota and generation slot can be released safely.
 */
export const PENDING_RESERVATION_RECOVERY_AGE_MS = 15 * 60 * 1000;
export const PENDING_RESERVATION_RECOVERY_BATCH_SIZE = 100;
const MILLISECONDS_PER_DAY = 24 * 60 * 60 * 1000;

export async function countStaleCompletedGenerationReservations(
  options: { now?: Date } = {},
): Promise<number> {
  const { now = new Date() } = options;
  const cutoff = new Date(
    now.getTime() - COMPLETED_RESERVATION_RETENTION_DAYS * MILLISECONDS_PER_DAY,
  );

  const result = await db.execute(sql`
    SELECT COUNT(*)::int AS count
    FROM ${reviewGenerationReservationsTable}
    WHERE ${reviewGenerationReservationsTable.status} IN (
      ${SUCCEEDED_RESERVATION},
      ${FAILED_RESERVATION}
    )
      AND ${reviewGenerationReservationsTable.updatedAt} < ${cutoff}
  `);

  return Number(result.rows[0]?.count ?? 0);
}

export async function cleanupCompletedGenerationReservations(
  options: {
    now?: Date;
    batchSize?: number;
  } = {},
): Promise<number> {
  const {
    now = new Date(),
    batchSize = COMPLETED_RESERVATION_CLEANUP_BATCH_SIZE,
  } = options;

  if (!Number.isInteger(batchSize) || batchSize <= 0) {
    throw new RangeError(
      "Reservation cleanup batch size must be a positive integer",
    );
  }

  const boundedBatchSize = Math.min(
    batchSize,
    COMPLETED_RESERVATION_CLEANUP_BATCH_SIZE,
  );
  const cutoff = new Date(
    now.getTime() - COMPLETED_RESERVATION_RETENTION_DAYS * MILLISECONDS_PER_DAY,
  );

  const deleted = await db.execute(sql`
    WITH stale_reservations AS (
      SELECT ${reviewGenerationReservationsTable.id} AS id
      FROM ${reviewGenerationReservationsTable}
      WHERE ${reviewGenerationReservationsTable.status} IN (
        ${SUCCEEDED_RESERVATION},
        ${FAILED_RESERVATION}
      )
        AND ${reviewGenerationReservationsTable.updatedAt} < ${cutoff}
      ORDER BY ${reviewGenerationReservationsTable.updatedAt} ASC
      LIMIT ${boundedBatchSize}
      FOR UPDATE SKIP LOCKED
    )
    DELETE FROM ${reviewGenerationReservationsTable}
    WHERE ${reviewGenerationReservationsTable.id} IN (
      SELECT id FROM stale_reservations
    )
    RETURNING ${reviewGenerationReservationsTable.id}
  `);

  return deleted.rows.length;
}

/**
 * Recover quota reservations that predate the maximum bounded AI request
 * lifetime. `releaseGenerationReservation` changes status conditionally, so
 * multiple server instances can scan the same rows without double-crediting
 * quota or a session generation slot.
 */
export async function recoverStalePendingGenerationReservations(
  options: {
    now?: Date;
    batchSize?: number;
  } = {},
): Promise<number> {
  const {
    now = new Date(),
    batchSize = PENDING_RESERVATION_RECOVERY_BATCH_SIZE,
  } = options;
  if (!Number.isInteger(batchSize) || batchSize <= 0) {
    throw new RangeError(
      "Pending reservation recovery batch size must be a positive integer",
    );
  }

  const cutoff = new Date(now.getTime() - PENDING_RESERVATION_RECOVERY_AGE_MS);
  const boundedBatchSize = Math.min(
    batchSize,
    PENDING_RESERVATION_RECOVERY_BATCH_SIZE,
  );
  const staleReservations = await db
    .select({ id: reviewGenerationReservationsTable.id })
    .from(reviewGenerationReservationsTable)
    .where(
      and(
        eq(reviewGenerationReservationsTable.status, PENDING_RESERVATION),
        lt(reviewGenerationReservationsTable.createdAt, cutoff),
      ),
    )
    .orderBy(asc(reviewGenerationReservationsTable.createdAt))
    .limit(boundedBatchSize);

  let recoveredCount = 0;
  for (const reservation of staleReservations) {
    if (await releaseGenerationReservation(reservation.id)) {
      recoveredCount += 1;
    }
  }
  return recoveredCount;
}

/** Only ACTIVE campaigns under an ACTIVE organization and ACTIVE,
 * non-archived, non-deleted businesses are reachable; inactive resources
 * share the same public not-found response. */
export async function findActivePublicCampaign(
  businessSlug: string,
  campaignSlug: string,
) {
  const [row] = await db
    .select({ business: businessesTable, campaign: campaignsTable })
    .from(campaignsTable)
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
        eq(organizationsTable.status, "ACTIVE"),
        eq(businessesTable.slug, businessSlug),
        eq(campaignsTable.slug, campaignSlug),
        eq(campaignsTable.status, "ACTIVE"),
        isNull(campaignsTable.deletedAt),
        isNull(campaignsTable.archivedAt),
        eq(businessesTable.status, "ACTIVE"),
        isNull(businessesTable.deletedAt),
        isNull(businessesTable.archivedAt),
      ),
    )
    .limit(1);
  if (!row) throw new PublicCampaignNotFoundError(businessSlug, campaignSlug);
  return row;
}

function buildGoogleReviewUrl(googlePlaceId: string | null): string | null {
  if (!googlePlaceId) return null;
  return `https://search.google.com/local/writereview?placeid=${encodeURIComponent(googlePlaceId)}`;
}

function publicAssetPath(path: string | null): string | null {
  if (!path) return null;
  return path.startsWith("/objects/")
    ? `/public-assets/${path.slice("/objects/".length)}`
    : path;
}

function placePhotoProxyUrl(photoName: string): string {
  return `/api/v1/places/photo?name=${encodeURIComponent(photoName)}&maxWidthPx=1200`;
}

export async function getPublicReviewPage(
  businessSlug: string,
  campaignSlug: string,
) {
  const { business, campaign } = await findActivePublicCampaign(
    businessSlug,
    campaignSlug,
  );

  const keywords = await db
    .select()
    .from(keywordsTable)
    .where(
      and(
        eq(keywordsTable.campaignId, campaign.id),
        eq(keywordsTable.enabled, true),
      ),
    )
    .orderBy(asc(keywordsTable.sortOrder), asc(keywordsTable.createdAt));
  const existingKeywordLabels = new Set(
    keywords.map((keyword) => keyword.label.trim().toLocaleLowerCase()),
  );
  const publicKeywords = [
    ...keywords.map((keyword) => ({
      id: keyword.id,
      label: keyword.label,
      category: keyword.category,
    })),
    ...GENERIC_REVIEW_KEYWORDS.filter(
      (keyword) => !existingKeywordLabels.has(keyword.label.toLocaleLowerCase()),
    ),
  ];

  let headerImageUrl = business.placeImageUrl ?? null;
  if (!headerImageUrl && business.googlePlaceId) {
    try {
      const place = await getPlaceDetails(business.googlePlaceId);
      if (place.photoName) headerImageUrl = placePhotoProxyUrl(place.photoName);
    } catch (error) {
      // A customer should still be able to review when Places is unavailable.
      logger.warn(
        { err: error, businessId: business.id },
        "Could not load a live Google Places header photo",
      );
    }
  }

  return {
    business: {
      name: business.name,
      category: business.category,
      address: business.address,
      phone: safePublicPhoneNumber(business.phone),
      website: safePublicHttpUrl(business.website),
      instagramUrl: safePublicSocialUrl(business.instagramUrl, "instagram"),
      facebookUrl: safePublicSocialUrl(business.facebookUrl, "facebook"),
      whatsappNumber: safePublicWhatsappNumber(business.whatsappNumber),
      googleRating: business.googleRating,
      googleReviewCount: business.googleReviewCount,
      // Prefer the cached Google Places photo, then use a live Places lookup
      // for older businesses that were created before photo caching existed.
      headerImageUrl: publicAssetPath(headerImageUrl),
      googleVerified: Boolean(business.googlePlaceId),
      defaultLanguage: business.defaultLanguage,
    },
    campaign: { id: campaign.id, name: campaign.name },
    keywords: publicKeywords,
    googleReviewUrl: buildGoogleReviewUrl(business.googlePlaceId),
  };
}

export interface GeneratePublicReviewOptions {
  rating: number;
  tone: "ENTHUSIASTIC" | "SHORT_DIRECT" | "DETAILED" | "WARM";
  language?: string;
  mentionDetail?: string | null;
  customerName?: string | null;
  occasion?: string | null;
  promptProfile?: "SHARED" | "CAFE_FACTUAL";
}

export async function generatePublicReview(
  businessSlug: string,
  campaignSlug: string,
  sessionId: string,
  keywords: string[],
  options: GeneratePublicReviewOptions,
  meta: RequestMeta = {
    userAgent: null,
    referrer: null,
    country: null,
    region: null,
    city: null,
  },
) {
  const { business, campaign } = await findActivePublicCampaign(
    businessSlug,
    campaignSlug,
  );
  const language = options.language ?? business.defaultLanguage ?? "en";
  const usageAccountId = business.publicReviewUsageAccountId;
  if (!usageAccountId) throw new PublicReviewUsageAccountUnavailableError();
  const lifetimeReviews = await hasLifetimeReviewEntitlement(usageAccountId);

  const reservationId = randomUUID();
  let generationCount: number;
  generationCount = await db.transaction(async (tx) => {
    await reservePublicReviewUsageInTransaction(tx, {
      id: reservationId,
      usageAccountId,
      organizationId: business.organizationId,
      allowMonthlyOverage: lifetimeReviews,
    });
    const [existingSession] = await tx
      .select()
      .from(reviewSessionsTable)
      .where(eq(reviewSessionsTable.id, sessionId))
      .limit(1);

    if (existingSession && existingSession.campaignId !== campaign.id) {
      throw new SessionCampaignMismatchError();
    }

    if (!lifetimeReviews) {
    const [organization] = await tx
      .update(organizationsTable)
      .set({ aiQuota: sql`${organizationsTable.aiQuota} - 1` })
      .where(
        and(
          eq(organizationsTable.id, business.organizationId),
          sql`${organizationsTable.aiQuota} > 0`,
        ),
      )
      .returning({ aiQuota: organizationsTable.aiQuota });
    if (!organization) throw new OrganizationQuotaExhaustedError();
    }

    let generationCount: number;
    if (existingSession) {
      const [updated] = await tx
        .update(reviewSessionsTable)
        .set({
          generationCount: sql`${reviewSessionsTable.generationCount} + 1`,
          updatedAt: new Date(),
        })
        .where(
          and(
            eq(reviewSessionsTable.id, sessionId),
            eq(reviewSessionsTable.campaignId, campaign.id),
            sql`${reviewSessionsTable.generationCount} < ${MAX_GENERATIONS}`,
          ),
        )
        .returning({ generationCount: reviewSessionsTable.generationCount });
      if (!updated) throw new RegenerationLimitReachedError(MAX_GENERATIONS);
      generationCount = updated.generationCount;
    } else {
      const [inserted] = await tx
        .insert(reviewSessionsTable)
        .values({ id: sessionId, campaignId: campaign.id, generationCount: 1 })
        .onConflictDoNothing()
        .returning({ generationCount: reviewSessionsTable.generationCount });

      if (inserted) {
        generationCount = inserted.generationCount;
      } else {
        const [updated] = await tx
          .update(reviewSessionsTable)
          .set({
            generationCount: sql`${reviewSessionsTable.generationCount} + 1`,
            updatedAt: new Date(),
          })
          .where(
            and(
              eq(reviewSessionsTable.id, sessionId),
              eq(reviewSessionsTable.campaignId, campaign.id),
              sql`${reviewSessionsTable.generationCount} < ${MAX_GENERATIONS}`,
            ),
          )
          .returning({ generationCount: reviewSessionsTable.generationCount });
        if (!updated) throw new RegenerationLimitReachedError(MAX_GENERATIONS);
        generationCount = updated.generationCount;
      }
    }

    await tx.insert(reviewGenerationReservationsTable).values({
      id: reservationId,
      sessionId,
      campaignId: campaign.id,
      cafeProfileId: null,
      organizationId: business.organizationId,
      organizationQuotaDebited: !lifetimeReviews,
      status: PENDING_RESERVATION,
    });

    return generationCount;
  });

  try {
    const reviewText = await generateReviewText({
      businessName: business.name,
      category: business.category,
      keywords,
      rating: options.rating,
      tone: options.tone,
      variationIndex: selectReviewStyleVariation(sessionId, generationCount),
      language,
      mentionDetail: options.mentionDetail,
      customerName: options.customerName,
      occasion: options.occasion,
      promptProfile: options.promptProfile ?? "SHARED",
      organizationId: business.organizationId,
      businessId: business.id,
      campaignId: campaign.id,
    }, lifetimeReviews ? { maxTokens: 800 } : {});

    const finalizedGenerationCount = await db.transaction(async (tx) => {
      const usageSettled = await settlePublicReviewUsageInTransaction(
        tx,
        reservationId,
        SUCCEEDED_RESERVATION,
      );
      if (!usageSettled) throw new Error("Public review usage reservation is no longer pending.");

      const [updatedSession] = await tx
        .update(reviewSessionsTable)
        .set({ lastReviewText: reviewText, updatedAt: new Date() })
        .where(
          and(
            eq(reviewSessionsTable.id, sessionId),
            eq(reviewSessionsTable.campaignId, campaign.id),
          ),
        )
        .returning({ generationCount: reviewSessionsTable.generationCount });

      if (!updatedSession) {
        throw new Error("Review session no longer exists");
      }

      const [finalizedReservation] = await tx
        .update(reviewGenerationReservationsTable)
        .set({
          status: SUCCEEDED_RESERVATION,
          updatedAt: new Date(),
        })
        .where(
          and(
            eq(reviewGenerationReservationsTable.id, reservationId),
            eq(reviewGenerationReservationsTable.status, PENDING_RESERVATION),
          ),
        )
        .returning({ id: reviewGenerationReservationsTable.id });

      if (!finalizedReservation) {
        throw new Error("Review generation reservation is no longer pending");
      }

      return updatedSession.generationCount;
    });

    try {
      await logScanEvent({
        eventType: "REVIEW_GENERATED",
        organizationId: business.organizationId,
        businessId: business.id,
        businessName: business.name,
        campaignId: campaign.id,
        campaignName: campaign.name,
        redirectSuccess: true,
        meta,
      });
    } catch (analyticsError) {
      logger.error(
        {
          err: analyticsError,
          businessId: business.id,
          campaignId: campaign.id,
        },
        "Failed to record generated review analytics",
      );
    }

    return {
      reviewText,
      remainingGenerations: Math.max(
        0,
        MAX_GENERATIONS - finalizedGenerationCount,
      ),
      maxGenerations: MAX_GENERATIONS,
      language,
    };
  } catch (error) {
    if (!(error instanceof AIGenerationError)) {
      logger.error(
        {
          err: error,
          reservationId,
          businessId: business.id,
          campaignId: campaign.id,
        },
        "Failed to finalize public review generation",
      );
    }
    try {
      await releaseGenerationReservation(reservationId);
    } catch (releaseError) {
      logger.error(
        { reservationId, err: releaseError },
        "Failed to release public review generation reservation",
      );
    }
    if (error instanceof AIGenerationError) throw error;
    throw new AIGenerationError(
      "Review generation failed. Please try again.",
      503,
      error,
    );
  }
}

export async function generatePublicCafeReview(
  cafe: {
    profileId: string;
    organizationId: string;
    usageAccountId: string | null;
    businessId: string | null;
    name: string;
    defaultLanguage: string;
  },
  sessionId: string,
  keywords: string[],
  options: GeneratePublicReviewOptions,
) {
  if (!cafe.usageAccountId) {
    throw new PublicReviewUsageAccountUnavailableError();
  }
  const language = options.language ?? cafe.defaultLanguage ?? "en";
  const lifetimeReviews = await hasLifetimeReviewEntitlement(cafe.usageAccountId);
  const reservationId = randomUUID();

  const generationCount = await db.transaction(async (tx) => {
    await reservePublicReviewUsageInTransaction(tx, {
      id: reservationId,
      usageAccountId: cafe.usageAccountId!,
      organizationId: cafe.organizationId,
      allowMonthlyOverage: lifetimeReviews,
    });

    const [existingSession] = await tx.select().from(cafeRestaurantReviewSessionsTable)
      .where(eq(cafeRestaurantReviewSessionsTable.id, sessionId))
      .limit(1);
    if (existingSession && existingSession.profileId !== cafe.profileId) {
      throw new SessionCampaignMismatchError();
    }

    if (!lifetimeReviews) {
      const [organization] = await tx
        .update(organizationsTable)
        .set({ aiQuota: sql`${organizationsTable.aiQuota} - 1` })
        .where(and(
          eq(organizationsTable.id, cafe.organizationId),
          sql`${organizationsTable.aiQuota} > 0`,
        ))
        .returning({ aiQuota: organizationsTable.aiQuota });
      if (!organization) throw new OrganizationQuotaExhaustedError();
    }

    let nextCount: number;
    if (existingSession) {
      const [updated] = await tx.update(cafeRestaurantReviewSessionsTable)
        .set({
          generationCount: sql`${cafeRestaurantReviewSessionsTable.generationCount} + 1`,
          updatedAt: new Date(),
        })
        .where(and(
          eq(cafeRestaurantReviewSessionsTable.id, sessionId),
          eq(cafeRestaurantReviewSessionsTable.profileId, cafe.profileId),
          sql`${cafeRestaurantReviewSessionsTable.generationCount} < ${MAX_GENERATIONS}`,
        ))
        .returning({ generationCount: cafeRestaurantReviewSessionsTable.generationCount });
      if (!updated) throw new RegenerationLimitReachedError(MAX_GENERATIONS);
      nextCount = updated.generationCount;
    } else {
      const [inserted] = await tx.insert(cafeRestaurantReviewSessionsTable).values({
        id: sessionId,
        profileId: cafe.profileId,
        generationCount: 1,
      }).onConflictDoNothing().returning({
        generationCount: cafeRestaurantReviewSessionsTable.generationCount,
      });
      if (inserted) {
        nextCount = inserted.generationCount;
      } else {
        const [updated] = await tx.update(cafeRestaurantReviewSessionsTable)
          .set({
            generationCount: sql`${cafeRestaurantReviewSessionsTable.generationCount} + 1`,
            updatedAt: new Date(),
          })
          .where(and(
            eq(cafeRestaurantReviewSessionsTable.id, sessionId),
            eq(cafeRestaurantReviewSessionsTable.profileId, cafe.profileId),
            sql`${cafeRestaurantReviewSessionsTable.generationCount} < ${MAX_GENERATIONS}`,
          ))
          .returning({ generationCount: cafeRestaurantReviewSessionsTable.generationCount });
        if (!updated) throw new RegenerationLimitReachedError(MAX_GENERATIONS);
        nextCount = updated.generationCount;
      }
    }

    await tx.insert(reviewGenerationReservationsTable).values({
      id: reservationId,
      sessionId,
      campaignId: null,
      cafeProfileId: cafe.profileId,
      organizationId: cafe.organizationId,
      organizationQuotaDebited: !lifetimeReviews,
      status: PENDING_RESERVATION,
    });
    return nextCount;
  });

  try {
    const reviewText = await generateReviewText({
      businessName: cafe.name,
      category: "Cafe or restaurant",
      keywords,
      rating: options.rating,
      tone: options.tone,
      variationIndex: selectReviewStyleVariation(sessionId, generationCount),
      language,
      mentionDetail: options.mentionDetail,
      customerName: options.customerName,
      occasion: options.occasion,
      promptProfile: "CAFE_FACTUAL",
      organizationId: cafe.organizationId,
      businessId: cafe.businessId ?? undefined,
    }, lifetimeReviews ? { maxTokens: 800 } : {});

    const finalizedGenerationCount = await db.transaction(async (tx) => {
      const usageSettled = await settlePublicReviewUsageInTransaction(
        tx,
        reservationId,
        SUCCEEDED_RESERVATION,
      );
      if (!usageSettled) throw new Error("Cafe review usage reservation is no longer pending.");

      const [updatedSession] = await tx.update(cafeRestaurantReviewSessionsTable)
        .set({ lastReviewText: reviewText, updatedAt: new Date() })
        .where(and(
          eq(cafeRestaurantReviewSessionsTable.id, sessionId),
          eq(cafeRestaurantReviewSessionsTable.profileId, cafe.profileId),
        ))
        .returning({ generationCount: cafeRestaurantReviewSessionsTable.generationCount });
      if (!updatedSession) throw new Error("Cafe review session no longer exists.");

      const [finalizedReservation] = await tx.update(reviewGenerationReservationsTable)
        .set({ status: SUCCEEDED_RESERVATION, updatedAt: new Date() })
        .where(and(
          eq(reviewGenerationReservationsTable.id, reservationId),
          eq(reviewGenerationReservationsTable.status, PENDING_RESERVATION),
        ))
        .returning({ id: reviewGenerationReservationsTable.id });
      if (!finalizedReservation) throw new Error("Cafe review reservation is no longer pending.");

      return updatedSession.generationCount;
    });

    return {
      reviewText,
      remainingGenerations: Math.max(0, MAX_GENERATIONS - finalizedGenerationCount),
      maxGenerations: MAX_GENERATIONS,
      language,
    };
  } catch (error) {
    if (!(error instanceof AIGenerationError)) {
      logger.error(
        { err: error, reservationId, cafeProfileId: cafe.profileId },
        "Failed to finalize Cafe public review generation",
      );
    }
    try {
      await releaseGenerationReservation(reservationId);
    } catch (releaseError) {
      logger.error(
        { reservationId, err: releaseError },
        "Failed to release Cafe review generation reservation",
      );
    }
    if (error instanceof AIGenerationError) throw error;
    throw new AIGenerationError(
      "Review generation failed. Please try again.",
      503,
      error,
    );
  }
}

async function releaseGenerationReservation(
  reservationId: string,
): Promise<boolean> {
  return db.transaction(async (tx) => {
    const [candidate] = await tx
      .select({
        sessionId: reviewGenerationReservationsTable.sessionId,
        organizationId: reviewGenerationReservationsTable.organizationId,
        campaignId: reviewGenerationReservationsTable.campaignId,
        cafeProfileId: reviewGenerationReservationsTable.cafeProfileId,
        organizationQuotaDebited: reviewGenerationReservationsTable.organizationQuotaDebited,
      })
      .from(reviewGenerationReservationsTable)
      .where(and(
        eq(reviewGenerationReservationsTable.id, reservationId),
        eq(reviewGenerationReservationsTable.status, PENDING_RESERVATION),
      ))
      .limit(1);
    if (!candidate) return false;

    const usageReleased = await settlePublicReviewUsageInTransaction(
      tx,
      reservationId,
      FAILED_RESERVATION,
    );
    if (!usageReleased) return false;

    const [reservation] = await tx
      .update(reviewGenerationReservationsTable)
      .set({
        status: FAILED_RESERVATION,
        updatedAt: new Date(),
      })
      .where(
        and(
          eq(reviewGenerationReservationsTable.id, reservationId),
          eq(reviewGenerationReservationsTable.status, PENDING_RESERVATION),
        ),
      )
      .returning({ id: reviewGenerationReservationsTable.id });

    if (!reservation) throw new Error("Review generation reservation changed during recovery.");

    if (candidate.campaignId) {
      await tx
        .update(reviewSessionsTable)
        .set({
          generationCount: sql`GREATEST(${reviewSessionsTable.generationCount} - 1, 0)`,
          updatedAt: new Date(),
        })
        .where(and(
          eq(reviewSessionsTable.id, reservation.sessionId),
          eq(reviewSessionsTable.campaignId, candidate.campaignId),
          sql`${reviewSessionsTable.generationCount} > 0`,
        ));
    } else if (candidate.cafeProfileId) {
      await tx
        .update(cafeRestaurantReviewSessionsTable)
        .set({
          generationCount: sql`GREATEST(${cafeRestaurantReviewSessionsTable.generationCount} - 1, 0)`,
          updatedAt: new Date(),
        })
        .where(and(
          eq(cafeRestaurantReviewSessionsTable.id, reservation.sessionId),
          eq(cafeRestaurantReviewSessionsTable.profileId, candidate.cafeProfileId),
          sql`${cafeRestaurantReviewSessionsTable.generationCount} > 0`,
        ));
    } else {
      throw new Error("Review generation reservation has no target.");
    }

    if (candidate.organizationQuotaDebited) await tx
      .update(organizationsTable)
      .set({
        aiQuota: sql`GREATEST(${organizationsTable.aiQuota} + 1, 0)`,
        updatedAt: new Date(),
      })
      .where(eq(organizationsTable.id, reservation.organizationId));

    return true;
  });
}

/** Logs the end of the funnel: a customer clicked "Copy & Post to Google".
 * Counted as GOOGLE_REDIRECT so the dashboard can show real click-throughs. */
export async function trackGoogleRedirect(
  businessSlug: string,
  campaignSlug: string,
  trackingToken: string | null,
  meta: RequestMeta,
): Promise<void> {
  const { business, campaign } = await findActivePublicCampaign(
    businessSlug,
    campaignSlug,
  );

  await consumeGoogleRedirectTrackingToken({
    token: trackingToken,
    campaignId: campaign.id,
    organizationId: business.organizationId,
    businessId: business.id,
    businessName: business.name,
    campaignName: campaign.name,
    meta,
  });
}

export type PublicCustomerAction = "CALL_CLICK" | "CONTACT_SAVED";

export async function trackCustomerAction(
  businessSlug: string,
  campaignSlug: string,
  action: PublicCustomerAction,
  meta: RequestMeta,
): Promise<void> {
  const { business, campaign } = await findActivePublicCampaign(
    businessSlug,
    campaignSlug,
  );

  await logScanEvent({
    eventType: action,
    organizationId: business.organizationId,
    businessId: business.id,
    businessName: business.name,
    campaignId: campaign.id,
    campaignName: campaign.name,
    redirectSuccess: true,
    meta,
  });
}
