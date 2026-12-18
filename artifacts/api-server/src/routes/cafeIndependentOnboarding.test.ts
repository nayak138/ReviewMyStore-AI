import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import type { Server } from "node:http";
import type { AddressInfo } from "node:net";
import { after, before, test } from "node:test";
import express from "express";
import { eq } from "drizzle-orm";
import {
  businessesTable,
  cafeRestaurantProfilesTable,
  cafeRestaurantQrEventsTable,
  campaignsTable,
  db,
  organizationsTable,
  pool,
  redirectLinksTable,
  scanEventsTable,
  usersTable,
} from "@workspace/db";
import adminRouter from "./admin";
import cafeRestaurantRouter from "./cafeRestaurant";
import cafeRestaurantEngagementRouter from "./cafeRestaurantEngagement";
import cafeRestaurantMenuRouter from "./cafeRestaurantMenu";
import publicRedirectRouter from "./publicRedirect";
import { clerkClient } from "@clerk/express";
import { setCafeRestaurantSchemaReadinessProbeForTests } from "../services/cafeRestaurantSchemaReadiness";
import { setCafeInvitationDeliveryForTests } from "../services/cafeRestaurantService";
import { getOrCreateUserForClerkId, CafeInvitationRequiredError } from "../services/authService";
import { ensureCampaignQrLink } from "../services/redirectService";
import { assertIsolatedTestDatabase } from "../testSupport/isolatedTestDatabase.js";

const CLERK_AUTH_SYMBOL = Symbol.for("@clerk/express.auth");
const runId = randomUUID().slice(0, 8);

let server: Server;
let baseUrl = "";
const superAdminEmail = `super-${runId}@example.com`;
const previousSuperAdminEmails = process.env.SUPER_ADMIN_EMAILS;
let superAdminClerkId = `clerk-super-${runId}`;
let ownerClerkId = `clerk-owner-${runId}`;
let otherOwnerClerkId = `clerk-other-${runId}`;
let organizationId = "";
let otherOrganizationId = "";

async function request(
  path: string,
  options: {
    user?: string;
    method?: string;
    body?: unknown;
  } = {},
) {
  const headers: Record<string, string> = {};
  if (options.user) headers["x-test-clerk-user-id"] = options.user;
  if (options.body !== undefined) headers["content-type"] = "application/json";
  const response = await fetch(`${baseUrl}${path}`, {
    method: options.method ?? "GET",
    headers,
    body: options.body === undefined ? undefined : JSON.stringify(options.body),
  });
  const text = await response.text();
  let json: unknown = null;
  try {
    json = text ? JSON.parse(text) : null;
  } catch {
    json = text;
  }
  return { status: response.status, headers: response.headers, json, text };
}

before(async () => {
  await assertIsolatedTestDatabase(pool);
  process.env.SUPER_ADMIN_EMAILS = [previousSuperAdminEmails, superAdminEmail]
    .filter(Boolean)
    .join(",");
  setCafeRestaurantSchemaReadinessProbeForTests(async () => true);

  await db.insert(usersTable).values({
    organizationId: null,
    clerkUserId: superAdminClerkId,
    name: "Super Admin",
    email: superAdminEmail,
    role: "SUPER_ADMIN",
    status: "ACTIVE",
  });

  const [org] = await db
    .insert(organizationsTable)
    .values({
      name: `Independent Cafe Org ${runId}`,
      slug: `independent-cafe-org-${runId}`,
      status: "ACTIVE",
      businessesLimit: 1,
      // Explicitly rely on default cafeRestaurantsLimit = 0
    })
    .returning();
  organizationId = org.id;

  const [otherOrg] = await db
    .insert(organizationsTable)
    .values({
      name: `Other Cafe Org ${runId}`,
      slug: `other-cafe-org-${runId}`,
      status: "ACTIVE",
      cafeRestaurantsLimit: 2,
    })
    .returning();
  otherOrganizationId = otherOrg.id;

  await db.insert(usersTable).values([
    {
      organizationId,
      clerkUserId: ownerClerkId,
      name: "Agency Owner",
      email: `owner-${runId}@example.com`,
      role: "OWNER",
      status: "ACTIVE",
    },
    {
      organizationId: otherOrganizationId,
      clerkUserId: otherOwnerClerkId,
      name: "Other Owner",
      email: `other-owner-${runId}@example.com`,
      role: "OWNER",
      status: "ACTIVE",
    },
  ]);

  const app = express();
  app.use(express.json());
  app.use((req, _res, next) => {
    const clerkUserId = req.header("x-test-clerk-user-id") ?? null;
    const authFn = () => ({ userId: clerkUserId, tokenType: "session_token" });
    Object.assign(authFn, {
      [CLERK_AUTH_SYMBOL]: true,
    });
    (req as unknown as { auth: typeof authFn }).auth = authFn;
    (req as unknown as { log: { error: () => void; warn: () => void } }).log = {
      error: () => {},
      warn: () => {},
    };
    next();
  });
  app.use("/api/v1", adminRouter);
  app.use("/api/v1", cafeRestaurantRouter);
  app.use("/api/v1", cafeRestaurantEngagementRouter);
  app.use("/api/v1", cafeRestaurantMenuRouter);
  app.use("/api/v1", publicRedirectRouter);

  server = await new Promise<Server>((resolve) => {
    const s = app.listen(0, "127.0.0.1", () => resolve(s));
  });
  const addr = server.address() as AddressInfo;
  baseUrl = `http://127.0.0.1:${addr.port}`;
});

after(async () => {
  if (previousSuperAdminEmails === undefined) {
    delete process.env.SUPER_ADMIN_EMAILS;
  } else {
    process.env.SUPER_ADMIN_EMAILS = previousSuperAdminEmails;
  }
  setCafeRestaurantSchemaReadinessProbeForTests(undefined);
  if (server) {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
  for (const orgId of [organizationId, otherOrganizationId].filter(Boolean)) {
    await pool.query(
      "UPDATE redirect_links SET active = false, cafe_profile_id = NULL, campaign_id = NULL, retired_at = NOW() WHERE cafe_profile_id IN (SELECT id FROM cafe_restaurant_profiles WHERE organization_id = $1)",
      [orgId],
    );
    await db.delete(organizationsTable).where(eq(organizationsTable.id, orgId));
  }
  await db.delete(usersTable).where(eq(usersTable.clerkUserId, superAdminClerkId));
  await pool.end();
});

test("default-zero Cafe allowance blocks creation until Super Admin configures cafeRestaurantsLimit independently of businessesLimit", async () => {
  const blocked = await request("/api/v1/cafe-restaurant/profiles", {
    user: ownerClerkId,
    method: "POST",
    body: { displayName: "Blocked Cafe" },
  });
  assert.equal(blocked.status, 409);

  // Super Admin sets cafeRestaurantsLimit = 2 while businessesLimit stays 1
  const updateAgency = await request(`/api/v1/admin/agencies/${organizationId}`, {
    user: superAdminClerkId,
    method: "PATCH",
    body: { cafeRestaurantsLimit: 2 },
  });
  assert.equal(updateAgency.status, 200, JSON.stringify(updateAgency.json));
  assert.equal((updateAgency.json as { cafeRestaurantsLimit: number }).cafeRestaurantsLimit, 2);
  assert.equal((updateAgency.json as { businessesLimit: number }).businessesLimit, 1);

  // Owner creates 2 independent Cafes with zero Businesses in the agency
  const first = await request("/api/v1/cafe-restaurant/profiles", {
    user: ownerClerkId,
    method: "POST",
    body: {
      displayName: "Roastery One",
      address: "12 Coffee Lane, Bengaluru",
      phone: "+91 9876543210",
      googlePlaceId: "ChIJManualTestPlace123",
    },
  });
  assert.equal(first.status, 201);
  const firstProfile = first.json as {
    id: string;
    businessId: string | null;
    businessName: string | null;
    displayName: string;
    googlePlaceId: string | null;
    googlePlaceIdSource: string;
    googlePlaceVerifiedAt: string | null;
    googleRating: number | null;
    googleReviewCount: number | null;
  };
  assert.equal(firstProfile.businessId, null);
  assert.equal(firstProfile.businessName, null);
  assert.equal(firstProfile.googlePlaceId, "ChIJManualTestPlace123");
  assert.equal(firstProfile.googlePlaceIdSource, "MANUAL");
  assert.equal(firstProfile.googlePlaceVerifiedAt, null);
  assert.equal(firstProfile.googleRating, null);
  assert.equal(firstProfile.googleReviewCount, null);

  const second = await request("/api/v1/cafe-restaurant/profiles", {
    user: ownerClerkId,
    method: "POST",
    body: { displayName: "Roastery Two" },
  });
  assert.equal(second.status, 201);

  // 3rd Cafe exceeds allowance of 2
  const third = await request("/api/v1/cafe-restaurant/profiles", {
    user: ownerClerkId,
    method: "POST",
    body: { displayName: "Roastery Three" },
  });
  assert.equal(third.status, 409);

  // Reducing cafeRestaurantsLimit below existing count preserves existing Cafes
  const reduceLimit = await request(`/api/v1/admin/agencies/${organizationId}`, {
    user: superAdminClerkId,
    method: "PATCH",
    body: { cafeRestaurantsLimit: 1 },
  });
  assert.equal(reduceLimit.status, 200);
  const stillReadable = await request(`/api/v1/cafe-restaurant/profiles/${firstProfile.id}`, {
    user: ownerClerkId,
  });
  assert.equal(stillReadable.status, 200);

  // Restore allowance for later tests
  await request(`/api/v1/admin/agencies/${organizationId}`, {
    user: superAdminClerkId,
    method: "PATCH",
    body: { cafeRestaurantsLimit: 5 },
  });
});

test("independent Cafe publishes Cafe-owned contact/Place ID without verified ratings and allows direct Google Reviews without AI drafting", async () => {
  const created = await request("/api/v1/cafe-restaurant/profiles", {
    user: ownerClerkId,
    method: "POST",
    body: {
      displayName: "Saffron Solo",
      address: "42 Indiranagar, Bengaluru",
      phone: "+91 8000011111",
      website: "https://saffronsolo.example.com",
      googlePlaceId: "ChIJSoloManualPlace99",
    },
  });
  assert.equal(created.status, 201);
  const profile = created.json as { id: string; slug: string };

  // Enable Google Reviews without any Campaign
  const saveEngagement = await request(`/api/v1/cafe-restaurant/profiles/${profile.id}/engagement`, {
    user: ownerClerkId,
    method: "PUT",
    body: {
      wifi: { enabled: false, ssid: "", networkType: "SECURED", passwordAction: "KEEP" },
      games: { ticTacToeEnabled: false, memoryMatchEnabled: false },
      reviews: { enabled: true, campaignId: null },
      reviewKeywords: [{ category: "PRODUCT_SERVICE", label: "Filter coffee", sortOrder: 0 }],
      offersEnabled: false,
      offers: [],
    },
  });
  assert.equal(saveEngagement.status, 200);

  const pub = await request(`/api/v1/cafe-restaurant/profiles/${profile.id}/publish`, {
    user: ownerClerkId,
    method: "POST",
  });
  assert.equal(pub.status, 200);

  // Edit draft contact & Place ID without republishing — public page must retain published snapshot
  const draftEdit = await request(`/api/v1/cafe-restaurant/profiles/${profile.id}`, {
    user: ownerClerkId,
    method: "PATCH",
    body: {
      address: "99 Draft Only Road",
      googlePlaceId: "ChIJDraftOnlyPlace",
    },
  });
  assert.equal(draftEdit.status, 200);

  const publicRes = await request(`/api/v1/public/cafes/${profile.slug}`);
  assert.equal(publicRes.status, 200);
  const publicCafe = publicRes.json as {
    displayName: string;
    googleVerified: boolean;
    googleRating: number | null;
    googleReviewCount: number | null;
    businessContact: { address: string | null; googlePlaceId: string | null };
  };
  assert.equal(publicCafe.displayName, "Saffron Solo");
  assert.equal(publicCafe.googleVerified, false);
  assert.equal(publicCafe.googleRating, null);
  assert.equal(publicCafe.googleReviewCount, null);
  assert.equal(publicCafe.businessContact.address, "42 Indiranagar, Bengaluru");
  assert.equal(publicCafe.businessContact.googlePlaceId, "ChIJSoloManualPlace99");

  // Public Google Reviews settings work without Business or Campaign; AI drafting stays unavailable
  const reviewSettings = await request(`/api/v1/public/cafes/${profile.slug}/reviews`);
  assert.equal(reviewSettings.status, 200);
  const rs = reviewSettings.json as {
    googleReviewUrl: string;
    businessSlug: string | null;
    campaignSlug: string | null;
    aiDraftingAvailable: boolean;
  };
  assert.equal(
    rs.googleReviewUrl,
    "https://search.google.com/local/writereview?placeid=ChIJSoloManualPlace99",
  );
  assert.equal(rs.businessSlug, null);
  assert.equal(rs.campaignSlug, null);
  assert.equal(rs.aiDraftingAvailable, false);

  const draftAttempt = await request(`/api/v1/public/cafes/${profile.slug}/reviews`, {
    method: "POST",
    body: {
      sessionId: randomUUID(),
      rating: 5,
      productServiceKeywordIds: [],
      experienceKeywordIds: [],
    },
  });
  assert.equal(draftAttempt.status, 403);
  assert.equal((draftAttempt.json as { code: string }).code, "AI_DRAFTING_UNAVAILABLE");
});

test("Cafe QR code is stable across slug changes and unpublish/republish, logs Cafe QR scans separately, and tombstones permanently on delete", async () => {
  const created = await request("/api/v1/cafe-restaurant/profiles", {
    user: ownerClerkId,
    method: "POST",
    body: { displayName: "QR Lifecycle Cafe" },
  });
  assert.equal(created.status, 201);
  const profile = created.json as { id: string; slug: string };

  const qrRes = await request(`/api/v1/cafe-restaurant/profiles/${profile.id}/qr`, {
    user: ownerClerkId,
  });
  assert.equal(qrRes.status, 200);
  const qr = qrRes.json as { code: string; redirectPath: string; guestPath: string };
  assert.equal(qr.redirectPath, `/r/${qr.code}`);
  assert.equal(qr.guestPath, `/cafe/${profile.slug}`);

  // Cross-org owner cannot read or delete this Cafe's QR
  const crossQr = await request(`/api/v1/cafe-restaurant/profiles/${profile.id}/qr`, {
    user: otherOwnerClerkId,
  });
  assert.equal(crossQr.status, 404);
  const crossDel = await request(`/api/v1/cafe-restaurant/profiles/${profile.id}`, {
    user: otherOwnerClerkId,
    method: "DELETE",
  });
  assert.equal(crossDel.status, 404);

  // Unpublished Cafe QR returns 404
  const draftScan = await request(`/api/v1/public/redirect/${qr.code}/resolve`, {
    method: "POST",
    body: {},
  });
  assert.equal(draftScan.status, 404);

  // Publish -> QR resolves to /cafe/{slug} and logs cafe_restaurant_qr_events (not scan_events)
  await request(`/api/v1/cafe-restaurant/profiles/${profile.id}/publish`, {
    user: ownerClerkId,
    method: "POST",
  });
  const liveScan = await request(`/api/v1/public/redirect/${qr.code}/resolve`, {
    method: "POST",
    body: {},
  });
  assert.equal(liveScan.status, 200);
  assert.equal((liveScan.json as { targetPath: string }).targetPath, `/cafe/${profile.slug}`);

  const cafeQrEvents = await db
    .select()
    .from(cafeRestaurantQrEventsTable)
    .where(eq(cafeRestaurantQrEventsTable.profileId, profile.id));
  assert.equal(cafeQrEvents.length, 2);
  assert.deepEqual(
    cafeQrEvents.map((event) => event.redirectSuccess).sort(),
    ["SUCCESS", "UNAVAILABLE"],
  );

  // Rename slug & republish -> QR code stays identical and points to the new slug
  const newSlug = `qr-renamed-${runId}`;
  const renameRes = await request(`/api/v1/cafe-restaurant/profiles/${profile.id}`, {
    user: ownerClerkId,
    method: "PATCH",
    body: { slug: newSlug },
  });
  assert.equal(renameRes.status, 200);
  await request(`/api/v1/cafe-restaurant/profiles/${profile.id}/publish`, {
    user: ownerClerkId,
    method: "POST",
  });
  const qrAfterRename = await request(`/api/v1/cafe-restaurant/profiles/${profile.id}/qr`, {
    user: ownerClerkId,
  });
  assert.equal((qrAfterRename.json as { code: string }).code, qr.code);
  const renamedScan = await request(`/api/v1/public/redirect/${qr.code}/resolve`, {
    method: "POST",
    body: {},
  });
  assert.equal(renamedScan.status, 200);
  assert.equal((renamedScan.json as { targetPath: string }).targetPath, `/cafe/${newSlug}`);

  // Unpublish & republish preserves the same QR code
  await request(`/api/v1/cafe-restaurant/profiles/${profile.id}/unpublish`, {
    user: ownerClerkId,
    method: "POST",
  });
  assert.equal(
    (await request(`/api/v1/public/redirect/${qr.code}/resolve`, { method: "POST", body: {} })).status,
    404,
  );
  await request(`/api/v1/cafe-restaurant/profiles/${profile.id}/publish`, {
    user: ownerClerkId,
    method: "POST",
  });
  assert.equal(
    (await request(`/api/v1/public/redirect/${qr.code}/resolve`, { method: "POST", body: {} })).status,
    200,
  );

  const availability = (user: string, enabled: boolean) =>
    request(`/api/v1/cafe-restaurant/profiles/${profile.id}/availability`, {
      user, method: "PATCH", body: { enabled },
    });
  assert.equal((await availability(otherOwnerClerkId, false)).status, 404);
  assert.equal((await availability(superAdminClerkId, false)).status, 403);
  assert.equal((await availability(ownerClerkId, false)).status, 200);
  for (const suffix of ["", "/engagement", "/menu", "/reviews"]) {
    const hidden = await request(`/api/v1/public/cafes/${newSlug}${suffix}`);
    assert.equal(hidden.status, 404);
    assert.ok(!JSON.stringify(hidden.json).includes("QR Lifecycle Cafe"));
  }
  const resolve = () => request(`/api/v1/public/redirect/${qr.code}/resolve`, { method: "POST", body: {} });
  assert.equal((await resolve()).status, 404);
  assert.equal((await availability(ownerClerkId, true)).status, 200);
  assert.equal((await resolve()).status, 200);

  // Permanent deletion retires the QR code as a tombstone forever
  const delRes = await request(`/api/v1/cafe-restaurant/profiles/${profile.id}`, {
    user: ownerClerkId,
    method: "DELETE",
  });
  assert.equal(delRes.status, 204);
  const retained = await db.select().from(cafeRestaurantQrEventsTable)
    .where(eq(cafeRestaurantQrEventsTable.profileIdSnapshot, profile.id));
  assert.ok(retained.length > 0 && retained.every(event => event.profileId === null));

  const [tombstone] = await db
    .select()
    .from(redirectLinksTable)
    .where(eq(redirectLinksTable.code, qr.code));
  assert.ok(tombstone);
  assert.equal(tombstone.active, false);
  assert.equal(tombstone.cafeProfileId, null);
  assert.equal(tombstone.campaignId, null);
  assert.ok(tombstone.retiredAt instanceof Date);

  assert.equal(
    (await request(`/api/v1/public/redirect/${qr.code}/resolve`, { method: "POST", body: {} })).status,
    404,
  );

  // DB constraint rejects corrupt redirect_links rows
  await assert.rejects(
    () =>
      pool.query(
        "INSERT INTO redirect_links (code, target_type, active, campaign_id, cafe_profile_id, retired_at) VALUES ($1, 'CAFE', true, NULL, NULL, NOW())",
        [`bad-retired-${runId}`],
      ),
  );
  await assert.rejects(
    () =>
      pool.query(
        "INSERT INTO redirect_links (code, target_type, active, campaign_id, cafe_profile_id, retired_at) VALUES ($1, 'CAFE', true, NULL, NULL, NULL)",
        [`bad-empty-${runId}`],
      ),
  );
});

test("legacy Cafe survives deletion of its associated Business and existing Campaign QR codes remain unaffected", async () => {
  const [business] = await db
    .insert(businessesTable)
    .values({
      organizationId: otherOrganizationId,
      name: `Legacy Bistro ${runId}`,
      slug: `legacy-bistro-${runId}`,
      category: "Cafe",
      status: "ACTIVE",
      address: "10 Heritage Street",
      googlePlaceId: "ChIJLegacyPlace456",
    })
    .returning();

  const [campaign] = await db
    .insert(campaignsTable)
    .values({
      businessId: business.id,
      name: "Table Tent",
      slug: `table-tent-${runId}`,
      status: "ACTIVE",
    })
    .returning();

  const campaignQr = await ensureCampaignQrLink(campaign.id);

  // Verify existing campaign QR still resolves and records scan_events
  const campaignRedirect = await request(`/api/v1/public/redirect/${campaignQr.code}/resolve`, {
    method: "POST",
    body: {},
  });
  assert.equal(campaignRedirect.status, 200);
  assert.equal(
    (campaignRedirect.json as { targetPath: string }).targetPath,
    `/review/${business.slug}/${campaign.slug}`,
  );
  const campaignScans = await db
    .select()
    .from(scanEventsTable)
    .where(eq(scanEventsTable.campaignId, campaign.id));
  assert.equal(campaignScans.length, 1);

  // Create and publish a legacy-linked Cafe profile
  const created = await request("/api/v1/cafe-restaurant/profiles", {
    user: otherOwnerClerkId,
    method: "POST",
    body: { businessId: business.id },
  });
  assert.equal(created.status, 201);
  const cafe = created.json as { id: string; slug: string; businessId: string | null };
  assert.equal(cafe.businessId, business.id);

  await request(`/api/v1/cafe-restaurant/profiles/${cafe.id}/publish`, {
    user: otherOwnerClerkId,
    method: "POST",
  });
  const cafeQrRes = await request(`/api/v1/cafe-restaurant/profiles/${cafe.id}/qr`, {
    user: otherOwnerClerkId,
  });
  const cafeQr = cafeQrRes.json as { code: string };

  // Delete the legacy Business completely -> Cafe must remain published, manageable, and accessible via QR!
  await db.delete(businessesTable).where(eq(businessesTable.id, business.id));

  const [profileAfter] = await db
    .select()
    .from(cafeRestaurantProfilesTable)
    .where(eq(cafeRestaurantProfilesTable.id, cafe.id));
  assert.ok(profileAfter);
  assert.equal(profileAfter.businessId, null);

  const publicAfterDelete = await request(`/api/v1/public/cafes/${cafe.slug}`);
  assert.equal(publicAfterDelete.status, 200);
  assert.equal((publicAfterDelete.json as { displayName: string }).displayName, `Legacy Bistro ${runId}`);

  const qrAfterDelete = await request(`/api/v1/public/redirect/${cafeQr.code}/resolve`, {
    method: "POST",
    body: {},
  });
  assert.equal(qrAfterDelete.status, 200);
  assert.equal((qrAfterDelete.json as { targetPath: string }).targetPath, `/cafe/${cafe.slug}`);

  const manageAfterDelete = await request(`/api/v1/cafe-restaurant/profiles/${cafe.id}`, {
    user: otherOwnerClerkId,
  });
  assert.equal(manageAfterDelete.status, 200);
});

test("independent Cafe without businessId allows new CAFE_TEAM_MEMBER invitation provisioning and guards stray owner login", async () => {
  const created = await request("/api/v1/cafe-restaurant/profiles", {
    user: ownerClerkId,
    method: "POST",
    body: { displayName: `Standalone Team Cafe ${runId}` },
  });
  assert.equal(created.status, 201);
  const cafe = created.json as { id: string; businessId: string | null };
  assert.equal(cafe.businessId, null);

  let rawToken = "";
  const originalGetUser = clerkClient.users.getUser;
  setCafeInvitationDeliveryForTests(async ({ joinUrl }) => {
    rawToken = joinUrl.split("/").pop() ?? "";
    return { sent: true };
  });
  try {
    const inviteeEmail = `standalone-mgr-${runId}@example.com`;
    const inviteeClerkId = `clerk-standalone-mgr-${runId}`;
    clerkClient.users.getUser = (async (id: string) => {
      assert.equal(id, inviteeClerkId);
      return {
        id: inviteeClerkId,
        firstName: "Standalone",
        lastName: "Manager",
        primaryEmailAddressId: "email_1",
        emailAddresses: [
          { id: "email_1", emailAddress: inviteeEmail, verification: { status: "verified" } },
        ],
      } as unknown as Awaited<ReturnType<typeof clerkClient.users.getUser>>;
    }) as typeof clerkClient.users.getUser;

    const inviteRes = await request(`/api/v1/cafe-restaurant/profiles/${cafe.id}/invitations`, {
      user: ownerClerkId,
      method: "POST",
      body: { email: inviteeEmail, permission: "MANAGE" },
    });
    assert.equal(inviteRes.status, 201);
    assert.ok(rawToken.length > 10);

    // Without the token, pending standalone Cafe invitation blocks accidental owner provisioning
    await assert.rejects(
      getOrCreateUserForClerkId(inviteeClerkId),
      CafeInvitationRequiredError,
    );

    // With the token, provisioning succeeds as CAFE_TEAM_MEMBER even with businessId = null
    const provisioned = await getOrCreateUserForClerkId(inviteeClerkId, {
      cafeInvitationToken: rawToken,
      requireCafeInvitation: true,
    });
    assert.equal(provisioned.role, "CAFE_TEAM_MEMBER");
    assert.equal(provisioned.organizationId, organizationId);
  } finally {
    clerkClient.users.getUser = originalGetUser;
    setCafeInvitationDeliveryForTests(undefined);
  }
});
