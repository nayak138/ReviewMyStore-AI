import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, before, test } from "node:test";
import { eq } from "drizzle-orm";
import express from "express";
import type { Server } from "node:http";
import {
  businessesTable,
  cafeRestaurantAnalyticsDailyTable,
  cafeRestaurantAnalyticsSettingsTable,
  cafeRestaurantGameSettingsTable,
  cafeRestaurantMembershipsTable,
  cafeRestaurantMenuSettingsTable,
  cafeRestaurantOfferSettingsTable,
  cafeRestaurantReviewSettingsTable,
  cafeRestaurantWifiSettingsTable,
  db,
  organizationsTable,
  pool,
  usersTable,
  type User,
} from "@workspace/db";
import {
  CafeForbiddenError,
  CafeInvalidInputError,
  CafeNotFoundError,
  createCafeRestaurantProfile,
  publishCafeRestaurantProfile,
} from "./cafeRestaurantService";
import {
  classifyDayCoverage,
  formatLocalDate,
  getCafeAnalyticsDashboard,
  pruneExpiredCafeAnalytics,
  recordPublicCafeAnalyticsEvent,
  resolveDateRange,
  runCafeOperationWithAuthoritativeAnalytics,
  shiftLocalDate,
  trimExpiredIntervals,
  updateCafeAnalyticsSettings,
  validateAnalyticsEventInput,
} from "./cafeRestaurantAnalyticsService";
import {
  CafeAnalyticsSchemaNotReadyError,
  setCafeAnalyticsReadinessProbeForTests,
} from "./cafeRestaurantAnalyticsSchemaReadiness";
import cafeRestaurantAnalyticsRouter from "../routes/cafeRestaurantAnalytics";

const runId = randomUUID().replaceAll("-", "").slice(0, 12);
let organizationId = "";
let secondOrganizationId = "";
let profileId = "";
let profileSlug = "";
let otherProfileId = "";
let owner: User;
let manager: User;
let viewer: User;
let otherOwner: User;
let server: Server;
let baseUrl = "";

async function countAnalyticsEvent(eventType: "surprise_result" | "review_draft_generated") {
  const rows = await db
    .select()
    .from(cafeRestaurantAnalyticsDailyTable)
    .where(eq(cafeRestaurantAnalyticsDailyTable.profileId, profileId));
  return rows
    .filter((row) => row.eventType === eventType)
    .reduce((sum, row) => sum + row.eventCount, 0);
}

async function countAllAnalyticsEvents() {
  const rows = await db
    .select({ eventCount: cafeRestaurantAnalyticsDailyTable.eventCount })
    .from(cafeRestaurantAnalyticsDailyTable)
    .where(eq(cafeRestaurantAnalyticsDailyTable.profileId, profileId));
  return rows.reduce((sum, row) => sum + row.eventCount, 0);
}

async function waitForAnalyticsEventCount(
  eventType: "surprise_result" | "review_draft_generated",
  expected: number,
) {
  for (let attempt = 0; attempt < 50; attempt += 1) {
    if ((await countAnalyticsEvent(eventType)) === expected) return;
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
  assert.equal(await countAnalyticsEvent(eventType), expected);
}

before(async () => {
  const [organization] = await db
    .insert(organizationsTable)
    .values({
      name: `Analytics test ${runId}`,
      slug: `analytics-test-${runId}`,
      status: "ACTIVE",
      cafeRestaurantsLimit: 10,
    })
    .returning();
  const [secondOrg] = await db
    .insert(organizationsTable)
    .values({
      name: `Analytics other ${runId}`,
      slug: `analytics-other-${runId}`,
      status: "ACTIVE",
      cafeRestaurantsLimit: 10,
    })
    .returning();
  organizationId = organization.id;
  secondOrganizationId = secondOrg.id;

  const [createdOwner, createdManager, createdViewer, createdOtherOwner] = await db
    .insert(usersTable)
    .values([
      {
        clerkUserId: `clerk_an_owner_${runId}`,
        email: `owner-${runId}@analytics.test`,
        name: "Analytics Owner",
        role: "OWNER",
        organizationId,
      },
      {
        clerkUserId: `clerk_an_mgr_${runId}`,
        email: `mgr-${runId}@analytics.test`,
        name: "Analytics Manager",
        role: "CAFE_TEAM_MEMBER",
        organizationId,
      },
      {
        clerkUserId: `clerk_an_view_${runId}`,
        email: `view-${runId}@analytics.test`,
        name: "Analytics Viewer",
        role: "CAFE_TEAM_MEMBER",
        organizationId,
      },
      {
        clerkUserId: `clerk_an_other_${runId}`,
        email: `other-${runId}@analytics.test`,
        name: "Other Owner",
        role: "OWNER",
        organizationId: secondOrganizationId,
      },
    ])
    .returning();
  owner = createdOwner;
  manager = createdManager;
  viewer = createdViewer;
  otherOwner = createdOtherOwner;

  const [business] = await db
    .insert(businessesTable)
    .values({
      organizationId,
      name: `Saffron Test ${runId}`,
      category: "Cafe",
      slug: `saffron-test-${runId}`,
      status: "ACTIVE",
      googlePlaceId: `place_${runId}`,
    })
    .returning();
  const [otherBusiness] = await db
    .insert(businessesTable)
    .values({
      organizationId: secondOrganizationId,
      name: `Other Cafe ${runId}`,
      category: "Cafe",
      slug: `other-cafe-${runId}`,
      status: "ACTIVE",
    })
    .returning();

  const createdProfile = await createCafeRestaurantProfile({ businessId: business.id }, owner);
  profileId = createdProfile.id;
  profileSlug = createdProfile.slug;
  await publishCafeRestaurantProfile(profileId, owner);

  const createdOtherProfile = await createCafeRestaurantProfile(
    { businessId: otherBusiness.id },
    otherOwner,
  );
  otherProfileId = createdOtherProfile.id;

  await db.insert(cafeRestaurantMembershipsTable).values([
    { organizationId, profileId, userId: manager.id, permission: "MANAGE" },
    { organizationId, profileId, userId: viewer.id, permission: "VIEW" },
  ]);

  await db.insert(cafeRestaurantMenuSettingsTable).values({
    profileId,
    timeZone: "Asia/Kolkata",
  });
  await db.insert(cafeRestaurantWifiSettingsTable).values({
    profileId,
    enabled: true,
    ssid: "Saffron_Guest",
    networkType: "OPEN",
    password: null,
  });
  await db.insert(cafeRestaurantGameSettingsTable).values({
    profileId,
    ticTacToeEnabled: true,
    memoryMatchEnabled: false,
  });
  await db.insert(cafeRestaurantReviewSettingsTable).values({
    profileId,
    enabled: true,
    campaignId: null,
  });
  await db.insert(cafeRestaurantOfferSettingsTable).values({
    profileId,
    enabled: true,
  });

  const app = express();
  app.use(express.json());
  app.use("/api/v1", cafeRestaurantAnalyticsRouter);
  await new Promise<void>((resolve) => {
    server = app.listen(0, "127.0.0.1", () => {
      const address = server.address();
      if (address && typeof address === "object") {
        baseUrl = `http://127.0.0.1:${address.port}`;
      }
      resolve();
    });
  });
});

after(async () => {
  setCafeAnalyticsReadinessProbeForTests(undefined);
  if (server) {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
  await db.delete(usersTable).where(eq(usersTable.id, manager.id));
  await db.delete(usersTable).where(eq(usersTable.id, viewer.id));
  await pool.query(
    "UPDATE redirect_links SET active = false, cafe_profile_id = NULL, campaign_id = NULL, retired_at = NOW() WHERE cafe_profile_id IN (SELECT id FROM cafe_restaurant_profiles WHERE organization_id IN ($1, $2))",
    [organizationId, secondOrganizationId],
  );
  await db.delete(organizationsTable).where(eq(organizationsTable.id, organizationId));
  await db.delete(organizationsTable).where(eq(organizationsTable.id, secondOrganizationId));
  await pool.end();
});

test("validateAnalyticsEventInput enforces strict event and dimension allowlists", () => {
  assert.equal(validateAnalyticsEventInput("cafe_open", null), "");
  assert.equal(validateAnalyticsEventInput("feature_open", "menu"), "menu");
  assert.equal(validateAnalyticsEventInput("game_start", "tic_tac_toe"), "tic_tac_toe");
  assert.equal(validateAnalyticsEventInput("game_complete", "memory_match"), "memory_match");
  assert.equal(validateAnalyticsEventInput("offer_detail_view", undefined), "");

  assert.throws(() => validateAnalyticsEventInput("feature_open", null), CafeInvalidInputError);
  assert.throws(() => validateAnalyticsEventInput("feature_open", "tic_tac_toe"), CafeInvalidInputError);
  assert.throws(() => validateAnalyticsEventInput("game_start", "menu"), CafeInvalidInputError);
  assert.throws(() => validateAnalyticsEventInput("wifi_copy", "wifi"), CafeInvalidInputError);
});

test("resolveDateRange defaults to 7 days and enforces 90-day ceiling", () => {
  const def = resolveDateRange({}, "2026-12-15");
  assert.deepEqual(def, { startDate: "2026-12-09", endDate: "2026-12-15", days: 7 });

  const ninety = resolveDateRange({ days: 90 }, "2026-12-15");
  assert.equal(ninety.days, 90);
  assert.equal(ninety.endDate, "2026-12-15");

  assert.throws(
    () => resolveDateRange({ startDate: "2026-01-01", endDate: "2026-06-01" }, "2026-12-15"),
    CafeInvalidInputError,
  );
  assert.throws(
    () => resolveDateRange({ startDate: "2026-12-15", endDate: "2026-12-10" }, "2026-12-15"),
    CafeInvalidInputError,
  );
});

test("classifyDayCoverage distinguishes FULL, PARTIAL, and UNCOVERED days accurately", () => {
  const now = new Date("2026-12-15T10:00:00.000Z"); // 15:30 IST on 2026-12-15
  const intervals = [{ startedAt: "2026-12-12T06:00:00.000Z", endedAt: null }]; // started mid-day Dec 12 IST

  assert.equal(classifyDayCoverage("2026-12-11", "Asia/Kolkata", intervals, false, now), "UNCOVERED");
  assert.equal(classifyDayCoverage("2026-12-12", "Asia/Kolkata", intervals, false, now), "PARTIAL");
  assert.equal(classifyDayCoverage("2026-12-13", "Asia/Kolkata", intervals, false, now), "FULL");
  assert.equal(classifyDayCoverage("2026-12-14", "Asia/Kolkata", intervals, false, now), "FULL");
  assert.equal(classifyDayCoverage("2026-12-15", "Asia/Kolkata", intervals, false, now), "PARTIAL");
});

test("analytics is disabled by default, enforces Owner/MANAGE/VIEW and cross-Cafe isolation, and records allowlisted events", async () => {
  const now = new Date("2026-12-15T10:00:00.000Z");
  const todayIst = formatLocalDate(now, "Asia/Kolkata");
  assert.equal(todayIst, "2026-12-15");

  // Disabled by default: events ignored, dashboard shows UNCOVERED with null daily counts (never 0)
  const ignored = await recordPublicCafeAnalyticsEvent(profileSlug, { eventType: "cafe_open" }, now);
  assert.equal(ignored.accepted, false);

  const initialDashboard = await getCafeAnalyticsDashboard(profileId, {}, viewer, now);
  assert.equal(initialDashboard.enabled, false);
  assert.equal(initialDashboard.canManage, false);
  assert.equal(initialDashboard.coverage.status, "UNCOVERED");
  assert.equal(initialDashboard.dailySeries.every((d) => d.cafeOpens === null), true);

  // VIEW cannot toggle settings; otherOwner cannot access this Cafe
  await assert.rejects(
    () => updateCafeAnalyticsSettings(profileId, true, viewer, now),
    CafeForbiddenError,
  );
  await assert.rejects(
    () => getCafeAnalyticsDashboard(profileId, {}, otherOwner, now),
    (err: unknown) => err instanceof CafeNotFoundError || err instanceof CafeForbiddenError,
  );
  await assert.rejects(
    () => getCafeAnalyticsDashboard(otherProfileId, {}, manager, now),
    (err: unknown) => err instanceof CafeNotFoundError || err instanceof CafeForbiddenError,
  );

  // MANAGE can enable analytics
  const enabledAt = new Date("2026-12-13T00:00:00.000Z");
  const updated = await updateCafeAnalyticsSettings(profileId, true, manager, enabledAt);
  assert.equal(updated.enabled, true);
  assert.equal(updated.retentionDays, 365);

  // Server-owned counters are emitted only after their operation resolves.
  const recommendation = await runCafeOperationWithAuthoritativeAnalytics(
    profileSlug,
    "surprise_result",
    async () => ({ status: "RECOMMENDED" }),
    (result) => result.status === "RECOMMENDED",
    now,
  );
  assert.equal(recommendation.status, "RECOMMENDED");
  const emptyRecommendation = await runCafeOperationWithAuthoritativeAnalytics(
    profileSlug,
    "surprise_result",
    async () => ({ status: "EMPTY" }),
    (result) => result.status === "RECOMMENDED",
    now,
  );
  assert.equal(emptyRecommendation.status, "EMPTY");
  const settledDraft = await runCafeOperationWithAuthoritativeAnalytics(
    profileSlug,
    "review_draft_generated",
    async () => ({ settled: true }),
    () => true,
    now,
  );
  assert.equal(settledDraft.settled, true);
  await Promise.all([
    waitForAnalyticsEventCount("surprise_result", 1),
    waitForAnalyticsEventCount("review_draft_generated", 1),
  ]);

  await assert.rejects(
    () =>
      runCafeOperationWithAuthoritativeAnalytics(
        profileSlug,
        "surprise_result",
        async () => {
          throw new Error("simulated recommendation failure");
        },
        undefined,
        now,
      ),
    /simulated recommendation failure/,
  );
  await assert.rejects(
    () =>
      runCafeOperationWithAuthoritativeAnalytics(
        profileSlug,
        "review_draft_generated",
        async () => {
          throw new Error("simulated AI review failure before settlement");
        },
        undefined,
        now,
      ),
    /simulated AI review failure before settlement/,
  );
  assert.equal(await countAnalyticsEvent("surprise_result"), 1);
  assert.equal(await countAnalyticsEvent("review_draft_generated"), 1);

  // Record valid events and disabled-feature event
  assert.equal((await recordPublicCafeAnalyticsEvent(profileSlug, { eventType: "cafe_open" }, now)).accepted, true);
  assert.equal((await recordPublicCafeAnalyticsEvent(profileSlug, { eventType: "cafe_open" }, now)).accepted, true);
  assert.equal((await recordPublicCafeAnalyticsEvent(profileSlug, { eventType: "feature_open", dimension: "menu" }, now)).accepted, true);
  assert.equal((await recordPublicCafeAnalyticsEvent(profileSlug, { eventType: "menu_item_view" }, now)).accepted, true);
  assert.equal((await recordPublicCafeAnalyticsEvent(profileSlug, { eventType: "wifi_copy" }, now)).accepted, true);
  assert.equal((await recordPublicCafeAnalyticsEvent(profileSlug, { eventType: "game_start", dimension: "tic_tac_toe" }, now)).accepted, true);
  assert.equal((await recordPublicCafeAnalyticsEvent(profileSlug, { eventType: "game_complete", dimension: "tic_tac_toe" }, now)).accepted, true);
  // memory_match is disabled on this Cafe -> must be ignored!
  assert.equal((await recordPublicCafeAnalyticsEvent(profileSlug, { eventType: "game_start", dimension: "memory_match" }, now)).accepted, false);
  assert.equal((await recordPublicCafeAnalyticsEvent(profileSlug, { eventType: "review_draft_copy" }, now)).accepted, true);
  assert.equal((await recordPublicCafeAnalyticsEvent(profileSlug, { eventType: "google_review_click" }, now)).accepted, true);
  assert.equal((await recordPublicCafeAnalyticsEvent(profileSlug, { eventType: "offer_detail_view" }, now)).accepted, true);

  const dashboard = await getCafeAnalyticsDashboard(profileId, { days: 7 }, owner, now);
  assert.equal(dashboard.enabled, true);
  assert.equal(dashboard.canManage, true);
  assert.equal(dashboard.summary.cafeOpens, 2);
  assert.equal(dashboard.summary.featureOpens, 1);
  assert.equal(dashboard.summary.reviewDraftsGenerated, 1);
  assert.equal(dashboard.summary.googleReviewClicks, 1);
  assert.equal(dashboard.operationalDetails.menuItemViews, 1);
  assert.equal(dashboard.operationalDetails.surpriseResults, 1);
  assert.equal(dashboard.operationalDetails.wifiCopies, 1);
  assert.equal(dashboard.operationalDetails.gameStarts, 1);
  assert.equal(dashboard.operationalDetails.gameCompletes, 1);
  assert.equal(dashboard.operationalDetails.gamesByType.ticTacToeStarts, 1);
  assert.equal(dashboard.operationalDetails.gamesByType.memoryMatchStarts, 0);
  assert.equal(dashboard.operationalDetails.reviewDraftCopies, 1);
  assert.equal(dashboard.operationalDetails.offerDetailViews, 1);
  assert.equal(dashboard.coverage.status, "PARTIAL");

  // The public endpoint accepts the nine client events and rejects server-only
  // events before they can touch the aggregate counters.
  const allowedClientEvents = [
    { eventType: "cafe_open" },
    { eventType: "feature_open", dimension: "menu" },
    { eventType: "menu_item_view" },
    { eventType: "wifi_copy" },
    { eventType: "game_start", dimension: "tic_tac_toe" },
    { eventType: "game_complete", dimension: "tic_tac_toe" },
    { eventType: "review_draft_copy" },
    { eventType: "google_review_click" },
    { eventType: "offer_detail_view" },
  ];
  for (const event of allowedClientEvents) {
    const response = await fetch(`${baseUrl}/api/v1/public/cafes/${profileSlug}/analytics/events`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(event),
    });
    assert.equal(response.status, 202, event.eventType);
    assert.deepEqual(await response.json(), { accepted: true }, event.eventType);
  }

  const totalBeforeServerOnlySubmissions = await countAllAnalyticsEvents();
  for (const eventType of ["surprise_result", "review_draft_generated"] as const) {
    const before = await countAnalyticsEvent(eventType);
    const response = await fetch(`${baseUrl}/api/v1/public/cafes/${profileSlug}/analytics/events`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ eventType }),
    });
    assert.equal(response.status, 400, eventType);
    assert.equal(await countAnalyticsEvent(eventType), before, `${eventType} must not increment`);
    assert.equal(
      await countAllAnalyticsEvents(),
      totalBeforeServerOnlySubmissions,
      `${eventType} must not increment any aggregate counter`,
    );
  }

  const invalid = await fetch(`${baseUrl}/api/v1/public/cafes/${profileSlug}/analytics/events`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ eventType: "invalid_event" }),
  });
  assert.equal(invalid.status, 400);
});

test("pruneExpiredCafeAnalytics removes rows older than 365 days and preserves recent rows", async () => {
  const now = new Date("2026-12-15T10:00:00.000Z");
  const expiredDate = shiftLocalDate("2026-12-15", -366);
  const retainedDate = shiftLocalDate("2026-12-15", -30);

  await db.insert(cafeRestaurantAnalyticsDailyTable).values([
    { profileId, localDate: expiredDate, eventType: "cafe_open", dimensionKey: "", eventCount: 5 },
    { profileId, localDate: retainedDate, eventType: "cafe_open", dimensionKey: "", eventCount: 3 },
  ]);

  const result = await pruneExpiredCafeAnalytics(now);
  assert.ok(result.deletedRows >= 1);

  const remaining = await db
    .select()
    .from(cafeRestaurantAnalyticsDailyTable)
    .where(eq(cafeRestaurantAnalyticsDailyTable.profileId, profileId));
  assert.equal(remaining.some((row) => row.localDate === expiredDate), false);
  assert.equal(remaining.some((row) => row.localDate === retainedDate), true);
});

test("schema-not-ready never throws for public guest event recording and fails closed with 503 for dashboard", async () => {
  setCafeAnalyticsReadinessProbeForTests(async () => false);
  try {
    const publicResult = await recordPublicCafeAnalyticsEvent(profileSlug, { eventType: "cafe_open" });
    assert.equal(publicResult.accepted, false);
    await assert.rejects(
      () => getCafeAnalyticsDashboard(profileId, {}, owner),
      CafeAnalyticsSchemaNotReadyError,
    );
  } finally {
    setCafeAnalyticsReadinessProbeForTests(undefined);
  }
});

test("concurrent counter increments never lose updates", async () => {
  const now = new Date("2026-12-14T06:00:00.000Z"); // 11:30 IST on 2026-12-14
  const results = await Promise.all(
    Array.from({ length: 50 }, () =>
      recordPublicCafeAnalyticsEvent(profileSlug, { eventType: "cafe_open" }, now),
    ),
  );
  assert.equal(results.every((result) => result.accepted), true);
  const rows = await db
    .select()
    .from(cafeRestaurantAnalyticsDailyTable)
    .where(eq(cafeRestaurantAnalyticsDailyTable.profileId, profileId));
  const row = rows.find((r) => r.localDate === "2026-12-14" && r.eventType === "cafe_open");
  assert.equal(row?.eventCount, 50);
});

test("coverage stays accurate across enable/disable/re-enable intervals at Cafe-local midnight boundaries", () => {
  const now = new Date("2026-12-15T10:00:00.000Z");
  const intervals = [
    // Enabled exactly at 00:00 IST Dec 11, disabled exactly at 00:00 IST Dec 13.
    { startedAt: "2026-12-10T18:30:00.000Z", endedAt: "2026-12-12T18:30:00.000Z" },
    // Re-enabled at 17:30 IST Dec 13, still open.
    { startedAt: "2026-12-13T12:00:00.000Z", endedAt: null },
  ];
  const ist = (date: string) => classifyDayCoverage(date, "Asia/Kolkata", intervals, false, now);
  assert.equal(ist("2026-12-10"), "UNCOVERED");
  assert.equal(ist("2026-12-11"), "FULL");
  assert.equal(ist("2026-12-12"), "FULL");
  assert.equal(ist("2026-12-13"), "PARTIAL");
  assert.equal(ist("2026-12-14"), "FULL");
  assert.equal(ist("2026-12-15"), "PARTIAL");

  // Disabling one millisecond before local midnight leaves the day PARTIAL.
  const earlyDisable = [{ startedAt: "2026-12-10T18:30:00.000Z", endedAt: "2026-12-12T18:29:59.999Z" }];
  assert.equal(classifyDayCoverage("2026-12-12", "Asia/Kolkata", earlyDisable, false, now), "PARTIAL");
  // A disabled day with recorded events is never reported as UNCOVERED.
  assert.equal(classifyDayCoverage("2026-12-10", "Asia/Kolkata", intervals, true, now), "PARTIAL");

  // The same instants evaluated in a non-IST Cafe time zone use that zone's midnights.
  const ny = (date: string) => classifyDayCoverage(date, "America/New_York", intervals, false, now);
  assert.equal(ny("2026-12-09"), "UNCOVERED");
  assert.equal(ny("2026-12-10"), "PARTIAL");
  assert.equal(ny("2026-12-11"), "FULL");
  assert.equal(ny("2026-12-12"), "PARTIAL");
  assert.equal(ny("2026-12-13"), "PARTIAL");
  assert.equal(ny("2026-12-14"), "FULL");
  assert.equal(ny("2026-12-15"), "PARTIAL");
});

test("interval history keeps boundary intervals that still cover retained dates", () => {
  const now = new Date("2027-12-15T10:00:00.000Z"); // retention cutoff date is 2026-12-15
  const boundary = { startedAt: "2026-12-01T00:00:00.000Z", endedAt: "2026-12-15T09:00:00.000Z" };
  const expired = { startedAt: "2026-11-01T00:00:00.000Z", endedAt: "2026-12-10T00:00:00.000Z" };
  const trimmed = trimExpiredIntervals([boundary, expired], now);
  assert.deepEqual(trimmed, [boundary]);
  // 2026-12-15 is retained; the interval ending 09:00 UTC partly covers it in IST.
  assert.equal(classifyDayCoverage("2026-12-15", "Asia/Kolkata", trimmed, false, now), "PARTIAL");
});

test("dates before the retention cutoff are UNCOVERED and excluded from totals even under an open interval", async () => {
  // Analytics has been continuously enabled since 2026-12-13 (open interval).
  // A row dated before the cutoff that has not been pruned yet must not count.
  await db.insert(cafeRestaurantAnalyticsDailyTable).values({
    profileId,
    localDate: "2026-12-12",
    eventType: "cafe_open",
    dimensionKey: "",
    eventCount: 999,
  });
  const now = new Date("2027-12-14T10:00:00.000Z"); // cutoff date = 2026-12-14
  const dashboard = await getCafeAnalyticsDashboard(
    profileId,
    { startDate: "2026-12-10", endDate: "2026-12-20" },
    owner,
    now,
  );
  const byDate = new Map(dashboard.dailySeries.map((day) => [day.date, day]));
  for (const date of ["2026-12-10", "2026-12-11", "2026-12-12", "2026-12-13"]) {
    assert.equal(byDate.get(date)?.coverage, "UNCOVERED", date);
    assert.equal(byDate.get(date)?.cafeOpens, null, date);
  }
  assert.equal(byDate.get("2026-12-14")?.coverage, "FULL");
  assert.equal(byDate.get("2026-12-14")?.cafeOpens, 50);
  const dailyTotal = dashboard.dailySeries.reduce((sum, day) => sum + (day.cafeOpens ?? 0), 0);
  assert.equal(dashboard.summary.cafeOpens, dailyTotal);
  assert.ok(dashboard.summary.cafeOpens < 999);
});
