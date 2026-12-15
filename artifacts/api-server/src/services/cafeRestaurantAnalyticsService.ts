import { and, eq, gte, isNull, lt, lte, sql } from "drizzle-orm";
import {
  businessesTable,
  cafeRestaurantAnalyticsDailyTable,
  cafeRestaurantAnalyticsSettingsTable,
  cafeRestaurantGameSettingsTable,
  cafeRestaurantMenuSettingsTable,
  cafeRestaurantOfferSettingsTable,
  cafeRestaurantProfilesTable,
  cafeRestaurantReviewSettingsTable,
  cafeRestaurantWifiSettingsTable,
  db,
  organizationsTable,
  type CafeAnalyticsDimensionKey,
  type CafeAnalyticsEnabledInterval,
  type CafeAnalyticsEventType,
} from "@workspace/db";
import { logger } from "../lib/logger";
import {
  CafeForbiddenError,
  CafeInvalidInputError,
  getCafeProfileAccess,
} from "./cafeRestaurantService";
import {
  assertCafeAnalyticsSchemaReady,
  isCafeAnalyticsSchemaReady,
} from "./cafeRestaurantAnalyticsSchemaReadiness";

export const CAFE_ANALYTICS_MAX_RETENTION_DAYS = 365;
export const CAFE_ANALYTICS_MAX_RANGE_DAYS = 90;
export const CAFE_ANALYTICS_DEFAULT_RANGE_DAYS = 7;
const DEFAULT_TIME_ZONE = "Asia/Kolkata";
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

const FEATURE_DIMENSIONS = new Set<CafeAnalyticsDimensionKey>([
  "menu",
  "surprise_me",
  "wifi",
  "games",
  "google_reviews",
  "offers",
]);

const GAME_DIMENSIONS = new Set<CafeAnalyticsDimensionKey>([
  "tic_tac_toe",
  "memory_match",
]);

type ServerAuthoritativeAnalyticsEvent =
  | "surprise_result"
  | "review_draft_generated";

const FEATURE_META: Array<{
  feature: "menu" | "surprise_me" | "wifi" | "games" | "google_reviews" | "offers";
  profileKey: "menu" | "surpriseMe" | "wifi" | "games" | "googleReviews" | "offers";
  label: string;
}> = [
  { feature: "menu", profileKey: "menu", label: "Menu" },
  { feature: "surprise_me", profileKey: "surpriseMe", label: "Surprise Me" },
  { feature: "wifi", profileKey: "wifi", label: "Wi-Fi" },
  { feature: "games", profileKey: "games", label: "Games" },
  { feature: "google_reviews", profileKey: "googleReviews", label: "Google Reviews" },
  { feature: "offers", profileKey: "offers", label: "Offers & Discounts" },
];

export function resolveSafeTimeZone(raw: string | null | undefined): string {
  const candidate = raw?.trim() || DEFAULT_TIME_ZONE;
  try {
    new Intl.DateTimeFormat("en-CA", { timeZone: candidate }).format(new Date());
    return candidate;
  } catch {
    return DEFAULT_TIME_ZONE;
  }
}

export function formatLocalDate(date: Date, timeZone: string): string {
  const tz = resolveSafeTimeZone(timeZone);
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: tz,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(date);
  const year = parts.find((part) => part.type === "year")?.value ?? "1970";
  const month = parts.find((part) => part.type === "month")?.value ?? "01";
  const day = parts.find((part) => part.type === "day")?.value ?? "01";
  return `${year}-${month}-${day}`;
}

export function shiftLocalDate(localDate: string, deltaDays: number): string {
  const [y, m, d] = localDate.split("-").map(Number);
  const utc = new Date(Date.UTC(y, m - 1, d + deltaDays));
  const year = utc.getUTCFullYear();
  const month = String(utc.getUTCMonth() + 1).padStart(2, "0");
  const day = String(utc.getUTCDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

export function enumerateLocalDates(startDate: string, endDate: string): string[] {
  const dates: string[] = [];
  let cursor = startDate;
  while (cursor <= endDate && dates.length <= CAFE_ANALYTICS_MAX_RANGE_DAYS + 1) {
    dates.push(cursor);
    cursor = shiftLocalDate(cursor, 1);
  }
  return dates;
}

function tzOffsetMs(instant: Date, timeZone: string): number {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone,
    hour12: false,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  }).formatToParts(instant);
  const get = (type: string) => Number(parts.find((part) => part.type === type)?.value ?? 0);
  const hour = get("hour") === 24 ? 0 : get("hour");
  const asUtc = Date.UTC(get("year"), get("month") - 1, get("day"), hour, get("minute"), get("second"));
  return asUtc - instant.getTime();
}

function localMidnightUtc(localDate: string, timeZone: string): Date {
  const tz = resolveSafeTimeZone(timeZone);
  const [y, m, d] = localDate.split("-").map(Number);
  const guess = new Date(Date.UTC(y, m - 1, d, 0, 0, 0));
  const firstOffset = tzOffsetMs(guess, tz);
  const adjusted = new Date(guess.getTime() - firstOffset);
  const secondOffset = tzOffsetMs(adjusted, tz);
  return new Date(guess.getTime() - secondOffset);
}

export function localDateBoundsUtc(localDate: string, timeZone: string): { startUtc: Date; endUtc: Date } {
  const startUtc = localMidnightUtc(localDate, timeZone);
  const endUtc = localMidnightUtc(shiftLocalDate(localDate, 1), timeZone);
  return { startUtc, endUtc };
}

export function validateAnalyticsEventInput(
  eventType: CafeAnalyticsEventType,
  dimension: string | null | undefined,
): CafeAnalyticsDimensionKey {
  const normalized = (dimension ?? "") as CafeAnalyticsDimensionKey;
  if (eventType === "feature_open") {
    if (!FEATURE_DIMENSIONS.has(normalized)) {
      throw new CafeInvalidInputError("feature_open requires a valid Cafe utility dimension.");
    }
    return normalized;
  }
  if (eventType === "game_start" || eventType === "game_complete") {
    if (!GAME_DIMENSIONS.has(normalized)) {
      throw new CafeInvalidInputError(`${eventType} requires a valid Cafe game dimension.`);
    }
    return normalized;
  }
  if (normalized !== "") {
    throw new CafeInvalidInputError(`${eventType} does not accept a dimension.`);
  }
  return "";
}

function hasPublishedFeature(
  profile: typeof cafeRestaurantProfilesTable.$inferSelect,
  key: "menu" | "surpriseMe" | "wifi" | "games" | "googleReviews" | "offers",
): boolean {
  const snapshot = profile.publishedSnapshot;
  if (!snapshot || typeof snapshot !== "object") return false;
  const features = snapshot.features;
  return Boolean(
    features &&
      typeof features === "object" &&
      !Array.isArray(features) &&
      (features as Record<string, unknown>)[key] === true,
  );
}

function parseIntervals(raw: unknown): CafeAnalyticsEnabledInterval[] {
  if (!Array.isArray(raw)) return [];
  const valid: CafeAnalyticsEnabledInterval[] = [];
  for (const item of raw) {
    if (!item || typeof item !== "object") continue;
    const startedAt = typeof (item as { startedAt?: unknown }).startedAt === "string"
      ? (item as { startedAt: string }).startedAt
      : null;
    const endedAtRaw = (item as { endedAt?: unknown }).endedAt;
    const endedAt = typeof endedAtRaw === "string" ? endedAtRaw : null;
    if (!startedAt || Number.isNaN(Date.parse(startedAt))) continue;
    if (endedAt !== null && Number.isNaN(Date.parse(endedAt))) continue;
    valid.push({ startedAt, endedAt });
  }
  return valid;
}

/**
 * Earliest local date whose aggregate rows are retained. Rows dated before it
 * are deleted by pruneExpiredCafeAnalytics, so the dashboard must never report
 * those dates as collected.
 */
export function analyticsRetentionCutoffDate(now: Date): string {
  return shiftLocalDate(formatLocalDate(now, "UTC"), -CAFE_ANALYTICS_MAX_RETENTION_DAYS);
}

/**
 * Interval history is kept slightly longer than the row retention window so a
 * retained date at the boundary (in any Cafe time zone) keeps the interval
 * that covered it.
 */
const INTERVAL_RETENTION_MARGIN_DAYS = 2;

export function trimExpiredIntervals(
  intervals: CafeAnalyticsEnabledInterval[],
  now: Date,
  retentionDays = CAFE_ANALYTICS_MAX_RETENTION_DAYS,
): CafeAnalyticsEnabledInterval[] {
  const cutoffMs =
    now.getTime() - (retentionDays + INTERVAL_RETENTION_MARGIN_DAYS) * 24 * 60 * 60 * 1000;
  return intervals.filter((interval) => {
    if (interval.endedAt === null) return true;
    return Date.parse(interval.endedAt) >= cutoffMs;
  });
}

export function classifyDayCoverage(
  localDate: string,
  timeZone: string,
  intervals: CafeAnalyticsEnabledInterval[],
  hasRecordedEvents: boolean,
  now: Date,
): "FULL" | "PARTIAL" | "UNCOVERED" {
  const { startUtc, endUtc } = localDateBoundsUtc(localDate, timeZone);
  const startMs = startUtc.getTime();
  const endMs = endUtc.getTime();
  const nowMs = now.getTime();

  if (startMs > nowMs) {
    return hasRecordedEvents ? "PARTIAL" : "UNCOVERED";
  }

  let hasAnyOverlap = false;
  let coversWholePastDay = false;

  for (const interval of intervals) {
    const intStart = Date.parse(interval.startedAt);
    const intEnd = interval.endedAt ? Date.parse(interval.endedAt) : nowMs;
    if (!Number.isFinite(intStart) || !Number.isFinite(intEnd) || intEnd < intStart) continue;

    if (endMs <= nowMs && intStart <= startMs && intEnd >= endMs) {
      coversWholePastDay = true;
      break;
    }

    const effectiveEnd = Math.min(endMs, nowMs);
    if (intStart < effectiveEnd && intEnd > startMs) {
      hasAnyOverlap = true;
    }
  }

  if (coversWholePastDay) return "FULL";
  if (hasAnyOverlap || hasRecordedEvents) return "PARTIAL";
  return "UNCOVERED";
}

function assertCanManage(access: Awaited<ReturnType<typeof getCafeProfileAccess>>) {
  if (!access.isOwner && access.permission !== "MANAGE") {
    throw new CafeForbiddenError("Cafe manager permission is required.");
  }
}

export async function updateCafeAnalyticsSettings(
  profileId: string,
  enabled: boolean,
  user: Parameters<typeof getCafeProfileAccess>[1],
  now = new Date(),
) {
  await assertCafeAnalyticsSchemaReady();
  const access = await getCafeProfileAccess(profileId, user);
  assertCanManage(access);

  const [existing] = await db
    .select()
    .from(cafeRestaurantAnalyticsSettingsTable)
    .where(eq(cafeRestaurantAnalyticsSettingsTable.profileId, profileId))
    .limit(1);

  let intervals = trimExpiredIntervals(parseIntervals(existing?.enabledIntervals), now);
  const currentlyEnabled = existing?.enabled ?? false;
  const nowIso = now.toISOString();

  if (enabled && !currentlyEnabled) {
    // Close any stray open interval defensively before opening a new one.
    intervals = intervals.map((item) =>
      item.endedAt === null ? { ...item, endedAt: nowIso } : item,
    );
    intervals.push({ startedAt: nowIso, endedAt: null });
  } else if (!enabled && currentlyEnabled) {
    intervals = intervals.map((item) =>
      item.endedAt === null ? { ...item, endedAt: nowIso } : item,
    );
  }

  const [saved] = await db
    .insert(cafeRestaurantAnalyticsSettingsTable)
    .values({
      profileId,
      enabled,
      retentionDays: CAFE_ANALYTICS_MAX_RETENTION_DAYS,
      enabledIntervals: intervals,
      updatedAt: now,
    })
    .onConflictDoUpdate({
      target: cafeRestaurantAnalyticsSettingsTable.profileId,
      set: {
        enabled,
        enabledIntervals: intervals,
        updatedAt: now,
      },
    })
    .returning();

  return {
    profileId,
    enabled: saved.enabled,
    retentionDays: saved.retentionDays,
    updatedAt: saved.updatedAt.toISOString(),
  };
}

export async function recordPublicCafeAnalyticsEvent(
  slug: string,
  input: { eventType: CafeAnalyticsEventType; dimension?: string | null },
  now = new Date(),
): Promise<{ accepted: boolean }> {
  const dimensionKey = validateAnalyticsEventInput(input.eventType, input.dimension);

  if (!(await isCafeAnalyticsSchemaReady())) {
    return { accepted: false };
  }

  const [row] = await db
    .select({
      profile: cafeRestaurantProfilesTable,
      analyticsEnabled: cafeRestaurantAnalyticsSettingsTable.enabled,
      timeZone: cafeRestaurantMenuSettingsTable.timeZone,
    })
    .from(cafeRestaurantProfilesTable)
    .innerJoin(
      businessesTable,
      eq(businessesTable.id, cafeRestaurantProfilesTable.businessId),
    )
    .innerJoin(
      organizationsTable,
      eq(organizationsTable.id, cafeRestaurantProfilesTable.organizationId),
    )
    .leftJoin(
      cafeRestaurantAnalyticsSettingsTable,
      eq(cafeRestaurantAnalyticsSettingsTable.profileId, cafeRestaurantProfilesTable.id),
    )
    .leftJoin(
      cafeRestaurantMenuSettingsTable,
      eq(cafeRestaurantMenuSettingsTable.profileId, cafeRestaurantProfilesTable.id),
    )
    .where(
      and(
        eq(cafeRestaurantProfilesTable.slug, slug),
        eq(cafeRestaurantProfilesTable.status, "PUBLISHED"),
        eq(businessesTable.status, "ACTIVE"),
        isNull(businessesTable.archivedAt),
        isNull(businessesTable.deletedAt),
        eq(organizationsTable.status, "ACTIVE"),
      ),
    )
    .limit(1);

  if (!row?.profile.publishedSnapshot || !row.analyticsEnabled) {
    return { accepted: false };
  }

  const profile = row.profile;
  const eventAllowed = await isEventEnabledForProfile(profile, input.eventType, dimensionKey);
  if (!eventAllowed) {
    return { accepted: false };
  }

  const localDate = formatLocalDate(now, resolveSafeTimeZone(row.timeZone));
  await db
    .insert(cafeRestaurantAnalyticsDailyTable)
    .values({
      profileId: profile.id,
      localDate,
      eventType: input.eventType,
      dimensionKey,
      eventCount: 1,
      updatedAt: now,
    })
    .onConflictDoUpdate({
      target: [
        cafeRestaurantAnalyticsDailyTable.profileId,
        cafeRestaurantAnalyticsDailyTable.localDate,
        cafeRestaurantAnalyticsDailyTable.eventType,
        cafeRestaurantAnalyticsDailyTable.dimensionKey,
      ],
      set: {
        eventCount: sql`${cafeRestaurantAnalyticsDailyTable.eventCount} + 1`,
        updatedAt: now,
      },
    });

  return { accepted: true };
}

async function isEventEnabledForProfile(
  profile: typeof cafeRestaurantProfilesTable.$inferSelect,
  eventType: CafeAnalyticsEventType,
  dimensionKey: CafeAnalyticsDimensionKey,
): Promise<boolean> {
  if (eventType === "cafe_open") return true;
  if (eventType === "menu_item_view") return hasPublishedFeature(profile, "menu");
  if (eventType === "surprise_result") return hasPublishedFeature(profile, "surpriseMe");

  if (eventType === "feature_open") {
    if (dimensionKey === "menu") return hasPublishedFeature(profile, "menu");
    if (dimensionKey === "surprise_me") return hasPublishedFeature(profile, "surpriseMe");
    if (dimensionKey === "wifi") {
      if (!hasPublishedFeature(profile, "wifi")) return false;
      const [wifi] = await db
        .select({ enabled: cafeRestaurantWifiSettingsTable.enabled })
        .from(cafeRestaurantWifiSettingsTable)
        .where(eq(cafeRestaurantWifiSettingsTable.profileId, profile.id))
        .limit(1);
      return Boolean(wifi?.enabled);
    }
    if (dimensionKey === "games") {
      if (!hasPublishedFeature(profile, "games")) return false;
      const [games] = await db
        .select()
        .from(cafeRestaurantGameSettingsTable)
        .where(eq(cafeRestaurantGameSettingsTable.profileId, profile.id))
        .limit(1);
      return Boolean(games?.ticTacToeEnabled || games?.memoryMatchEnabled);
    }
    if (dimensionKey === "google_reviews") {
      if (!hasPublishedFeature(profile, "googleReviews")) return false;
      const [reviews] = await db
        .select({ enabled: cafeRestaurantReviewSettingsTable.enabled })
        .from(cafeRestaurantReviewSettingsTable)
        .where(eq(cafeRestaurantReviewSettingsTable.profileId, profile.id))
        .limit(1);
      return Boolean(reviews?.enabled);
    }
    if (dimensionKey === "offers") {
      if (!hasPublishedFeature(profile, "offers")) return false;
      const [offers] = await db
        .select({ enabled: cafeRestaurantOfferSettingsTable.enabled })
        .from(cafeRestaurantOfferSettingsTable)
        .where(eq(cafeRestaurantOfferSettingsTable.profileId, profile.id))
        .limit(1);
      return Boolean(offers?.enabled);
    }
    return false;
  }

  if (eventType === "wifi_copy") {
    if (!hasPublishedFeature(profile, "wifi")) return false;
    const [wifi] = await db
      .select({ enabled: cafeRestaurantWifiSettingsTable.enabled })
      .from(cafeRestaurantWifiSettingsTable)
      .where(eq(cafeRestaurantWifiSettingsTable.profileId, profile.id))
      .limit(1);
    return Boolean(wifi?.enabled);
  }

  if (eventType === "game_start" || eventType === "game_complete") {
    if (!hasPublishedFeature(profile, "games")) return false;
    const [games] = await db
      .select()
      .from(cafeRestaurantGameSettingsTable)
      .where(eq(cafeRestaurantGameSettingsTable.profileId, profile.id))
      .limit(1);
    if (dimensionKey === "tic_tac_toe") return Boolean(games?.ticTacToeEnabled);
    if (dimensionKey === "memory_match") return Boolean(games?.memoryMatchEnabled);
    return false;
  }

  if (
    eventType === "review_draft_generated" ||
    eventType === "review_draft_copy" ||
    eventType === "google_review_click"
  ) {
    if (!hasPublishedFeature(profile, "googleReviews")) return false;
    const [reviews] = await db
      .select({ enabled: cafeRestaurantReviewSettingsTable.enabled })
      .from(cafeRestaurantReviewSettingsTable)
      .where(eq(cafeRestaurantReviewSettingsTable.profileId, profile.id))
      .limit(1);
    return Boolean(reviews?.enabled);
  }

  if (eventType === "offer_detail_view") {
    if (!hasPublishedFeature(profile, "offers")) return false;
    const [offers] = await db
      .select({ enabled: cafeRestaurantOfferSettingsTable.enabled })
      .from(cafeRestaurantOfferSettingsTable)
      .where(eq(cafeRestaurantOfferSettingsTable.profileId, profile.id))
      .limit(1);
    return Boolean(offers?.enabled);
  }

  return false;
}

export async function recordCafeAnalyticsEventSafely(
  slug: string,
  eventType: CafeAnalyticsEventType,
  dimension?: CafeAnalyticsDimensionKey | null,
  now = new Date(),
): Promise<void> {
  try {
    await recordPublicCafeAnalyticsEvent(
      slug,
      { eventType, dimension: dimension ?? null },
      now,
    );
  } catch (err) {
    logger.warn(
      { err, slug, eventType, operation: "cafe_analytics_record" },
      "Skipped Cafe analytics counter update",
    );
  }
}

/**
 * Run a server-owned operation and record its aggregate event only after the
 * operation succeeds. These event types are intentionally not in the public
 * client request contract.
 */
export async function runCafeOperationWithAuthoritativeAnalytics<T>(
  slug: string,
  eventType: ServerAuthoritativeAnalyticsEvent,
  operation: () => Promise<T>,
  shouldRecord: (result: T) => boolean = () => true,
  now = new Date(),
): Promise<T> {
  const result = await operation();
  if (shouldRecord(result)) {
    void recordCafeAnalyticsEventSafely(slug, eventType, null, now);
  }
  return result;
}

export function resolveDateRange(
  query: { days?: number; startDate?: string; endDate?: string },
  todayLocal: string,
): { startDate: string; endDate: string; days: number } {
  if (query.startDate || query.endDate) {
    const startDate = query.startDate ?? query.endDate!;
    const endDate = query.endDate ?? query.startDate!;
    if (!DATE_RE.test(startDate) || !DATE_RE.test(endDate)) {
      throw new CafeInvalidInputError("Dates must use YYYY-MM-DD format.");
    }
    if (startDate > endDate) {
      throw new CafeInvalidInputError("Start date cannot be later than end date.");
    }
    const dates = enumerateLocalDates(startDate, endDate);
    if (dates.length > CAFE_ANALYTICS_MAX_RANGE_DAYS) {
      throw new CafeInvalidInputError(
        `Analytics queries are limited to ${CAFE_ANALYTICS_MAX_RANGE_DAYS} days.`,
      );
    }
    return { startDate, endDate, days: dates.length };
  }

  const days = query.days ?? CAFE_ANALYTICS_DEFAULT_RANGE_DAYS;
  if (!Number.isInteger(days) || days < 1 || days > CAFE_ANALYTICS_MAX_RANGE_DAYS) {
    throw new CafeInvalidInputError(
      `Analytics range must be between 1 and ${CAFE_ANALYTICS_MAX_RANGE_DAYS} days.`,
    );
  }
  const startDate = shiftLocalDate(todayLocal, -(days - 1));
  return { startDate, endDate: todayLocal, days };
}

export async function getCafeAnalyticsDashboard(
  profileId: string,
  query: { days?: number; startDate?: string; endDate?: string },
  user: Parameters<typeof getCafeProfileAccess>[1],
  now = new Date(),
) {
  await assertCafeAnalyticsSchemaReady();
  const access = await getCafeProfileAccess(profileId, user);
  const canManage = access.isOwner || access.permission === "MANAGE";

  const [
    settingsRows,
    menuSettingsRows,
    wifiRows,
    gameRows,
    reviewRows,
    offerRows,
  ] = await Promise.all([
    db
      .select()
      .from(cafeRestaurantAnalyticsSettingsTable)
      .where(eq(cafeRestaurantAnalyticsSettingsTable.profileId, profileId))
      .limit(1),
    db
      .select({ timeZone: cafeRestaurantMenuSettingsTable.timeZone })
      .from(cafeRestaurantMenuSettingsTable)
      .where(eq(cafeRestaurantMenuSettingsTable.profileId, profileId))
      .limit(1),
    db
      .select({ enabled: cafeRestaurantWifiSettingsTable.enabled })
      .from(cafeRestaurantWifiSettingsTable)
      .where(eq(cafeRestaurantWifiSettingsTable.profileId, profileId))
      .limit(1),
    db
      .select()
      .from(cafeRestaurantGameSettingsTable)
      .where(eq(cafeRestaurantGameSettingsTable.profileId, profileId))
      .limit(1),
    db
      .select({ enabled: cafeRestaurantReviewSettingsTable.enabled })
      .from(cafeRestaurantReviewSettingsTable)
      .where(eq(cafeRestaurantReviewSettingsTable.profileId, profileId))
      .limit(1),
    db
      .select({ enabled: cafeRestaurantOfferSettingsTable.enabled })
      .from(cafeRestaurantOfferSettingsTable)
      .where(eq(cafeRestaurantOfferSettingsTable.profileId, profileId))
      .limit(1),
  ]);

  const timeZone = resolveSafeTimeZone(menuSettingsRows[0]?.timeZone);
  const todayLocal = formatLocalDate(now, timeZone);
  const range = resolveDateRange(query, todayLocal);
  const dates = enumerateLocalDates(range.startDate, range.endDate);

  const rows = await db
    .select()
    .from(cafeRestaurantAnalyticsDailyTable)
    .where(
      and(
        eq(cafeRestaurantAnalyticsDailyTable.profileId, profileId),
        gte(cafeRestaurantAnalyticsDailyTable.localDate, range.startDate),
        lte(cafeRestaurantAnalyticsDailyTable.localDate, range.endDate),
      ),
    );

  const settings = settingsRows[0];
  const intervals = parseIntervals(settings?.enabledIntervals);

  let cafeOpens = 0;
  let featureOpens = 0;
  let reviewDraftsGenerated = 0;
  let googleReviewClicks = 0;

  let menuItemViews = 0;
  let surpriseResults = 0;
  let wifiCopies = 0;
  let gameStarts = 0;
  let gameCompletes = 0;
  let reviewDraftCopies = 0;
  let offerDetailViews = 0;
  let ticTacToeStarts = 0;
  let ticTacToeCompletes = 0;
  let memoryMatchStarts = 0;
  let memoryMatchCompletes = 0;

  const featureOpenCounts = new Map<string, number>();
  const dailyMap = new Map<
    string,
    { cafeOpens: number; featureOpens: number; googleReviewClicks: number; totalInteractions: number }
  >();
  let lastUpdatedMs = settings?.updatedAt ? settings.updatedAt.getTime() : 0;

  const retentionCutoffDate = analyticsRetentionCutoffDate(now);
  for (const row of rows) {
    // Rows awaiting pruning are outside the retention window; exclude them so
    // summary totals agree with the UNCOVERED daily rows below.
    if (row.localDate < retentionCutoffDate) continue;
    const count = row.eventCount;
    if (row.updatedAt.getTime() > lastUpdatedMs) {
      lastUpdatedMs = row.updatedAt.getTime();
    }

    const bucket = dailyMap.get(row.localDate) ?? {
      cafeOpens: 0,
      featureOpens: 0,
      googleReviewClicks: 0,
      totalInteractions: 0,
    };
    bucket.totalInteractions += count;

    switch (row.eventType) {
      case "cafe_open":
        cafeOpens += count;
        bucket.cafeOpens += count;
        break;
      case "feature_open":
        featureOpens += count;
        bucket.featureOpens += count;
        featureOpenCounts.set(
          row.dimensionKey,
          (featureOpenCounts.get(row.dimensionKey) ?? 0) + count,
        );
        break;
      case "menu_item_view":
        menuItemViews += count;
        break;
      case "surprise_result":
        surpriseResults += count;
        break;
      case "wifi_copy":
        wifiCopies += count;
        break;
      case "game_start":
        gameStarts += count;
        if (row.dimensionKey === "tic_tac_toe") ticTacToeStarts += count;
        if (row.dimensionKey === "memory_match") memoryMatchStarts += count;
        break;
      case "game_complete":
        gameCompletes += count;
        if (row.dimensionKey === "tic_tac_toe") ticTacToeCompletes += count;
        if (row.dimensionKey === "memory_match") memoryMatchCompletes += count;
        break;
      case "review_draft_generated":
        reviewDraftsGenerated += count;
        break;
      case "review_draft_copy":
        reviewDraftCopies += count;
        break;
      case "google_review_click":
        googleReviewClicks += count;
        bucket.googleReviewClicks += count;
        break;
      case "offer_detail_view":
        offerDetailViews += count;
        break;
    }

    dailyMap.set(row.localDate, bucket);
  }

  let fullDays = 0;
  let partialDays = 0;
  let uncoveredDays = 0;
  let firstCoveredDate: string | null = null;

  const dailySeries = dates.map((date) => {
    const bucket = dailyMap.get(date);
    const hasRecordedEvents = Boolean(bucket && bucket.totalInteractions > 0);
    // Dates before the retention cutoff have been (or will be) pruned; never
    // present them as collected zeros, even if an interval still spans them.
    const coverage =
      date < retentionCutoffDate
        ? "UNCOVERED"
        : classifyDayCoverage(date, timeZone, intervals, hasRecordedEvents, now);
    if (coverage === "FULL") {
      fullDays += 1;
      if (!firstCoveredDate) firstCoveredDate = date;
    } else if (coverage === "PARTIAL") {
      partialDays += 1;
      if (!firstCoveredDate) firstCoveredDate = date;
    } else {
      uncoveredDays += 1;
    }

    if (coverage === "UNCOVERED") {
      return {
        date,
        coverage,
        cafeOpens: null,
        featureOpens: null,
        googleReviewClicks: null,
        totalInteractions: null,
      };
    }

    return {
      date,
      coverage,
      cafeOpens: bucket?.cafeOpens ?? 0,
      featureOpens: bucket?.featureOpens ?? 0,
      googleReviewClicks: bucket?.googleReviewClicks ?? 0,
      totalInteractions: bucket?.totalInteractions ?? 0,
    };
  });

  const coverageStatus: "FULL" | "PARTIAL" | "UNCOVERED" =
    fullDays === dates.length
      ? "FULL"
      : uncoveredDays === dates.length
        ? "UNCOVERED"
        : "PARTIAL";

  const profileFeatures = access.profile.features;
  const featureBreakdown = FEATURE_META.map(({ feature, profileKey, label }) => {
    const profileEnabled = Boolean(profileFeatures[profileKey]);
    const utilityEnabled =
      feature === "wifi"
        ? profileEnabled && Boolean(wifiRows[0]?.enabled)
        : feature === "games"
          ? profileEnabled && Boolean(gameRows[0]?.ticTacToeEnabled || gameRows[0]?.memoryMatchEnabled)
          : feature === "google_reviews"
            ? profileEnabled && Boolean(reviewRows[0]?.enabled)
            : feature === "offers"
              ? profileEnabled && Boolean(offerRows[0]?.enabled)
              : profileEnabled;

    return {
      feature,
      label,
      enabled: utilityEnabled,
      opens: featureOpenCounts.get(feature) ?? 0,
    };
  });

  return {
    profileId,
    cafeName: access.profile.displayName,
    timeZone,
    enabled: settings?.enabled ?? false,
    retentionDays: settings?.retentionDays ?? CAFE_ANALYTICS_MAX_RETENTION_DAYS,
    canManage,
    range,
    coverage: {
      status: coverageStatus,
      fullDays,
      partialDays,
      uncoveredDays,
      firstCoveredDate,
      lastUpdatedAt: lastUpdatedMs > 0 ? new Date(lastUpdatedMs).toISOString() : null,
    },
    summary: {
      cafeOpens,
      featureOpens,
      reviewDraftsGenerated,
      googleReviewClicks,
    },
    featureBreakdown,
    operationalDetails: {
      menuItemViews,
      surpriseResults,
      wifiCopies,
      gameStarts,
      gameCompletes,
      reviewDraftCopies,
      offerDetailViews,
      gamesByType: {
        ticTacToeStarts,
        ticTacToeCompletes,
        memoryMatchStarts,
        memoryMatchCompletes,
      },
    },
    dailySeries,
  };
}

export async function pruneExpiredCafeAnalytics(now = new Date()): Promise<{ deletedRows: number }> {
  if (!(await isCafeAnalyticsSchemaReady())) {
    return { deletedRows: 0 };
  }
  const cutoffDate = analyticsRetentionCutoffDate(now);

  const deleted = await db
    .delete(cafeRestaurantAnalyticsDailyTable)
    .where(lt(cafeRestaurantAnalyticsDailyTable.localDate, cutoffDate))
    .returning({ profileId: cafeRestaurantAnalyticsDailyTable.profileId });

  return { deletedRows: deleted.length };
}
