import {
  and,
  count,
  desc,
  eq,
  ilike,
  isNull,
  lte,
  ne,
  or,
  sql,
} from "drizzle-orm";
import {
  db,
  businessesTable,
  managedReviewsTable,
  providerConnectionsTable,
  reviewAuditEventsTable,
  reviewLocationsTable,
  reviewProviderOperationLeasesTable,
  type ProviderConnection,
} from "@workspace/db";
import { createHash, randomUUID } from "node:crypto";
import { generateReviewReplyDraft } from "./aiService";
import {
  BusinessUsageLimitError,
  completeBusinessUsageReservation,
  completeSharedReviewImportReservation,
  completeSharedReviewImportReservationWithEvidence,
  getBusinessUsageBilling,
  getBusinessUsageHistory,
  getBusinessUsageSummary,
  listStaleUncertainSharedReviewImportReservations,
  releaseBusinessUsageReservation,
  releaseSharedReviewImportReservation,
  markSharedReviewImportAttemptAccepted,
  markSharedReviewImportAttemptRejected,
  markSharedReviewImportAttemptStarted,
  reconcileStaleSharedReviewImportReservations,
  reserveBusinessUsage,
  reserveSharedReviewImportCapacity,
  settleBusinessUsageReservationsForReviewImportAttempt,
  SharedReviewImportLimitError,
} from "./businessUsageService";
import { logger } from "../lib/logger";
import {
  assessReviewImportHistory,
  getReviewImportId,
  reviewImportDetailsMatch,
} from "./reviewImportRecoveryEvidence";

// bundle.social REST API. All endpoints live under /api/v1 and authenticate
// with the org-level x-api-key header. Docs: https://info.bundle.social
const BNDLE_API_BASE =
  process.env.BNDLE_SOCIAL_BASE_URL?.replace(/\/$/, "") ??
  "https://api.bundle.social";

const IMPORT_POLL_INTERVAL_MS = 2_000;
const IMPORT_POLL_TIMEOUT_MS = 30_000;
const IMPORT_BATCH_COUNT = 50;
const REVIEW_PAGE_SIZE = 100;
const MAX_SYNCED_REVIEWS = 1_000;
export const BNDLE_REQUEST_TIMEOUT_MS = 15_000;
const PROVIDER_OPERATION_LEASE_MS = 8 * 60_000;
const PROVIDER_OPERATION_LEASE_RENEWAL_MS = 2 * 60_000;

type JsonRecord = Record<string, unknown>;

export class ReviewProviderError extends Error {
  constructor(
    message: string,
    readonly status = 502,
    readonly code = "REVIEW_PROVIDER_ERROR",
    /** Raw HTTP status from bundle.social, for internal flow decisions only. */
    readonly upstreamStatus: number | null = null,
    /**
     * bundle.social's own error message (e.g. quota text), kept internal —
     * used to drive retry logic, never shown to end users verbatim.
     */
    readonly providerMessage: string | null = null,
  ) {
    super(message);
    this.name = "ReviewProviderError";
  }
}

/** A second connection/sync request for the same tenant must wait until the
 * existing provider operation finishes rather than corrupting connection
 * status or starting a duplicate OAuth flow. */
export class ReviewProviderOperationInProgressError extends Error {
  readonly status = 409;
  readonly code = "REVIEW_PROVIDER_OPERATION_IN_PROGRESS";

  constructor() {
    super(
      "A review provider operation is already in progress. Please try again shortly.",
    );
    this.name = "ReviewProviderOperationInProgressError";
  }
}

export class ManagedReviewNotFoundError extends Error {
  constructor() {
    super(
      "This review is unavailable or no longer belongs to your organization.",
    );
    this.name = "ManagedReviewNotFoundError";
  }
}

function providerApiKey(): string {
  const key = process.env.BNDLE_SOCIAL_API;
  if (!key) {
    throw new ReviewProviderError(
      "Review provider is not configured. Ask an administrator to add the bundle.social API key.",
      503,
      "REVIEW_PROVIDER_NOT_CONFIGURED",
    );
  }
  return key;
}

function asRecord(value: unknown): JsonRecord {
  return value && typeof value === "object" && !Array.isArray(value)
    ? (value as JsonRecord)
    : {};
}

function asArray(value: unknown): JsonRecord[] {
  return Array.isArray(value) ? value.map(asRecord) : [];
}

function valueString(value: unknown): string | null {
  return typeof value === "string" && value.trim() ? value : null;
}

/**
 * bundle.social has returned validation details as a top-level `message`, an
 * `error`, and nested `errors` objects at different times. Extract a concise
 * diagnostic string for internal branching only; the unmodified body stays in
 * the server log and neither value is sent to the browser.
 */
function providerErrorMessage(payload: JsonRecord): string | null {
  const directKeys = ["message", "error", "detail", "details", "reason"];
  for (const key of directKeys) {
    const value = valueString(payload[key]);
    if (value) return value;
  }
  const nested = payload.errors ?? payload.issues;
  if (Array.isArray(nested)) {
    const messages = nested
      .flatMap((item) => {
        if (typeof item === "string") return [item];
        const error = asRecord(item);
        return directKeys
          .map((key) => valueString(error[key]))
          .filter((value): value is string => Boolean(value));
      })
      .filter(Boolean);
    if (messages.length) return messages.join("; ");
  }
  if (nested && typeof nested === "object") {
    const values = Object.values(asRecord(nested))
      .map(valueString)
      .filter((value): value is string => Boolean(value));
    if (values.length) return values.join("; ");
  }
  return null;
}

function valueNumber(value: unknown): number | null {
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}

function asDate(value: unknown): Date | null {
  const raw = valueString(value);
  if (!raw) return null;
  const date = new Date(raw);
  return Number.isNaN(date.getTime()) ? null : date;
}

const STAR_RATINGS: Record<string, number> = {
  ONE: 1,
  TWO: 2,
  THREE: 3,
  FOUR: 4,
  FIVE: 5,
};

function starRatingToNumber(value: unknown): number {
  const raw = valueString(value);
  return (raw && STAR_RATINGS[raw.toUpperCase()]) || 0;
}

function url(
  path: string,
  query?: Record<string, string | number | undefined>,
) {
  const target = new URL(`${BNDLE_API_BASE}/api/v1/${path.replace(/^\//, "")}`);
  for (const [key, value] of Object.entries(query ?? {})) {
    if (value !== undefined) target.searchParams.set(key, String(value));
  }
  return target;
}

function isTimeoutError(error: unknown): boolean {
  return Boolean(
    error &&
    typeof error === "object" &&
    ["AbortError", "TimeoutError"].includes(
      (error as { name?: unknown }).name as string,
    ),
  );
}

export async function bndleRequest<T extends JsonRecord = JsonRecord>(
  path: string,
  init: RequestInit = {},
  query?: Record<string, string | number | undefined>,
): Promise<T> {
  const timeoutSignal = AbortSignal.timeout(BNDLE_REQUEST_TIMEOUT_MS);
  const signal = init.signal
    ? AbortSignal.any([init.signal, timeoutSignal])
    : timeoutSignal;
  let response: Response;
  let bodyText: string;
  try {
    response = await fetch(url(path, query), {
      ...init,
      signal,
      headers: {
        "x-api-key": providerApiKey(),
        ...(init.body ? { "Content-Type": "application/json" } : {}),
        ...init.headers,
      },
    });
    bodyText = await response.text();
  } catch (error) {
    if (error instanceof ReviewProviderError) {
      throw error;
    }
    const timedOut = isTimeoutError(error);
    logger.warn(
      { err: error, path: path.split("?")[0], timedOut },
      "bundle.social review provider request did not complete",
    );
    throw new ReviewProviderError(
      timedOut
        ? "The review provider did not respond in time. Please try again."
        : "The review provider is temporarily unavailable. Please try again.",
      timedOut ? 504 : 502,
      timedOut ? "REVIEW_PROVIDER_TIMEOUT" : "REVIEW_PROVIDER_ERROR",
    );
  }

  let payload: JsonRecord = {};
  try {
    payload = asRecord(bodyText ? JSON.parse(bodyText) : {});
  } catch {
    // Retain the non-JSON response in the structured server log below. It is
    // never included in a browser/API response.
  }

  if (!response.ok) {
    logger.warn(
      {
        providerStatus: response.status,
        path: path.split("?")[0],
        // Post validation is the only flow where its upstream explanation is
        // necessary for our social-post diagnostics. Keep other provider
        // responses terse to avoid widening operational log retention.
        ...(path.split("?")[0] === "post"
          ? { providerResponseBody: bodyText }
          : {}),
      },
      "bundle.social review provider request failed",
    );
    // 401 = our platform credential is missing/rejected outright. This is
    // never the end user's Google connection.
    if (response.status === 401) {
      throw new ReviewProviderError(
        "The review provider API key is invalid or expired. Ask an administrator to update the bundle.social credential.",
        503,
        "REVIEW_PROVIDER_NOT_CONFIGURED",
        response.status,
      );
    }
    // 403 is also always about OUR account with the provider (never the end
    // user's Google connection), but bundle.social overloads it for several
    // distinct reasons — an invalid key, but also plan/quota limits (e.g.
    // "Social sets limit reached"). Retain the provider's raw text for
    // internal quota retry logic only; never return it to the browser.
    if (response.status === 403) {
      throw new ReviewProviderError(
        "The review provider rejected this request for our account. Ask an administrator to check the bundle.social plan and credentials.",
        503,
        "REVIEW_PROVIDER_NOT_CONFIGURED",
        response.status,
        providerErrorMessage(payload),
      );
    }
    if (response.status === 429) {
      throw new ReviewProviderError(
        "The review provider is rate limiting requests. Please try again in a minute.",
        429,
        "REVIEW_PROVIDER_RATE_LIMITED",
        response.status,
      );
    }
    throw new ReviewProviderError(
      "The review provider could not complete that request. Please try again.",
      response.status >= 500 ? 502 : 400,
      "REVIEW_PROVIDER_ERROR",
      response.status,
      providerErrorMessage(payload),
    );
  }
  return payload as T;
}

export async function disconnectProviderSocialAccount(
  teamId: string,
  type: string,
) {
  await bndleRequest("social-account/disconnect", {
    method: "DELETE",
    body: JSON.stringify({ teamId, type }),
  });
}

async function createProviderTeam(teamName: string): Promise<string> {
  const created = await bndleRequest("team/", {
    method: "POST",
    body: JSON.stringify({ name: teamName }),
  });
  const teamId = valueString(created.id);
  if (!teamId) {
    throw new ReviewProviderError(
      "The review provider did not return a team identifier.",
    );
  }
  return teamId;
}

/**
 * Review management is business-scoped. The optional argument keeps the
 * helper compatible with older administrative callers while all user-facing
 * flows pass a business id.
 */
export async function getOrCreateProviderTeam(
  organizationId: string,
  businessId?: string,
): Promise<string> {
  const teamName = businessId
    ? `5-STAR.AI Reviews ${businessId}`
    : `5-STAR.AI ${organizationId}`;
  const legacyTeamNames = businessId
    ? [`5-STAR.AI Reviews ${organizationId} ${businessId}`]
    : [`ReviewMyStore ${organizationId}`];
  const organization = await bndleRequest("organization/");
  const teams = asArray(organization.teams);
  const existing = teams.find((team) => {
    const name = valueString(team.name);
    return name === teamName || legacyTeamNames.includes(name ?? "");
  });
  const existingId = existing ? valueString(existing.id) : null;
  if (existingId) return existingId;

  return createProviderTeam(teamName);
}

export async function createSocialMediaProviderTeam(
  organizationId: string,
  businessId: string,
): Promise<string> {
  const identifier = createHash("sha256")
    .update(`${organizationId}:${businessId}`)
    .digest("hex")
    .slice(0, 32);
  return createProviderTeam(`5-STAR.AI Social ${identifier}`);
}

async function getConnection(
  organizationId: string,
  businessId?: string,
): Promise<ProviderConnection | null> {
  const [connection] = await db
    .select()
    .from(providerConnectionsTable)
    .where(
      and(
        eq(providerConnectionsTable.organizationId, organizationId),
        eq(providerConnectionsTable.provider, "BNDLE"),
        ...(businessId
          ? [eq(providerConnectionsTable.businessId, businessId)]
          : []),
      ),
    )
    .limit(1);
  return connection ?? null;
}

async function getRequiredConnection(organizationId: string, businessId?: string) {
  const connection = await getConnection(organizationId, businessId);
  if (!connection || connection.status === "DISCONNECTED") {
    throw new ReviewProviderError(
      "Connect your Google Business Profile before syncing reviews.",
      409,
      "REVIEW_PROVIDER_NOT_CONNECTED",
    );
  }
  return connection;
}

export async function assertReviewBusiness(
  organizationId: string,
  businessId: string,
) {
  const [business] = await db
    .select({ id: businessesTable.id })
    .from(businessesTable)
    .where(
      and(
        eq(businessesTable.id, businessId),
        eq(businessesTable.organizationId, organizationId),
      ),
    )
    .limit(1);
  if (!business) {
    throw new ReviewProviderError(
      "That business was not found in this organization.",
      404,
      "REVIEW_BUSINESS_NOT_FOUND",
    );
  }
}

function connectionResult(connection: ProviderConnection | null) {
  return {
    status: connection?.status ?? "DISCONNECTED",
    provider: "BNDLE" as const,
    lastSyncedAt: connection?.lastSyncedAt ?? null,
    lastError: connection?.lastError ?? null,
    remainingImportCapacity: connection?.remainingImportCapacity ?? null,
  };
}

/**
 * Claims a durable organization-scoped lease without holding a database
 * connection during slow provider calls. An expired lease can be atomically
 * reclaimed after a process crash.
 */
async function claimProviderOperationLease(
  organizationId: string,
): Promise<string | null> {
  const leaseToken = randomUUID();
  const now = new Date();
  const [lease] = await db
    .insert(reviewProviderOperationLeasesTable)
    .values({
      organizationId,
      leaseToken,
      acquiredAt: now,
      expiresAt: new Date(now.getTime() + PROVIDER_OPERATION_LEASE_MS),
      updatedAt: now,
    })
    .onConflictDoUpdate({
      target: reviewProviderOperationLeasesTable.organizationId,
      set: {
        leaseToken,
        acquiredAt: now,
        expiresAt: new Date(now.getTime() + PROVIDER_OPERATION_LEASE_MS),
        updatedAt: now,
      },
      setWhere: lte(reviewProviderOperationLeasesTable.expiresAt, now),
    })
    .returning({
      organizationId: reviewProviderOperationLeasesTable.organizationId,
      leaseToken: reviewProviderOperationLeasesTable.leaseToken,
    });
  return lease?.leaseToken === leaseToken ? leaseToken : null;
}

async function renewProviderOperationLease(
  organizationId: string,
  leaseToken: string,
): Promise<boolean> {
  const now = new Date();
  const [renewed] = await db
    .update(reviewProviderOperationLeasesTable)
    .set({
      expiresAt: new Date(now.getTime() + PROVIDER_OPERATION_LEASE_MS),
      updatedAt: now,
    })
    .where(
      and(
        eq(reviewProviderOperationLeasesTable.organizationId, organizationId),
        eq(reviewProviderOperationLeasesTable.leaseToken, leaseToken),
      ),
    )
    .returning({
      organizationId: reviewProviderOperationLeasesTable.organizationId,
    });
  return Boolean(renewed);
}

async function releaseProviderOperationLease(
  organizationId: string,
  leaseToken: string,
) {
  await db
    .delete(reviewProviderOperationLeasesTable)
    .where(
      and(
        eq(reviewProviderOperationLeasesTable.organizationId, organizationId),
        eq(reviewProviderOperationLeasesTable.leaseToken, leaseToken),
      ),
    );
}

/**
 * Coordinates mutations to one provider connection across server instances.
 * The lease has a conservative duration beyond the maximum bounded provider
 * work and is renewed while an operation remains active.
 */
export async function withProviderOperationLock<T>(
  organizationId: string,
  operation: () => Promise<T>,
): Promise<T> {
  const leaseToken = await claimProviderOperationLease(organizationId);
  if (!leaseToken) {
    throw new ReviewProviderOperationInProgressError();
  }

  let renewalInFlight = false;
  const renewalTimer = setInterval(() => {
    if (renewalInFlight) return;
    renewalInFlight = true;
    void renewProviderOperationLease(organizationId, leaseToken)
      .then((renewed) => {
        if (!renewed) {
          logger.error(
            { organizationId },
            "Review provider operation lease was replaced before completion",
          );
        }
      })
      .catch((error) => {
        logger.error(
          { err: error, organizationId },
          "Failed to renew review provider operation lease",
        );
      })
      .finally(() => {
        renewalInFlight = false;
      });
  }, PROVIDER_OPERATION_LEASE_RENEWAL_MS);
  renewalTimer.unref();

  try {
    return await operation();
  } finally {
    clearInterval(renewalTimer);
    try {
      await releaseProviderOperationLease(organizationId, leaseToken);
    } catch (error) {
      logger.error(
        { err: error, organizationId },
        "Failed to release review provider operation lease",
      );
    }
  }
}

function reviewSensitivity(rating: number, comment: string): string | null {
  if (rating <= 2) return "Low-rating review — approval required";
  const sensitive =
    /\b(lawyer|legal|lawsuit|sue|refund|chargeback|police|threat|harass|discriminat|injur|fraud|scam)\b/i;
  return sensitive.test(comment)
    ? "Sensitive language detected — approval required"
    : null;
}

async function recordAudit(
  organizationId: string,
  managedReviewId: string,
  actorUserId: string | null,
  eventType: string,
  metadata?: Record<string, unknown>,
) {
  await db.insert(reviewAuditEventsTable).values({
    organizationId,
    managedReviewId,
    actorUserId,
    eventType,
    metadata,
  });
}

function toLocationPayload(row: typeof reviewLocationsTable.$inferSelect) {
  return {
    id: row.id,
    name: row.name,
    address: row.address,
    category: row.category,
    websiteUrl: row.websiteUrl,
    isSelected: row.isSelected,
  };
}

function toReviewPayload(
  review: typeof managedReviewsTable.$inferSelect,
  locationName: string,
) {
  return {
    id: review.id,
    locationId: review.reviewLocationId,
    locationName,
    reviewerName: review.reviewerName,
    reviewerPhotoUrl: review.reviewerPhotoUrl,
    isAnonymous: review.isAnonymous,
    rating: review.rating,
    comment: review.comment,
    reviewCreatedAt: review.reviewCreatedAt,
    reviewUpdatedAt: review.reviewUpdatedAt,
    replyText: review.replyText,
    replyUpdatedAt: review.replyUpdatedAt,
    draftReplyText: review.draftReplyText,
    draftGeneratedAt: review.draftGeneratedAt,
    requiresApproval: review.requiresApproval,
    sensitiveReason: review.sensitiveReason,
    responseStatus: review.responseStatus,
  };
}

/**
 * Base origin used for our own assets (e.g. the logo shown on bundle.social's
 * hosted connect page). Mirrors the domain the app is actually served from
 * in both the dev preview and a published deployment.
 */
function getAppOrigin(): string | null {
  const domain =
    process.env.REPLIT_DOMAINS?.split(",")[0]?.trim() ||
    process.env.REPLIT_DEV_DOMAIN?.trim();
  return domain ? `https://${domain}` : null;
}

/**
 * Route Google sends the browser back to once the user grants (or denies)
 * access. It's our own app, not bundle.social's, so the connect flow never
 * shows their branding or hosted UI — we render the location picker and
 * finish the connection ourselves from here.
 */
function getConnectCallbackUrl(
  appOrigin = getAppOrigin(),
  businessId?: string,
): string | null {
  if (!appOrigin) return null;
  const params = new URLSearchParams({ bndleConnect: "1" });
  if (businessId) params.set("businessId", businessId);
  return `${appOrigin}/reviews?${params.toString()}`;
}

export async function startReviewProviderConnection(
  organizationId: string,
  appOrigin?: string,
  businessId?: string,
) {
  return withProviderOperationLock(organizationId, () =>
    startReviewProviderConnectionUnlocked(organizationId, appOrigin, businessId),
  );
}

async function startReviewProviderConnectionUnlocked(
  organizationId: string,
  appOrigin?: string,
  businessId?: string,
) {
  const [business] = businessId
    ? await db
        .select({ id: businessesTable.id })
        .from(businessesTable)
        .where(
          and(
            eq(businessesTable.id, businessId),
            eq(businessesTable.organizationId, organizationId),
          ),
        )
        .limit(1)
    : [];
  // Older internal callers may omit a business row while they only exercise
  // the provider-connect handshake. User-facing routes validate the business
  // before calling this service; real connections always persist the owner.
  const persistedBusinessId = business?.id ?? null;
  const previousConnection = await getConnection(
    organizationId,
    persistedBusinessId ?? undefined,
  );
  const teamId = await getOrCreateProviderTeam(organizationId, businessId);
  const connectionScope = businessId
    ? eq(providerConnectionsTable.businessId, businessId)
    : isNull(providerConnectionsTable.businessId);
  const [existingConnection] = await db
    .select({ id: providerConnectionsTable.id })
    .from(providerConnectionsTable)
    .where(
      and(
        eq(providerConnectionsTable.organizationId, organizationId),
        eq(providerConnectionsTable.provider, "BNDLE"),
        connectionScope,
      ),
    )
    .limit(1);
  const [connection] = existingConnection
    ? await db
        .update(providerConnectionsTable)
        .set({
          businessId: businessId ?? null,
          externalProfileId: teamId,
          status: "PENDING",
          lastError: null,
          updatedAt: new Date(),
        })
        .where(eq(providerConnectionsTable.id, existingConnection.id))
        .returning()
    : await db
        .insert(providerConnectionsTable)
        .values({
          organizationId,
          businessId: persistedBusinessId,
          provider: "BNDLE",
          externalProfileId: teamId,
          status: "PENDING",
          lastError: null,
          updatedAt: new Date(),
        })
        .returning();

  // bundle.social rejects a second `connect` call for a team that already
  // has a Google Business account attached (e.g. a previous attempt was
  // interrupted before a location got picked, or this team was reused from
  // manual testing) — it 400s with "already connected... disconnect it
  // first" instead of returning a fresh OAuth URL. Check first and, when
  // that's the case, skip straight to reporting where that existing account
  // actually stands instead of trying (and failing) to start a new OAuth
  // round trip.
  let existingAccount = await findGoogleBusinessSocialAccount(teamId);
  if (
    existingAccount &&
    (previousConnection?.status === "DISCONNECTED" ||
      previousConnection?.status === "ERROR")
  ) {
    // Older versions only changed our local status on disconnect. Clear that
    // stale provider account before starting a fresh OAuth round trip so the
    // owner can choose a different Google login.
    await disconnectProviderSocialAccount(teamId, "GOOGLE_BUSINESS");
    existingAccount = null;
  }
  if (existingAccount) {
    const { stage, locations } = resolveLocationStage(existingAccount);
    return {
      connection: connectionResult(connection),
      authUrl: null,
      stage,
      locations,
    };
  }

  const redirectUrl = getConnectCallbackUrl(appOrigin, businessId);
  if (!redirectUrl) {
    throw new ReviewProviderError(
      "Could not determine this app's URL to complete the Google connection.",
    );
  }

  // Custom UI flow: bundle.social hands back Google's real OAuth URL
  // directly, so the user only ever sees Google's consent screen and our
  // own app — bundle.social's hosted/branded page is never shown.
  // disableAutoLogin forces the Google account chooser instead of silently
  // reusing whichever Google session is already active in the browser.
  const connect = await bndleRequest("social-account/connect", {
    method: "POST",
    body: JSON.stringify({
      type: "GOOGLE_BUSINESS",
      teamId,
      redirectUrl,
      disableAutoLogin: true,
    }),
  });
  const authUrl = valueString(connect.url);
  if (!authUrl) {
    throw new ReviewProviderError(
      "The review provider did not return a connection link.",
    );
  }
  return {
    connection: connectionResult(connection),
    authUrl,
    stage: "NOT_CONNECTED" as const,
    locations: [],
  };
}

/**
 * bundle.social's success/error callback query parameters are not
 * documented clearly enough to parse reliably (the docs list the same
 * parameter name for both outcomes for Google Business). Instead of
 * trusting the query string, we ask bundle.social directly whether a
 * Google Business social account now exists for the team.
 */
async function findGoogleBusinessSocialAccount(
  teamId: string,
): Promise<JsonRecord | null> {
  try {
    return await bndleRequest("social-account/by-type", undefined, {
      type: "GOOGLE_BUSINESS",
      teamId,
    });
  } catch (error) {
    if (
      error instanceof ReviewProviderError &&
      (error.upstreamStatus === 404 ||
        (error.upstreamStatus === 400 &&
          /team does not have a google business account/i.test(
            error.providerMessage ?? "",
          )))
    ) {
      return null;
    }
    throw error;
  }
}

/**
 * Turns a bundle.social social-account record (or its absence) into the
 * four-stage connect-flow status. Shared by the callback page's status
 * check and by `startReviewProviderConnection`, which needs the same
 * decision when bundle.social reports an account is already connected.
 */
function resolveLocationStage(account: JsonRecord | null) {
  if (!account) {
    return { stage: "NOT_CONNECTED" as const, locations: [] };
  }

  const channels = asArray(account.channels);
  const selectedExternalId = valueString(account.externalId);
  if (selectedExternalId) {
    return { stage: "READY" as const, locations: [] };
  }
  if (channels.length === 0) {
    return { stage: "NO_LOCATIONS_FOUND" as const, locations: [] };
  }
  return {
    stage: "NEEDS_LOCATION" as const,
    locations: channels
      .map((channel) => ({
        id: valueString(channel.id) ?? "",
        name: valueString(channel.name) ?? "Untitled location",
        address: valueString(channel.address),
      }))
      .filter((location) => location.id),
  };
}

/**
 * Reports where the in-progress custom connect flow stands. Called by the
 * callback page the browser lands on after Google OAuth completes.
 */
export async function getReviewProviderConnectionLocations(
  organizationId: string,
  businessId?: string,
) {
  const connection = await getRequiredConnection(organizationId, businessId);
  const account = await findGoogleBusinessSocialAccount(
    connection.externalProfileId,
  );
  return resolveLocationStage(account);
}

/**
 * Picks the Google Business location for the account bundle.social just
 * connected, then runs the normal sync to import that location and its
 * reviews and flip the connection to CONNECTED.
 */
export async function selectReviewProviderLocation(
  organizationId: string,
  businessIdOrLocationId: string,
  maybeLocationId?: string,
  usageNow?: Date,
) {
  const businessId = maybeLocationId ? businessIdOrLocationId : undefined;
  const locationId = maybeLocationId ?? businessIdOrLocationId;
  return withProviderOperationLock(organizationId, () =>
    selectReviewProviderLocationUnlocked(
      organizationId,
      businessId,
      locationId,
      usageNow,
    ),
  );
}

async function selectReviewProviderLocationUnlocked(
  organizationId: string,
  businessId: string | undefined,
  locationId: string,
  usageNow?: Date,
) {
  const connection = await getRequiredConnection(organizationId, businessId);
  await bndleRequest("social-account/set-channel", {
    method: "POST",
    body: JSON.stringify({
      type: "GOOGLE_BUSINESS",
      teamId: connection.externalProfileId,
      channelId: locationId,
    }),
  });
  if (businessId) {
    await db.transaction(async (tx) => {
      await tx
        .delete(reviewLocationsTable)
        .where(
          and(
            eq(reviewLocationsTable.organizationId, organizationId),
            eq(reviewLocationsTable.businessId, businessId),
          ),
        );
      await tx
        .update(providerConnectionsTable)
        .set({ businessId, updatedAt: new Date() })
        .where(eq(providerConnectionsTable.id, connection.id));
    });
  }
  return syncReviewProviderUnlocked(organizationId, businessId, usageNow);
}

/**
 * Disconnect locally without deleting the provider team or imported reviews.
 * This lets an owner reconnect later without losing their review history.
 * The provider credentials remain isolated to this organization's team and
 * are not used again while the local connection is DISCONNECTED.
 */
export async function disconnectReviewProvider(
  organizationId: string,
  businessId?: string,
) {
  return withProviderOperationLock(organizationId, () =>
    disconnectReviewProviderUnlocked(organizationId, businessId),
  );
}

async function disconnectReviewProviderUnlocked(
  organizationId: string,
  businessId?: string,
) {
  const connection = await getConnection(organizationId, businessId);
  if (connection) {
    await disconnectProviderSocialAccount(
      connection.externalProfileId,
      "GOOGLE_BUSINESS",
    );
    await db
      .update(providerConnectionsTable)
      .set({
        status: "DISCONNECTED",
        lastError: null,
        updatedAt: new Date(),
      })
      .where(eq(providerConnectionsTable.id, connection.id));
  }
  return getReviewDashboard(organizationId, businessId);
}

/**
 * Each connected GOOGLE_BUSINESS social account represents one selected
 * business location (bundle.social requires picking a location during the
 * hosted flow). We mirror that account as a review location row.
 */
async function upsertLocationFromAccount(
  organizationId: string,
  connectionId: string,
  account: JsonRecord,
  businessId?: string,
) {
  const socialAccountId = valueString(account.id);
  if (!socialAccountId) return null;
  const channels = asArray(account.channels);
  const selectedExternalId = valueString(account.externalId);
  const selectedChannel = channels.find(
    (channel) => valueString(channel.id) === selectedExternalId,
  );
  const name =
    valueString(account.displayName) ??
    valueString(account.username) ??
    valueString(selectedChannel?.name) ??
    "Google Business location";

  const [saved] = await db
    .insert(reviewLocationsTable)
    .values({
      organizationId,
      providerConnectionId: connectionId,
      businessId: businessId ?? null,
      externalAccountId: socialAccountId,
      externalLocationId: selectedExternalId ?? socialAccountId,
      name,
      address: valueString(selectedChannel?.address),
      category: null,
      websiteUrl: null,
      isSelected: true,
      updatedAt: new Date(),
    })
    .onConflictDoUpdate({
      target: [
        reviewLocationsTable.providerConnectionId,
        reviewLocationsTable.externalLocationId,
      ],
      set: {
        externalAccountId: socialAccountId,
        name,
        address: valueString(selectedChannel?.address),
        isSelected: true,
        updatedAt: new Date(),
      },
    })
    .returning();
  return saved;
}

/**
 * Review imports are async jobs on bundle.social. Starting one when another
 * is already running returns 409, which simply means "in progress".
 * Returns an error note when the import could not start for other reasons
 * (e.g. the monthly import quota is exhausted) so the sync can still surface
 * already-imported reviews instead of failing outright.
 */
async function requestImport(teamId: string, count: number): Promise<void> {
  await bndleRequest("misc/google-business/reviews/import", {
    method: "POST",
    body: JSON.stringify({ teamId, count }),
  });
}

/**
 * bundle.social rejects the whole import (400) if the requested count
 * exceeds the account's remaining monthly quota — it never clamps for you.
 * Its error text is either "Requested N reviews but only M remaining ...
 * Used: X/Y." (partial quota left) or "... has reached its monthly review
 * import limit of N reviews. Used: N/N ..." (quota fully exhausted). A fixed
 * batch size would silently import zero reviews once quota is below that
 * batch size, so parse the actual remaining count and retry with it.
 */
function parseRemainingQuota(message: string | null): number | null {
  if (!message) return null;
  const partial = message.match(/only (\d+) remaining/i);
  if (partial) return Number(partial[1]);
  if (/reached its monthly review import limit/i.test(message)) return 0;
  return null;
}

async function startReviewImport(
  teamId: string,
  organizationId?: string,
  businessId?: string,
  usageNow = new Date(),
): Promise<string | null> {
  await reconcileStaleSharedReviewImportReservations();
  let businessReservationId: string | null = null;
  let sharedReservationId: string | null = null;
  let providerAttemptId: string | null = null;
  let providerCallMayHaveBeenAccepted = false;
  const reserve = async (requestedAmount: number) => {
    providerAttemptId = randomUUID();
    let allowedAmount = requestedAmount;
    if (organizationId && businessId) {
      const usage = await getBusinessUsageSummary(
        organizationId,
        businessId,
        usageNow,
      );
      const businessAllowance = usage.find(
        (item) => item.metric === "GOOGLE_REVIEW_IMPORTS",
      );
      if (!businessAllowance) {
        throw new Error("Google review import allowance is unavailable.");
      }
      allowedAmount = Math.min(requestedAmount, businessAllowance.remaining);
      if (allowedAmount < 1) {
        throw new BusinessUsageLimitError(
          "GOOGLE_REVIEW_IMPORTS",
          businessAllowance.limit,
          businessAllowance.used + businessAllowance.reserved,
          requestedAmount,
          new Date(businessAllowance.periodEnd),
        );
      }
    }
    const sharedReservation = await reserveSharedReviewImportCapacity({
      amount: allowedAmount,
      now: usageNow,
      providerAttemptId,
    });
    sharedReservationId = sharedReservation.id;
    try {
      if (organizationId && businessId) {
        const businessReservation = await reserveBusinessUsage({
          organizationId,
          businessId,
          metric: "GOOGLE_REVIEW_IMPORTS",
          amount: sharedReservation.amount,
          now: usageNow,
          providerAttemptId,
        });
        businessReservationId = businessReservation.id;
      }
      return sharedReservation.amount;
    } catch (error) {
      await release();
      throw error;
    }
  };
  const complete = async () => {
    if (businessReservationId) {
      await completeBusinessUsageReservation(businessReservationId);
      businessReservationId = null;
    }
    if (sharedReservationId) {
      await completeSharedReviewImportReservation(sharedReservationId);
      sharedReservationId = null;
    }
  };
  const release = async () => {
    const businessIdToRelease = businessReservationId;
    const sharedIdToRelease = sharedReservationId;
    const [businessResult, sharedResult] = await Promise.allSettled([
      businessIdToRelease
        ? releaseBusinessUsageReservation(businessIdToRelease)
        : Promise.resolve(false),
      sharedIdToRelease
        ? releaseSharedReviewImportReservation(sharedIdToRelease)
        : Promise.resolve(false),
    ]);
    if (businessIdToRelease && businessResult.status === "fulfilled") {
      businessReservationId = null;
    }
    if (sharedIdToRelease && sharedResult.status === "fulfilled") {
      sharedReservationId = null;
    }
    if (businessResult.status === "rejected") throw businessResult.reason;
    if (sharedResult.status === "rejected") throw sharedResult.reason;
  };

  let providerAccepted = false;
  const startReservedImport = async (requestedAmount: number) => {
    const amount = await reserve(requestedAmount);
    const attemptId = providerAttemptId;
    if (!attemptId) throw new Error("Review import attempt was not recorded.");
    const started = await markSharedReviewImportAttemptStarted(attemptId);
    if (!started) {
      throw new Error("Review import reservation is no longer pending.");
    }
    providerCallMayHaveBeenAccepted = true;
    try {
      await requestImport(teamId, amount);
    } catch (error) {
      const confirmedRejected =
        error instanceof ReviewProviderError &&
        ((error.upstreamStatus !== null &&
          error.upstreamStatus >= 400 &&
          error.upstreamStatus < 500) ||
          (error.code === "REVIEW_PROVIDER_NOT_CONFIGURED" &&
            error.upstreamStatus === null));
      if (confirmedRejected) {
        const rejected = await markSharedReviewImportAttemptRejected(attemptId);
        if (!rejected) {
          throw new Error(
            "Review import attempt outcome changed unexpectedly.",
          );
        }
        providerCallMayHaveBeenAccepted = false;
        await release();
      }
      throw error;
    }
    // If persistence fails after the provider accepted the job, keep pending
    // reservations in place. Releasing them could let another business
    // overspend capacity already accepted by the shared provider account.
    providerAccepted = true;
    const accepted = await markSharedReviewImportAttemptAccepted(attemptId);
    if (!accepted) {
      throw new Error("Could not persist the accepted review import attempt.");
    }
    await complete();
    providerCallMayHaveBeenAccepted = false;
  };

  try {
    await startReservedImport(IMPORT_BATCH_COUNT);
    return null;
  } catch (error) {
    if (providerAccepted) throw error;
    if (providerCallMayHaveBeenAccepted) {
      logger.warn(
        {
          upstreamStatus:
            error instanceof ReviewProviderError ? error.upstreamStatus : null,
        },
        "Review import outcome is uncertain; keeping its capacity reserved",
      );
      return "The latest review import status could not be confirmed. It may still be running; showing previously imported reviews.";
    }
    if (error instanceof SharedReviewImportLimitError) {
      await release();
      return error.message;
    }
    if (error instanceof ReviewProviderError) {
      if (error.upstreamStatus === 409) {
        await release();
        return null; // already running
      }
      if (error.code === "REVIEW_PROVIDER_NOT_CONFIGURED") throw error;

      if (error.upstreamStatus === 400) {
        const remaining = parseRemainingQuota(error.providerMessage);
        if (remaining && remaining > 0) {
          try {
            await startReservedImport(remaining);
            return null;
          } catch (retryError) {
            if (providerAccepted) throw retryError;
            if (
              retryError instanceof ReviewProviderError &&
              retryError.upstreamStatus === 409
            ) {
              await release();
              return null; // already running
            }
            if (retryError instanceof SharedReviewImportLimitError) {
              await release();
              return retryError.message;
            }
            await release();
            logger.warn(
              { remaining },
              "Review import retry at clamped quota also failed",
            );
          }
        } else if (remaining === 0) {
          await release();
          return "You've used all of this month's review imports. Previously imported reviews are still shown — upgrade on bundle.social or wait for next month to import more.";
        }
      }

      await release();
      logger.warn(
        { upstreamStatus: error.upstreamStatus },
        "Review import could not start; serving previously imported reviews",
      );
      return "New reviews could not be imported right now (import limit or provider issue). Showing previously imported reviews.";
    }
    await release();
    throw error;
  }
}

/** Polls the async import and returns a user-facing note when the import did
 * not finish cleanly, so the sync can surface partial results honestly. */
async function waitForReviewImport(teamId: string): Promise<string | null> {
  const deadline = Date.now() + IMPORT_POLL_TIMEOUT_MS;
  while (Date.now() < deadline) {
    const payload = await bndleRequest(
      "misc/google-business/reviews/import",
      {},
      { teamId },
    );
    const [latest] = asArray(payload.imports);
    const status = latest ? valueString(latest.status) : null;
    if (!status || status === "COMPLETED") return null;
    if (status === "FAILED") {
      return "The latest review import failed at the provider. Showing previously imported reviews — try syncing again later.";
    }
    // RATE_LIMITED imports auto-resume on the provider side.
    if (status === "RATE_LIMITED") {
      return "Google is rate limiting review imports; the import will resume automatically. Showing reviews imported so far.";
    }
    await new Promise((resolve) =>
      setTimeout(resolve, IMPORT_POLL_INTERVAL_MS),
    );
  }
  return "The review import is still running. Sync again in a minute to pick up the newest reviews.";
}

export type SharedReviewImportRecoveryResult = {
  outcome: "RECONCILED" | "AMBIGUOUS" | "NOT_FOUND" | "NOT_ELIGIBLE";
  providerStatus: string | null;
  message: string;
};

/**
 * A missing or non-unique provider job is not evidence that the request was
 * rejected. Only a single provider record whose detail matches the team,
 * requested count, and attempt time can settle an uncertain reservation.
 */
export async function recoverUncertainSharedReviewImport(
  reservationId: string,
): Promise<SharedReviewImportRecoveryResult> {
  const attempts = await listStaleUncertainSharedReviewImportReservations();
  const matchingAttempt = attempts.find((item) => item.id === reservationId);
  if (!matchingAttempt) {
    return {
      outcome: "NOT_ELIGIBLE",
      providerStatus: null,
      message:
        "This reservation is no longer an old uncertain attempt. Refresh the list before checking it again.",
    };
  }

  if (
    matchingAttempt.providerAttemptStatus === "ACCEPTED" ||
    matchingAttempt.providerAttemptStatus === "REJECTED"
  ) {
    const providerAttemptId = matchingAttempt.providerAttemptId;
    if (!providerAttemptId) {
      return {
        outcome: "NOT_ELIGIBLE",
        providerStatus: null,
        message:
          "The confirmed provider result is missing its attempt identifier. Capacity remains reserved.",
      };
    }
    const accepted = matchingAttempt.providerAttemptStatus === "ACCEPTED";
    await settleBusinessUsageReservationsForReviewImportAttempt(
      providerAttemptId,
      accepted ? "SUCCEEDED" : "FAILED",
    );
    const settled = accepted
      ? await completeSharedReviewImportReservation(reservationId)
      : await releaseSharedReviewImportReservation(reservationId);
    return settled
      ? {
          outcome: "RECONCILED",
          providerStatus: accepted ? "ACCEPTED" : "REJECTED",
          message: accepted
            ? "bundle.social previously confirmed acceptance. The reserved capacity has now been counted as used."
            : "bundle.social explicitly rejected the request. The shared capacity reservation has been released.",
        }
      : {
          outcome: "NOT_ELIGIBLE",
          providerStatus: accepted ? "ACCEPTED" : "REJECTED",
          message:
            "The reservation changed while it was being reconciled. Refresh the list to see its current status.",
        };
  }

  const connectionConditions = matchingAttempt.businessId
    ? [
        eq(
          providerConnectionsTable.businessId,
          matchingAttempt.businessId,
        ),
      ]
    : matchingAttempt.organizationId
      ? [
          eq(
            providerConnectionsTable.organizationId,
            matchingAttempt.organizationId,
          ),
          isNull(providerConnectionsTable.businessId),
        ]
      : [];
  if (connectionConditions.length === 0) {
    return {
      outcome: "AMBIGUOUS",
      providerStatus: null,
      message:
        "The original provider team cannot be matched to this reservation. Capacity remains reserved until the request can be identified.",
    };
  }

  const connections = await db
    .select({ teamId: providerConnectionsTable.externalProfileId })
    .from(providerConnectionsTable)
    .where(
      and(
        eq(providerConnectionsTable.provider, "BNDLE"),
        ...connectionConditions,
      ),
    )
    .limit(2);
  if (connections.length !== 1) {
    return {
      outcome: "AMBIGUOUS",
      providerStatus: null,
      message:
        "The original provider team cannot be identified uniquely. Capacity remains reserved until the request can be matched.",
    };
  }

  const teamId = connections[0]!.teamId;
  const listing = await bndleRequest("misc/google-business/reviews/import", {}, {
    teamId,
  });
  const imports = asArray(listing.imports);
  const attemptEvidence = {
    teamId,
    requestedCount: matchingAttempt.amount,
    attemptedAt: matchingAttempt.attemptedAt,
  };
  const assessment = assessReviewImportHistory(imports, attemptEvidence);
  if (assessment.outcome !== "UNIQUE") {
    return {
      outcome: "AMBIGUOUS",
      providerStatus: null,
      message:
        "bundle.social did not return one unique import record matching this team's requested amount and start time. Capacity remains reserved; a missing or duplicate record does not prove rejection.",
    };
  }

  const importId = getReviewImportId(assessment.candidates[0]!);
  if (!importId) {
    return {
      outcome: "AMBIGUOUS",
      providerStatus: null,
      message:
        "bundle.social did not provide an import ID that can be verified. Capacity remains reserved.",
    };
  }

  const details = await bndleRequest(
    `misc/google-business/reviews/import/${encodeURIComponent(importId)}`,
  );
  const providerStatus = valueString(details.status);
  if (!reviewImportDetailsMatch(details, importId, attemptEvidence)) {
    return {
      outcome: "AMBIGUOUS",
      providerStatus,
      message:
        "The provider import details do not uniquely confirm this team's requested amount and start time. Capacity remains reserved.",
    };
  }

  const settled = await completeSharedReviewImportReservationWithEvidence(
    reservationId,
  );
  return settled
    ? {
        outcome: "RECONCILED",
        providerStatus,
        message:
          "bundle.social confirmed this import was accepted. Its reserved capacity has been counted as used.",
      }
    : {
        outcome: "NOT_ELIGIBLE",
        providerStatus,
        message:
          "The reservation changed while it was being checked. Refresh the list to see its current status.",
      };
}

async function fetchAllReviews(
  teamId: string,
): Promise<{ reviews: JsonRecord[]; remainingCapacity: number | null }> {
  const reviews: JsonRecord[] = [];
  let remainingCapacity: number | null = null;
  let offset = 0;
  for (;;) {
    const payload = await bndleRequest(
      "misc/google-business/reviews",
      {},
      { teamId, limit: REVIEW_PAGE_SIZE, offset },
    );
    const page = asArray(payload.reviews);
    reviews.push(...page);
    // Reflects the account's remaining monthly import quota as of this
    // request; every page carries the same (current) value.
    remainingCapacity = valueNumber(payload.remainingCapacity);
    const total = valueNumber(payload.total) ?? reviews.length;
    offset += page.length;
    if (page.length === 0 || offset >= total || offset >= MAX_SYNCED_REVIEWS) {
      return { reviews, remainingCapacity };
    }
  }
}

async function upsertManagedReview(
  organizationId: string,
  locationId: string,
  raw: JsonRecord,
) {
  const externalReviewId = valueString(raw.id);
  if (!externalReviewId) return;
  const reviewerName = valueString(raw.reviewerDisplayName);
  const rating = starRatingToNumber(raw.starRating);
  const comment = valueString(raw.comment) ?? "";
  const replyText = valueString(raw.reviewReplyComment);
  const sensitiveReason = reviewSensitivity(rating, comment);
  const values = {
    providerResourceName: valueString(raw.externalReviewId),
    reviewerName: reviewerName ?? "Google reviewer",
    reviewerPhotoUrl: valueString(raw.reviewerProfilePhotoUrl),
    isAnonymous: !reviewerName,
    rating,
    comment,
    reviewCreatedAt: asDate(raw.createTime),
    reviewUpdatedAt: asDate(raw.updateTime),
    replyText,
    replyUpdatedAt: asDate(raw.reviewReplyUpdatedAt),
    requiresApproval: true,
    sensitiveReason,
    updatedAt: new Date(),
  };
  await db
    .insert(managedReviewsTable)
    .values({
      organizationId,
      reviewLocationId: locationId,
      externalReviewId,
      responseStatus: replyText ? "PUBLISHED" : "PENDING",
      ...values,
    })
    .onConflictDoUpdate({
      target: [
        managedReviewsTable.reviewLocationId,
        managedReviewsTable.externalReviewId,
      ],
      set: {
        ...values,
        // Keep locally drafted replies intact when the provider has no
        // published reply yet; otherwise reflect the provider state.
        responseStatus: replyText
          ? sql`'PUBLISHED'::review_response_status`
          : sql`CASE WHEN ${managedReviewsTable.responseStatus} = 'DRAFT' THEN 'DRAFT'::review_response_status ELSE 'PENDING'::review_response_status END`,
      },
    });
}

export async function syncReviewProvider(
  organizationId: string,
  usageNow?: Date,
) {
  return withProviderOperationLock(organizationId, () =>
    syncReviewProviderUnlocked(organizationId, undefined, usageNow),
  );
}

export async function syncReviewProviderForBusiness(
  organizationId: string,
  businessId: string,
  usageNow?: Date,
) {
  return withProviderOperationLock(organizationId, () =>
    syncReviewProviderUnlocked(organizationId, businessId, usageNow),
  );
}

async function syncReviewProviderUnlocked(
  organizationId: string,
  businessId?: string,
  usageNow?: Date,
) {
  const connection = await getRequiredConnection(organizationId, businessId);
  const teamId = connection.externalProfileId;
  const syncStartedAt = new Date();

  try {
    const team = await bndleRequest(`team/${encodeURIComponent(teamId)}`);
    const googleAccounts = asArray(team.socialAccounts).filter(
      (account) => valueString(account.type) === "GOOGLE_BUSINESS",
    );

    if (googleAccounts.length === 0) {
      const [updatedConnection] = await db
        .update(providerConnectionsTable)
        .set({ status: "PENDING", lastError: null, updatedAt: new Date() })
        .where(
          and(
            eq(providerConnectionsTable.id, connection.id),
            ne(providerConnectionsTable.status, "DISCONNECTED"),
            lte(providerConnectionsTable.updatedAt, syncStartedAt),
          ),
        )
        .returning({ id: providerConnectionsTable.id });
      if (!updatedConnection) {
        logger.info(
          { organizationId, connectionId: connection.id },
          "Skipped stale review provider sync status update",
        );
      }
      return getReviewDashboard(organizationId, businessId);
    }

    const locationsByAccountId = new Map<
      string,
      typeof reviewLocationsTable.$inferSelect
    >();
    for (const account of googleAccounts) {
      const saved = await upsertLocationFromAccount(
        organizationId,
        connection.id,
        account,
        businessId,
      );
      if (saved) locationsByAccountId.set(saved.externalAccountId, saved);
    }

    const importNote =
      (await startReviewImport(teamId, organizationId, businessId, usageNow)) ??
      (await waitForReviewImport(teamId));

    const { reviews: rawReviews, remainingCapacity } =
      await fetchAllReviews(teamId);
    for (const raw of rawReviews) {
      const socialAccountId = valueString(raw.socialAccountId);
      const location = socialAccountId
        ? locationsByAccountId.get(socialAccountId)
        : undefined;
      if (!location) continue;
      await upsertManagedReview(organizationId, location.id, raw);
    }

    const [updatedConnection] = await db
      .update(providerConnectionsTable)
      .set({
        status: "CONNECTED",
        lastSyncedAt: new Date(),
        lastError: importNote,
        remainingImportCapacity: remainingCapacity,
        updatedAt: new Date(),
      })
      .where(
        and(
          eq(providerConnectionsTable.id, connection.id),
          ne(providerConnectionsTable.status, "DISCONNECTED"),
          lte(providerConnectionsTable.updatedAt, syncStartedAt),
        ),
      )
      .returning({ id: providerConnectionsTable.id });
    if (!updatedConnection) {
      logger.info(
        { organizationId, connectionId: connection.id },
        "Skipped stale review provider sync completion update",
      );
    }
  } catch (error) {
    if (
      error instanceof ReviewProviderError &&
      error.code === "REVIEW_PROVIDER_NOT_CONFIGURED"
    ) {
      // A missing server-side API key is a deployment problem, not a broken
      // provider connection — leave the owner's connection status untouched.
      throw error;
    }
    const message =
      error instanceof ReviewProviderError
        ? error.message
        : "Review synchronization failed. Please try again.";
    try {
      const [updatedConnection] = await db
        .update(providerConnectionsTable)
        .set({ status: "ERROR", lastError: message, updatedAt: new Date() })
        .where(
          and(
            eq(providerConnectionsTable.id, connection.id),
            ne(providerConnectionsTable.status, "DISCONNECTED"),
            lte(providerConnectionsTable.updatedAt, syncStartedAt),
          ),
        )
        .returning({ id: providerConnectionsTable.id });
      if (!updatedConnection) {
        logger.info(
          { organizationId, connectionId: connection.id },
          "Skipped stale review provider sync failure update",
        );
      }
    } catch (connectionUpdateError) {
      logger.error(
        {
          err: connectionUpdateError,
          organizationId,
          connectionId: connection.id,
        },
        "Could not record review provider sync failure",
      );
    }
    throw error;
  }

  return getReviewDashboard(organizationId, businessId);
}

export async function getReviewDashboard(
  organizationId: string,
  businessId?: string,
) {
  const connection = await getConnection(organizationId, businessId);
  const businessConditions = businessId
    ? [eq(reviewLocationsTable.businessId, businessId)]
    : [];
  const reviewBusinessConditions = businessId
    ? [eq(reviewLocationsTable.businessId, businessId)]
    : [];
  const locations = await db
    .select()
    .from(reviewLocationsTable)
    .where(and(
      eq(reviewLocationsTable.organizationId, organizationId),
      ...businessConditions,
    ))
    .orderBy(desc(reviewLocationsTable.isSelected), reviewLocationsTable.name);
  const [counts] = await db
    .select({
      total: count(),
    })
    .from(managedReviewsTable)
    .innerJoin(
      reviewLocationsTable,
      eq(managedReviewsTable.reviewLocationId, reviewLocationsTable.id),
    )
    .where(and(
      eq(managedReviewsTable.organizationId, organizationId),
      ...reviewBusinessConditions,
    ));
  const [needsReply] = await db
    .select({ total: count() })
    .from(managedReviewsTable)
    .innerJoin(
      reviewLocationsTable,
      eq(managedReviewsTable.reviewLocationId, reviewLocationsTable.id),
    )
    .where(
      and(
        eq(managedReviewsTable.organizationId, organizationId),
        eq(managedReviewsTable.responseStatus, "PENDING"),
        ...reviewBusinessConditions,
      ),
    );
  const [published] = await db
    .select({ total: count() })
    .from(managedReviewsTable)
    .innerJoin(
      reviewLocationsTable,
      eq(managedReviewsTable.reviewLocationId, reviewLocationsTable.id),
    )
    .where(
      and(
        eq(managedReviewsTable.organizationId, organizationId),
        eq(managedReviewsTable.responseStatus, "PUBLISHED"),
        ...reviewBusinessConditions,
      ),
    );
  return {
    connection: connectionResult(connection),
    locations: locations.map(toLocationPayload),
    summary: {
      totalReviews: counts?.total ?? 0,
      needsReply: needsReply?.total ?? 0,
      replied: published?.total ?? 0,
    },
    usage: businessId
      ? await getBusinessUsageSummary(organizationId, businessId)
      : [],
    usageHistory: businessId
      ? await getBusinessUsageHistory(organizationId, businessId)
      : [],
    usageBilling: businessId
      ? await getBusinessUsageBilling(organizationId, businessId)
      : {
          quotedMonthlyBaseAmountCents: null,
          currency: "USD",
          highestMultiplier: 1,
          manualInvoiceTotalCents: null,
          categories: [],
        },
  };
}

export async function listManagedReviews(
  organizationId: string,
  filters: {
    businessId?: string;
    locationId?: string;
    rating?: number;
    responseStatus?: "PENDING" | "DRAFT" | "PUBLISHED";
    search?: string;
  },
) {
  const conditions = [eq(managedReviewsTable.organizationId, organizationId)];
  if (filters.businessId) {
    conditions.push(
      eq(reviewLocationsTable.businessId, filters.businessId) as never,
    );
  }
  if (filters.locationId) {
    conditions.push(
      eq(managedReviewsTable.reviewLocationId, filters.locationId),
    );
  }
  if (filters.rating)
    conditions.push(eq(managedReviewsTable.rating, filters.rating));
  if (filters.responseStatus) {
    conditions.push(
      eq(managedReviewsTable.responseStatus, filters.responseStatus),
    );
  }
  if (filters.search?.trim()) {
    const pattern = `%${filters.search.trim()}%`;
    conditions.push(
      or(
        ilike(managedReviewsTable.reviewerName, pattern),
        ilike(managedReviewsTable.comment, pattern),
      )!,
    );
  }
  const rows = await db
    .select({
      review: managedReviewsTable,
      locationName: reviewLocationsTable.name,
    })
    .from(managedReviewsTable)
    .innerJoin(
      reviewLocationsTable,
      eq(managedReviewsTable.reviewLocationId, reviewLocationsTable.id),
    )
    .where(and(...conditions))
    .orderBy(
      desc(managedReviewsTable.reviewUpdatedAt),
      desc(managedReviewsTable.createdAt),
    );
  return {
    reviews: rows.map(({ review, locationName }) =>
      toReviewPayload(review, locationName),
    ),
  };
}

async function findReview(organizationId: string, managedReviewId: string) {
  const [row] = await db
    .select({
      review: managedReviewsTable,
      location: reviewLocationsTable,
    })
    .from(managedReviewsTable)
    .innerJoin(
      reviewLocationsTable,
      eq(managedReviewsTable.reviewLocationId, reviewLocationsTable.id),
    )
    .where(
      and(
        eq(managedReviewsTable.id, managedReviewId),
        eq(managedReviewsTable.organizationId, organizationId),
      ),
    )
    .limit(1);
  if (!row) throw new ManagedReviewNotFoundError();
  return row;
}

export async function generateManagedReviewDraft(
  organizationId: string,
  actorUserId: string,
  managedReviewId: string,
) {
  const { review, location } = await findReview(
    organizationId,
    managedReviewId,
  );
  const reservation = location.businessId
    ? await reserveBusinessUsage({
        organizationId,
        businessId: location.businessId,
        metric: "AI_REVIEW_REPLIES",
      })
    : null;
  try {
    const draftReplyText = await generateReviewReplyDraft({
      businessName: location.name,
      reviewerName: review.reviewerName,
      rating: review.rating,
      reviewText: review.comment,
      organizationId,
    });
    const sensitiveReason = reviewSensitivity(review.rating, review.comment);
    const [updated] = await db
      .update(managedReviewsTable)
      .set({
        draftReplyText,
        draftGeneratedAt: new Date(),
        responseStatus: "DRAFT",
        requiresApproval: true,
        sensitiveReason,
        updatedAt: new Date(),
      })
      .where(eq(managedReviewsTable.id, review.id))
      .returning();
    await recordAudit(organizationId, review.id, actorUserId, "DRAFT_GENERATED", {
      rating: review.rating,
      requiresApproval: true,
    });
    if (reservation) await completeBusinessUsageReservation(reservation.id);
    return { review: toReviewPayload(updated, location.name) };
  } catch (error) {
    if (reservation) await releaseBusinessUsageReservation(reservation.id);
    throw error;
  }
}

export async function publishManagedReviewReply(
  organizationId: string,
  actorUserId: string,
  managedReviewId: string,
  comment: string,
) {
  const { review, location } = await findReview(
    organizationId,
    managedReviewId,
  );
  const connection = await getRequiredConnection(organizationId);
  const trimmed = comment.trim();
  if (!trimmed) {
    throw new ReviewProviderError(
      "A reply cannot be empty.",
      400,
      "INVALID_REPLY",
    );
  }
  if (trimmed.length > 4096) {
    throw new ReviewProviderError(
      "Replies must be 4096 characters or fewer.",
      400,
      "INVALID_REPLY",
    );
  }

  // Provider updates are PUT semantics: replaying the same reply after an
  // interrupted response is safe because bundle.social overwrites it.
  if (review.responseStatus !== "PUBLISHED" || review.replyText !== trimmed) {
    await bndleRequest(
      `misc/google-business/reviews/${encodeURIComponent(review.externalReviewId)}/reply`,
      {
        method: "PUT",
        body: JSON.stringify({
          teamId: connection.externalProfileId,
          comment: trimmed,
        }),
      },
    );
  }

  const now = new Date();
  const [updated] = await db
    .update(managedReviewsTable)
    .set({
      replyText: trimmed,
      replyUpdatedAt: now,
      draftReplyText: null,
      draftGeneratedAt: null,
      responseStatus: "PUBLISHED",
      requiresApproval: true,
      updatedAt: now,
    })
    .where(eq(managedReviewsTable.id, review.id))
    .returning();
  await recordAudit(organizationId, review.id, actorUserId, "REPLY_PUBLISHED", {
    provider: "BNDLE",
    rating: review.rating,
  });
  return { review: toReviewPayload(updated, location.name) };
}

export async function deleteManagedReviewReply(
  organizationId: string,
  actorUserId: string,
  managedReviewId: string,
) {
  const { review, location } = await findReview(
    organizationId,
    managedReviewId,
  );
  if (review.replyText) {
    const connection = await getRequiredConnection(organizationId);
    await bndleRequest(
      `misc/google-business/reviews/${encodeURIComponent(review.externalReviewId)}/reply`,
      {
        method: "DELETE",
        body: JSON.stringify({ teamId: connection.externalProfileId }),
      },
    );
  }
  const [updated] = await db
    .update(managedReviewsTable)
    .set({
      replyText: null,
      replyUpdatedAt: null,
      responseStatus: "PENDING",
      updatedAt: new Date(),
    })
    .where(eq(managedReviewsTable.id, review.id))
    .returning();
  await recordAudit(organizationId, review.id, actorUserId, "REPLY_DELETED", {
    provider: "BNDLE",
  });
  return { review: toReviewPayload(updated, location.name) };
}
