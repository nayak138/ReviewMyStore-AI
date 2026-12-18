import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, before, test } from "node:test";
import { eq } from "drizzle-orm";
import express from "express";
import type { Server } from "node:http";
import type { CafeEngagementManagementInput } from "@workspace/api-zod";
import { openrouter } from "@workspace/integrations-openrouter-ai";
import {
  businessesTable,
  campaignsTable,
  cafeRestaurantMembershipsTable,
  db,
  keywordsTable,
  organizationsTable,
  pool,
  cafeRestaurantReviewSessionsTable,
  cafeRestaurantProfilesTable, publicReviewUsagePeriodsTable,
  productOrdersTable, productEntitlementsTable,
  publicReviewUsageAccountsTable,
  publicReviewUsageReservationsTable,
  reviewGenerationReservationsTable,
  usersTable,
  type User,
} from "@workspace/db";
import {
  createCafeRestaurantProfile,
  publishCafeRestaurantProfile,
  updateCafeRestaurantProfile,
} from "./cafeRestaurantService";
import {
  getCafeEngagementManagement,
  getPublicCafeEngagement,
  getPublicCafeOffers,
  getPublicCafeReviewSettings,
  getPublicCafeWifiCredential,
  updateCafeEngagementManagement,
  validatePublicCafeReviewSelection,
} from "./cafeRestaurantEngagementService";
import cafeRestaurantEngagementRouter from "../routes/cafeRestaurantEngagement";

const runId = randomUUID().replaceAll("-", "").slice(0, 12);
const secretGuestPassword = `guest-${runId}-wifi`;
let organizationId = "";
let secondOrganizationId = "";
let profileId = "";
let otherProfileId = "";
let businessId = "";
let usageAccountId = "";
let campaignId = "";
let otherCampaignId = "";
let owner: User;
let manager: User;
let viewer: User;
let otherOwner: User;
const now = new Date("2027-01-01T12:00:00.000Z");
const originalOpenrouterCreate = openrouter.chat.completions.create;
let server: Server;
let baseUrl = "";

before(async () => {
  const [organization] = await db.insert(organizationsTable).values({
    name: `Engagement test ${runId}`,
    slug: `engagement-test-${runId}`,
    status: "ACTIVE",
    cafeRestaurantsLimit: 10,
  }).returning();
  organizationId = organization.id;
  const [otherOrganization] = await db.insert(organizationsTable).values({
    name: `Other engagement test ${runId}`,
    slug: `other-engagement-test-${runId}`,
    status: "ACTIVE",
    cafeRestaurantsLimit: 10,
  }).returning();
  secondOrganizationId = otherOrganization.id;

  [owner] = await db.insert(usersTable).values({
    organizationId,
    clerkUserId: `engagement-owner-${runId}`,
    name: "Engagement Owner",
    email: `engagement-owner-${runId}@example.com`,
    role: "OWNER",
    status: "ACTIVE",
  }).returning();
  [manager] = await db.insert(usersTable).values({
    organizationId,
    clerkUserId: `engagement-manager-${runId}`,
    name: "Engagement Manager",
    email: `engagement-manager-${runId}@example.com`,
    role: "CAFE_TEAM_MEMBER",
    status: "ACTIVE",
  }).returning();
  [viewer] = await db.insert(usersTable).values({
    organizationId,
    clerkUserId: `engagement-viewer-${runId}`,
    name: "Engagement Viewer",
    email: `engagement-viewer-${runId}@example.com`,
    role: "CAFE_TEAM_MEMBER",
    status: "ACTIVE",
  }).returning();
  [otherOwner] = await db.insert(usersTable).values({
    organizationId: secondOrganizationId,
    clerkUserId: `engagement-other-owner-${runId}`,
    name: "Other Engagement Owner",
    email: `engagement-other-owner-${runId}@example.com`,
    role: "OWNER",
    status: "ACTIVE",
  }).returning();

  const [usageAccount, otherUsageAccount] = await db.insert(publicReviewUsageAccountsTable).values([
    { organizationId },
    { organizationId },
  ]).returning();
  usageAccountId = usageAccount.id;
  const [business, otherBusiness] = await Promise.all([
    db.insert(businessesTable).values({
      organizationId,
      publicReviewUsageAccountId: usageAccount.id,
      name: `Test Cafe ${runId}`,
      category: "Cafe",
      slug: `test-cafe-${runId}`,
      googlePlaceId: `test-place-${runId}`,
      status: "ACTIVE",
    }).returning(),
    db.insert(businessesTable).values({
      organizationId,
      publicReviewUsageAccountId: otherUsageAccount.id,
      name: `Other Cafe ${runId}`,
      category: "Cafe",
      slug: `other-cafe-${runId}`,
      googlePlaceId: `other-place-${runId}`,
      status: "ACTIVE",
    }).returning(),
  ]);
  businessId = business[0].id;
  const otherBusinessId = otherBusiness[0].id;
  const createdProfile = await createCafeRestaurantProfile({ businessId }, owner);
  const createdOtherProfile = await createCafeRestaurantProfile({ businessId: otherBusinessId }, owner);
  profileId = createdProfile.id;
  otherProfileId = createdOtherProfile.id;

  const [campaign, otherCampaign] = await Promise.all([
    db.insert(campaignsTable).values({
      businessId,
      name: `Cafe review ${runId}`,
      slug: `cafe-review-${runId}`,
      status: "ACTIVE",
    }).returning(),
    db.insert(campaignsTable).values({
      businessId: otherBusinessId,
      name: `Other review ${runId}`,
      slug: `other-review-${runId}`,
      status: "ACTIVE",
    }).returning(),
  ]);
  campaignId = campaign[0].id;
  otherCampaignId = otherCampaign[0].id;
  await db.insert(keywordsTable).values({
    campaignId,
    label: `Shared keyword ${runId}`,
    category: "PRODUCT_SERVICE",
    enabled: true,
  });
  await db.insert(cafeRestaurantMembershipsTable).values([
    { organizationId, profileId, userId: manager.id, permission: "MANAGE" },
    { organizationId, profileId, userId: viewer.id, permission: "VIEW" },
  ]);
  await updateCafeRestaurantProfile(profileId, { brandColor: "#253c68", guestTheme: { secondary: "#e0e7f5", accent: "#d7a64a", background: "#f5f7fc" } }, owner);
  await publishCafeRestaurantProfile(profileId, owner);
  await publishCafeRestaurantProfile(otherProfileId, owner);

  const app = express();
  app.use(express.json());
  app.use((req, _res, next) => {
    const clerkId = req.header("x-cafe-test-user") ?? null;
    const auth = () => ({ userId: clerkId, tokenType: "session_token" });
    Object.assign(auth, { [Symbol.for("@clerk/express.auth")]: true });
    (req as unknown as { auth: typeof auth }).auth = auth;
    next();
  });
  app.use("/v1", cafeRestaurantEngagementRouter);
  await new Promise<void>((resolve, reject) => {
    server = app.listen(0, () => resolve());
    server.once("error", reject);
  });
  const address = server.address();
  if (!address || typeof address === "string") throw new Error("Test server did not start.");
  baseUrl = `http://127.0.0.1:${address.port}`;
});

after(async () => {
  await new Promise<void>((resolve) => server?.close(() => resolve()));
  if (organizationId) {
    await pool.query(
      "UPDATE redirect_links SET active = false, cafe_profile_id = NULL, campaign_id = NULL, retired_at = NOW() WHERE cafe_profile_id IN (SELECT id FROM cafe_restaurant_profiles WHERE organization_id = $1)",
      [organizationId],
    );
    await db.delete(organizationsTable).where(eq(organizationsTable.id, organizationId));
  }
  if (secondOrganizationId) {
    await pool.query(
      "UPDATE redirect_links SET active = false, cafe_profile_id = NULL, campaign_id = NULL, retired_at = NOW() WHERE cafe_profile_id IN (SELECT id FROM cafe_restaurant_profiles WHERE organization_id = $1)",
      [secondOrganizationId],
    );
    await db.delete(organizationsTable).where(eq(organizationsTable.id, secondOrganizationId));
  }
  await pool.end();
});

function fullInput(overrides: Partial<CafeEngagementManagementInput> = {}): CafeEngagementManagementInput {
  return {
    wifi: {
      enabled: false,
      ssid: "",
      networkType: "SECURED",
      passwordAction: "KEEP",
    },
    games: { ticTacToeEnabled: false, memoryMatchEnabled: false },
    reviews: { enabled: false, campaignId: null },
    reviewKeywords: [],
    offersEnabled: false,
    offers: [],
    ...overrides,
  };
}

test("engagement utilities default off and manager responses never expose the Wi-Fi password", async () => {
  const initial = await getCafeEngagementManagement(profileId, owner);
  assert.equal(initial.wifi.enabled, false);
  assert.equal(initial.games.ticTacToeEnabled, false);
  assert.equal(initial.games.memoryMatchEnabled, false);
  assert.equal(initial.reviews.enabled, false);
  assert.equal(initial.offersEnabled, false);

  const input = fullInput({
    wifi: {
      enabled: true,
      ssid: "Guest House",
      networkType: "SECURED",
      passwordAction: "SET",
      password: secretGuestPassword,
    },
  });
  const updated = await updateCafeEngagementManagement(profileId, input, owner);
  assert.equal(updated.wifi.hasPassword, true);
  await updateCafeRestaurantProfile(profileId, { brandColor: "#80365f" }, owner);
  assert.equal(JSON.stringify(updated).includes(secretGuestPassword), false);
  assert.equal(JSON.stringify(await getCafeEngagementManagement(profileId, manager)).includes(secretGuestPassword), false);
  assert.deepEqual(await getPublicCafeWifiCredential(`test-cafe-${runId}`), {
    brandColor: "#253c68",
    guestTheme: { secondary: "#e0e7f5", accent: "#d7a64a", background: "#f5f7fc" },
    ssid: "Guest House",
    networkType: "SECURED",
    password: secretGuestPassword,
  });
});

test("review settings, Cafe keywords, and offers stay scoped and honor one-time publication windows", async () => {
  const sharedKeywordsBefore = await db.select().from(keywordsTable).where(eq(keywordsTable.campaignId, campaignId));
  const startsAt = new Date(now.getTime() + 60_000);
  const endsAt = new Date(now.getTime() + 120_000);
  const input = fullInput({
    wifi: {
      enabled: true,
      ssid: "Guest House",
      networkType: "SECURED",
      passwordAction: "SET",
      password: secretGuestPassword,
    },
    games: { ticTacToeEnabled: true, memoryMatchEnabled: true },
    reviews: { enabled: true, campaignId },
    reviewKeywords: [
      { id: null, category: "PRODUCT_SERVICE", label: "Masala chai", sortOrder: 0 },
      { id: null, category: "EXPERIENCE", label: "Quiet corner", sortOrder: 0 },
    ],
    offersEnabled: true,
    offers: [
      { id: null, title: "Today", summary: "A current offer", terms: "While available.", status: "PUBLISHED", scheduleType: "ONGOING", startsAt: null, endsAt: null, sortOrder: 0 },
      { id: null, title: "Coming up", summary: "A future offer", terms: "", status: "PUBLISHED", scheduleType: "SCHEDULED", startsAt, endsAt, sortOrder: 1 },
      { id: null, title: "Expired", summary: "An expired offer", terms: "", status: "PUBLISHED", scheduleType: "SCHEDULED", startsAt: new Date(now.getTime() - 120_000), endsAt: now, sortOrder: 2 },
      { id: null, title: "Draft", summary: "Not public", terms: "", status: "DRAFT", scheduleType: "IMMEDIATE", startsAt: null, endsAt: null, sortOrder: 3 },
    ],
  });
  await updateCafeEngagementManagement(profileId, input, manager);
  const publicSettings = await getPublicCafeReviewSettings(`test-cafe-${runId}`);
  assert.equal(publicSettings.brandColor, "#253c68");
  assert.deepEqual(publicSettings.guestTheme, { secondary: "#e0e7f5", accent: "#d7a64a", background: "#f5f7fc" });
  assert.equal(publicSettings.googleReviewUrl, `https://search.google.com/local/writereview?placeid=test-place-${runId}`);
  assert.deepEqual(publicSettings.productServiceKeywords.map((keyword) => keyword.label), ["Masala chai"]);
  assert.deepEqual(publicSettings.experienceKeywords.map((keyword) => keyword.label), ["Quiet corner"]);

  const selected = await validatePublicCafeReviewSelection(
    `test-cafe-${runId}`,
    [publicSettings.productServiceKeywords[0]!.id],
    [publicSettings.experienceKeywords[0]!.id],
  );
  assert.deepEqual(selected.keywords, ["Masala chai", "Quiet corner"]);
  await assert.rejects(
    validatePublicCafeReviewSelection(
      `test-cafe-${runId}`,
      [publicSettings.experienceKeywords[0]!.id],
      [],
    ),
    /no longer available/,
  );
  await assert.rejects(
    updateCafeEngagementManagement(profileId, fullInput({
      reviews: { enabled: true, campaignId: otherCampaignId },
    }), owner),
    /belonging to this Cafe/,
  );

  const availability = await getPublicCafeEngagement(`test-cafe-${runId}`);
  assert.equal(availability.wifiEnabled, true);
  assert.equal(availability.brandColor, "#253c68");
  assert.deepEqual(availability.guestTheme, { secondary: "#e0e7f5", accent: "#d7a64a", background: "#f5f7fc" });
  assert.equal(availability.games.ticTacToe, true);
  assert.equal(availability.games.memoryMatch, true);
  assert.equal(availability.reviewsEnabled, true);
  assert.equal(availability.offersEnabled, true);
  const publicOffers = await getPublicCafeOffers(`test-cafe-${runId}`, now);
  assert.deepEqual(publicOffers.offers.map((offer) => offer.title), ["Today"]);
  assert.equal(publicOffers.brandColor, "#253c68");
  assert.deepEqual(publicOffers.guestTheme, { secondary: "#e0e7f5", accent: "#d7a64a", background: "#f5f7fc" });

  const sharedKeywordsAfter = await db.select().from(keywordsTable).where(eq(keywordsTable.campaignId, campaignId));
  assert.deepEqual(sharedKeywordsAfter.map((keyword) => keyword.id), sharedKeywordsBefore.map((keyword) => keyword.id));
});

test("VIEW cannot edit, cross-organization owners cannot read, and open networks clear passwords", async () => {
  const valid = fullInput({
    wifi: { enabled: true, ssid: "Open Guest", networkType: "OPEN", passwordAction: "KEEP" },
  });
  await assert.rejects(updateCafeEngagementManagement(profileId, valid, viewer), /manager permission is required/);
  await assert.rejects(getCafeEngagementManagement(profileId, otherOwner), /Cafe profile not found/);

  const updated = await updateCafeEngagementManagement(profileId, valid, owner);
  assert.equal(updated.wifi.hasPassword, false);
  assert.deepEqual(await getPublicCafeWifiCredential(`test-cafe-${runId}`), {
    brandColor: "#253c68",
    guestTheme: { secondary: "#e0e7f5", accent: "#d7a64a", background: "#f5f7fc" },
    ssid: "Open Guest",
    networkType: "OPEN",
    password: null,
  });
});

test("secured Wi-Fi cannot be enabled without a guest password", async () => {
  await assert.rejects(
    updateCafeEngagementManagement(profileId, fullInput({
      wifi: { enabled: true, ssid: "Missing Secret", networkType: "SECURED", passwordAction: "CLEAR" },
    }), owner),
    /Add the guest Wi-Fi password/,
  );
});

test("scheduled offers require both a start and a one-time expiry", async () => {
  await assert.rejects(
    updateCafeEngagementManagement(profileId, fullInput({
      offersEnabled: true,
      offers: [{
        id: null,
        title: "Scheduled without expiry",
        summary: "This must not publish without an end.",
        terms: "",
        status: "PUBLISHED",
        scheduleType: "SCHEDULED",
        startsAt: new Date(now.getTime() + 60_000),
        endsAt: null,
        sortOrder: 0,
      }],
    }), owner),
    /need an expiry time/,
  );
});

test("public credentials are no-store and manager APIs return only the password-present flag", async () => {
  await updateCafeEngagementManagement(profileId, fullInput({
    wifi: { enabled: true, ssid: "Guest House", networkType: "SECURED", passwordAction: "SET", password: secretGuestPassword },
  }), owner);
  const guestResponse = await fetch(`${baseUrl}/v1/public/cafes/test-cafe-${runId}/wifi/credential`);
  assert.equal(guestResponse.status, 200);
  assert.match(guestResponse.headers.get("cache-control") ?? "", /no-store/);
  assert.equal(guestResponse.headers.get("pragma"), "no-cache");
  assert.equal((await guestResponse.json() as { password: string }).password, secretGuestPassword);

  const managementResponse = await fetch(`${baseUrl}/v1/cafe-restaurant/profiles/${profileId}/engagement`, {
    headers: { "x-cafe-test-user": owner.clerkUserId },
  });
  assert.equal(managementResponse.status, 200);
  const managementBody = await managementResponse.text();
  assert.match(managementBody, /"hasPassword":true/);
  assert.equal(managementBody.includes(secretGuestPassword), false);

  const viewerResponse = await fetch(`${baseUrl}/v1/cafe-restaurant/profiles/${profileId}/engagement`, {
    method: "PUT",
    headers: { "Content-Type": "application/json", "x-cafe-test-user": viewer.clerkUserId },
    body: JSON.stringify(fullInput({ wifi: { enabled: true, ssid: "Blocked", networkType: "OPEN", passwordAction: "KEEP" } })),
  });
  assert.equal(viewerResponse.status, 403);
});

test("Cafe review generation uses one shared reservation and preserves the factual prompt", async () => {
  const configured = await updateCafeEngagementManagement(profileId, fullInput({
    reviews: { enabled: true, campaignId },
    reviewKeywords: [
      { id: null, category: "PRODUCT_SERVICE", label: "Ginger tea", sortOrder: 0 },
      { id: null, category: "EXPERIENCE", label: "Long wait", sortOrder: 0 },
    ],
  }), owner);
  const productId = configured.reviewKeywords.find((keyword) => keyword.category === "PRODUCT_SERVICE")!.id;
  const experienceId = configured.reviewKeywords.find((keyword) => keyword.category === "EXPERIENCE")!.id;
  await db.update(organizationsTable).set({ aiQuota: 20 }).where(eq(organizationsTable.id, organizationId));
  const beforeQuota = (await db.select({ aiQuota: organizationsTable.aiQuota }).from(organizationsTable).where(eq(organizationsTable.id, organizationId)))[0]!.aiQuota;
  const sessionId = randomUUID();
  let providerCalls = 0;
  let capturedPrompt = "";
  openrouter.chat.completions.create = (async (request: Parameters<typeof originalOpenrouterCreate>[0]) => {
    providerCalls += 1;
    capturedPrompt = request.messages.map((message: (typeof request.messages)[number]) => String(message.content)).join("\n");
    return { choices: [{ message: { content: "The tea arrived cold and the wait felt long." } }] };
  }) as unknown as typeof openrouter.chat.completions.create;
  try {
    const response = await fetch(`${baseUrl}/v1/public/cafes/test-cafe-${runId}/reviews`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        sessionId,
        rating: 1,
        productServiceKeywordIds: [productId],
        experienceKeywordIds: [experienceId],
        note: "The tea arrived cold.",
      }),
    });
    assert.equal(response.status, 200);
    const body = await response.json() as { reviewText: string; remainingGenerations: number };
    assert.equal(body.reviewText, "The tea arrived cold and the wait felt long.");
    assert.equal(body.remainingGenerations, 2);
    assert.equal(providerCalls, 1);
    assert.match(capturedPrompt, /Never contradict it or turn criticism into praise/);
    assert.match(capturedPrompt, /Customer star rating: 1\/5/);
    assert.match(capturedPrompt, /Ginger tea \| Long wait/);
    assert.match(capturedPrompt, /The tea arrived cold/);
    assert.doesNotMatch(capturedPrompt, /a positive overall experience|friendly staff/i);

    const [session] = await db.select().from(cafeRestaurantReviewSessionsTable).where(eq(cafeRestaurantReviewSessionsTable.id, sessionId));
    assert.equal(session?.generationCount, 1);
    const generationReservations = await db.select().from(reviewGenerationReservationsTable).where(eq(reviewGenerationReservationsTable.sessionId, sessionId));
    assert.equal(generationReservations.length, 1);
    assert.equal(generationReservations[0]?.status, "SUCCEEDED");
    const [usageReservations] = await db.select().from(publicReviewUsageReservationsTable)
      .where(eq(publicReviewUsageReservationsTable.id, generationReservations[0]!.id));
    assert.equal(usageReservations?.usageAccountId, usageAccountId);
    assert.equal(usageReservations?.status, "SUCCEEDED");
    const [afterQuota] = await db.select({ aiQuota: organizationsTable.aiQuota }).from(organizationsTable).where(eq(organizationsTable.id, organizationId));
    assert.equal(afterQuota.aiQuota, beforeQuota - 1);
  } finally {
    openrouter.chat.completions.create = originalOpenrouterCreate;
  }
});

test("Cafe and campaign share the final monthly slot; deletion preserves the Cafe account", async () => {
  const { generatePublicReview, generatePublicCafeReview } = await import("./publicReviewService");
  const slug = `test-cafe-${runId}`;
  const { cafe } = await validatePublicCafeReviewSelection(slug, [], []);
  const options = { rating: 2, tone: "WARM" as const };
  const [period] = await db.update(publicReviewUsagePeriodsTable).set({ used: 599 })
    .where(eq(publicReviewUsagePeriodsTable.usageAccountId, usageAccountId)).returning();
  let calls = 0;
  openrouter.chat.completions.create = (async () => {
    calls++;
    return { choices: [{ message: { content: "Tea was cold." } }] };
  }) as unknown as typeof originalOpenrouterCreate;
  try {
    const results = await Promise.allSettled([
      generatePublicReview(slug, `cafe-review-${runId}`, randomUUID(), ["Tea"], options),
      generatePublicCafeReview({ ...cafe, lifetime:false }, randomUUID(), ["Tea"], options),
    ]);
    assert.equal(results.filter(r => r.status === "fulfilled").length, 1);
    assert.ok(results.some(r => r.status === "rejected" && r.reason.name === "PublicReviewUsageLimitError"));
    assert.equal(calls, 1);
    await db.delete(campaignsTable).where(eq(campaignsTable.id, campaignId));
    assert.equal((await getPublicCafeReviewSettings(slug)).aiDraftingAvailable, true);
    await db.delete(businessesTable).where(eq(businessesTable.id, businessId));
    const detached = (await validatePublicCafeReviewSelection(slug, [], [])).cafe;
    assert.equal(detached.businessId, null);
    assert.equal(detached.usageAccountId, usageAccountId);
    const session = randomUUID();
    const run = () => generatePublicCafeReview({ ...detached, lifetime:false }, session, ["Tea"], options);
    await assert.rejects(run(), /limit reached/);
    await db.update(publicReviewUsagePeriodsTable).set({ used: 0 }).where(eq(publicReviewUsagePeriodsTable.id, period.id));
    const outcomes = await Promise.allSettled(Array.from({length:5}, run));
    assert.equal(outcomes.filter(r => r.status === "fulfilled").length, 3);
    assert.equal(outcomes.filter(r => r.status === "rejected" && r.reason.name === "RegenerationLimitReachedError").length, 2);
    const manual = await createCafeRestaurantProfile({displayName:`Manual ${runId}`,googlePlaceId:`manual-${runId}`},owner);
    await publishCafeRestaurantProfile(manual.id,owner);
    await updateCafeEngagementManagement(manual.id,fullInput({reviews:{enabled:true,campaignId:null}}),owner);
    assert.equal((await getPublicCafeReviewSettings(manual.slug)).aiDraftingAvailable,false);
    // Synthetic administrator allocation only; no automatic grant in onboarding.
    const [account] = await db.insert(publicReviewUsageAccountsTable).values({organizationId}).returning();
    await db.update(cafeRestaurantProfilesTable).set({publicReviewUsageAccountId:account.id}).where(eq(cafeRestaurantProfilesTable.id,manual.id));
    const independent = (await validatePublicCafeReviewSelection(manual.slug,[],[])).cafe;
    assert.equal(independent.businessId,null);
    await assert.rejects(generatePublicCafeReview({...independent,lifetime:false},session,[],options), /not valid/);
    const attempt = () => generatePublicCafeReview({...independent,lifetime:false},manual.id,["Tea"],options);
    const success = openrouter.chat.completions.create;
    openrouter.chat.completions.create = (async () => {throw new Error("fixture failure")}) as unknown as typeof success;
    await assert.rejects(attempt(), /temporarily unavailable/);
    openrouter.chat.completions.create = success;
    assert.equal((await attempt()).remainingGenerations,2);
    const [manualUsage] = await db.select().from(publicReviewUsagePeriodsTable).where(eq(publicReviewUsagePeriodsTable.usageAccountId,account.id));
    assert.deepEqual([manualUsage.used,manualUsage.reserved],[1,0]);
    await assert.rejects(
      generatePublicCafeReview({...independent,organizationId:secondOrganizationId,lifetime:false},randomUUID(),[],options),
      /unavailable in this organization/,
    );

    const orderId = randomUUID();
    await db.insert(productOrdersTable).values({
      id:orderId, requestId:randomUUID(), productId:"QR_PDF", productName:"Fixture",
      amount:99900, shippingAmount:0, mode:"TEST", termsVersion:"fixture", paymentStatus:"PAID",
    });
    try {
      await db.insert(productEntitlementsTable).values({orderId,usageAccountId,mode:"TEST",businessId:null});
      await db.update(organizationsTable).set({aiQuota:0}).where(eq(organizationsTable.id,organizationId));
      await db.update(publicReviewUsagePeriodsTable).set({used:600}).where(eq(publicReviewUsagePeriodsTable.id,period.id));
      const settings = await getPublicCafeReviewSettings(slug);
      const response = await fetch(`${baseUrl}/v1/public/cafes/${slug}/reviews`, {
        method:"POST",headers:{"Content-Type":"application/json"},
        body:JSON.stringify({sessionId:randomUUID(),rating:1,
          productServiceKeywordIds:[settings.productServiceKeywords[0].id],
          experienceKeywordIds:[settings.experienceKeywords[0].id]}),
      });
      assert.equal(response.status,200);
      const [paid] = await db.select().from(publicReviewUsagePeriodsTable).where(eq(publicReviewUsagePeriodsTable.id,period.id));
      assert.deepEqual([paid.used,paid.reserved],[601,0]);
      const [org] = await db.select().from(organizationsTable).where(eq(organizationsTable.id,organizationId));
      assert.equal(org.aiQuota,0);
    } finally {
      await db.delete(productEntitlementsTable).where(eq(productEntitlementsTable.orderId,orderId));
      await db.delete(productOrdersTable).where(eq(productOrdersTable.id,orderId));
    }
  } finally { openrouter.chat.completions.create = originalOpenrouterCreate; }
});
