import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, before, test } from "node:test";
import express from "express";
import type { Server } from "node:http";
import { eq } from "drizzle-orm";
import {
  businessesTable,
  cafeRestaurantMembershipsTable,
  cafeRestaurantProfilesTable,
  db,
  type User,
  organizationsTable,
  pool,
  usersTable,
} from "@workspace/db";
import {
  createCafeRestaurantProfile,
  getPublicCafeRestaurant,
  publishCafeRestaurantProfile,
  setCafeInvitationDeliveryForTests,
  unpublishCafeRestaurantProfile,
  updateCafeRestaurantProfile,
} from "../services/cafeRestaurantService";
import { setCafeRestaurantSchemaReadinessProbeForTests } from "../services/cafeRestaurantSchemaReadiness";

const runId = randomUUID().replaceAll("-", "").slice(0, 12);
const ownerClerkId = `cafe-test-owner-${runId}`;
const otherOwnerClerkId = `cafe-test-other-owner-${runId}`;
const viewerClerkId = `cafe-test-viewer-${runId}`;
const managerClerkId = `cafe-test-manager-${runId}`;
const inviteeClerkId = `cafe-test-invitee-${runId}`;

let organizationId = "";
let otherOrganizationId = "";
let viewerId = "";
let managerId = "";
let inviteeId = "";
let firstProfileId = "";
let secondProfileId = "";
let server: Server;
let base = "";
let owner: User;
let viewer: User;
let manager: User;
let invitee: User;
let firstBusinessId = "";

before(async () => {
  setCafeInvitationDeliveryForTests(async () => ({ sent: true }));

  const [organization] = await db
    .insert(organizationsTable)
    .values({
      name: `Cafe Module Test ${runId}`,
      slug: `cafe-module-test-${runId}`,
      status: "ACTIVE",
      cafeRestaurantsLimit: 10,
    })
    .returning();
  organizationId = organization.id;

  [owner] = await db
    .insert(usersTable)
    .values({
      organizationId,
      clerkUserId: ownerClerkId,
      name: "Cafe Test Owner",
      email: `cafe-owner-${runId}@example.com`,
      role: "OWNER",
      status: "ACTIVE",
    })
    .returning();
  [viewer] = await db
    .insert(usersTable)
    .values({
      organizationId,
      clerkUserId: viewerClerkId,
      name: "Cafe Test Viewer",
      email: `cafe-viewer-${runId}@example.com`,
      role: "CAFE_TEAM_MEMBER",
      status: "ACTIVE",
    })
    .returning();
  [manager] = await db
    .insert(usersTable)
    .values({
      organizationId,
      clerkUserId: managerClerkId,
      name: "Cafe Test Manager",
      email: `cafe-manager-${runId}@example.com`,
      role: "CAFE_TEAM_MEMBER",
      status: "ACTIVE",
    })
    .returning();
  [invitee] = await db
    .insert(usersTable)
    .values({
      organizationId,
      clerkUserId: inviteeClerkId,
      name: "Cafe Test Invitee",
      email: `cafe-invitee-${runId}@example.com`,
      role: "CAFE_TEAM_MEMBER",
      status: "ACTIVE",
    })
    .returning();
  viewerId = viewer.id;
  managerId = manager.id;
  inviteeId = invitee.id;

  const businesses = await Promise.all(
    ["First", "Second"].map((label) =>
      db
        .insert(businessesTable)
        .values({
          organizationId,
          name: `${label} Cafe ${runId}`,
          category: "Food and Beverage",
          slug: `${label.toLowerCase()}-cafe-${runId}`,
          status: "ACTIVE",
          address: `${label} Street, Test City`,
          phone: "+911234567890",
          brandColor: "#315e4c",
          welcomeMessage: "Welcome to our test cafe",
        })
        .returning(),
    ),
  );
  firstBusinessId = businesses[0][0].id;
  const secondBusinessId = businesses[1][0].id;
  const firstProfile = await createCafeRestaurantProfile(
    { businessId: firstBusinessId },
    owner,
  );
  const secondProfile = await createCafeRestaurantProfile(
    { businessId: secondBusinessId },
    owner,
  );
  firstProfileId = firstProfile.id;
  secondProfileId = secondProfile.id;

  await db.insert(cafeRestaurantMembershipsTable).values([
    {
      organizationId,
      profileId: firstProfileId,
      userId: viewerId,
      permission: "VIEW",
    },
    {
      organizationId,
      profileId: firstProfileId,
      userId: managerId,
      permission: "MANAGE",
    },
  ]);

  const [otherOrganization] = await db
    .insert(organizationsTable)
    .values({
      name: `Other Cafe Agency ${runId}`,
      slug: `other-cafe-agency-${runId}`,
      status: "ACTIVE",
      cafeRestaurantsLimit: 10,
    })
    .returning();
  otherOrganizationId = otherOrganization.id;

  await db.insert(usersTable).values({
    organizationId: otherOrganizationId,
    clerkUserId: otherOwnerClerkId,
    name: "Other Agency Owner",
    email: `other-cafe-owner-${runId}@example.com`,
    role: "OWNER",
    status: "ACTIVE",
  });

  const [
    { default: authRouter },
    { default: cafeRouter },
    { default: businessesRouter },
  ] = await Promise.all([
    import("./auth.ts"),
    import("./cafeRestaurant.ts"),
    import("./businesses.ts"),
  ]);
  const app = express();
  app.use(express.json());
  app.use((req, _res, next) => {
    const clerkUserId = req.header("x-test-clerk-user") ?? null;
    const authFn = () => ({ userId: clerkUserId, tokenType: "session_token" });
    Object.assign(authFn, {
      [Symbol.for("@clerk/express.auth")]: true,
    });
    (req as unknown as { auth: typeof authFn }).auth = authFn;
    (req as unknown as { log: { error: () => void; warn: () => void } }).log = {
      error: () => {},
      warn: () => {},
    };
    next();
  });
  app.use("/v1", authRouter);
  app.use("/v1", cafeRouter);
  app.use("/v1", businessesRouter);
  await new Promise<void>((resolve, reject) => {
    server = app.listen(0, () => resolve());
    server.once("error", reject);
  });
  const address = server.address();
  if (!address || typeof address === "string") {
    throw new Error("Could not determine Cafe test server address");
  }
  base = `http://127.0.0.1:${address.port}`;
});

after(async () => {
  server?.close();
  setCafeInvitationDeliveryForTests(undefined);
  setCafeRestaurantSchemaReadinessProbeForTests(undefined);
  if (organizationId) {
    await pool.query(
      "UPDATE redirect_links SET active = false, cafe_profile_id = NULL, campaign_id = NULL, retired_at = NOW() WHERE cafe_profile_id IN (SELECT id FROM cafe_restaurant_profiles WHERE organization_id = $1)",
      [organizationId],
    );
    await db
      .delete(organizationsTable)
      .where(eq(organizationsTable.id, organizationId));
  }
  if (otherOrganizationId) {
    await pool.query(
      "UPDATE redirect_links SET active = false, cafe_profile_id = NULL, campaign_id = NULL, retired_at = NOW() WHERE cafe_profile_id IN (SELECT id FROM cafe_restaurant_profiles WHERE organization_id = $1)",
      [otherOrganizationId],
    );
    await db
      .delete(organizationsTable)
      .where(eq(organizationsTable.id, otherOrganizationId));
  }
  await pool.end();
});

function request(
  path: string,
  options: {
    user?: string;
    method?: string;
    body?: unknown;
  } = {},
) {
  return fetch(`${base}${path}`, {
    method: options.method ?? "GET",
    headers: {
      "Content-Type": "application/json",
      ...(options.user ? { "x-test-clerk-user": options.user } : {}),
    },
    ...(options.body === undefined
      ? {}
      : { body: JSON.stringify(options.body) }),
  });
}

test("Cafe accounts see only assigned profiles and cannot use agency APIs", async () => {
  const listResponse = await request("/v1/cafe-restaurant/profiles", {
    user: viewerClerkId,
  });
  assert.equal(listResponse.status, 200);
  const list = (await listResponse.json()) as {
    profiles: Array<{ id: string; canManage: boolean; canManageTeam: boolean }>;
  };
  assert.deepEqual(list.profiles.map((profile) => profile.id), [firstProfileId]);
  assert.equal(list.profiles[0]?.canManage, false);
  assert.equal(list.profiles[0]?.canManageTeam, false);

  const hiddenProfile = await request(
    `/v1/cafe-restaurant/profiles/${secondProfileId}`,
    { user: viewerClerkId },
  );
  assert.equal(hiddenProfile.status, 404);

  const agencyBusinessList = await request("/v1/businesses", {
    user: viewerClerkId,
  });
  assert.equal(agencyBusinessList.status, 403);
  assert.equal(
    (await agencyBusinessList.json() as { code: string }).code,
    "CAFE_WORKSPACE_ONLY",
  );
});

test("Cafe permissions separate profile management from team administration", async () => {
  const viewPatch = await request(
    `/v1/cafe-restaurant/profiles/${firstProfileId}`,
    {
      user: viewerClerkId,
      method: "PATCH",
      body: { displayName: "Should not save" },
    },
  );
  assert.equal(viewPatch.status, 403);

  const managerPatch = await request(
    `/v1/cafe-restaurant/profiles/${firstProfileId}`,
    {
      user: managerClerkId,
      method: "PATCH",
      body: { displayName: "Manager Updated Cafe" },
    },
  );
  assert.equal(managerPatch.status, 200);
  assert.equal(
    ((await managerPatch.json()) as { displayName: string }).displayName,
    "Manager Updated Cafe",
  );

  const managerTeamList = await request(
    `/v1/cafe-restaurant/profiles/${firstProfileId}/team`,
    { user: managerClerkId },
  );
  assert.equal(managerTeamList.status, 403);
  const path = `/v1/cafe-restaurant/profiles/${firstProfileId}`;
  process.env.PUBLIC_APP_ORIGIN = "https://cafe-qr.example.test";
  for (const user of [managerClerkId, viewerClerkId]) {
    assert.equal((await request(path, { user, method: "DELETE" })).status, 403);
    assert.equal((await request(`${path}/availability`, { user, method: "PATCH", body: { enabled: true } })).status,
      user === managerClerkId ? 200 : 403);
    for (const format of ["png", "svg", "pdf"]) {
      const file = await request(`${path}/qr/download/${format}`, { user });
      assert.equal(file.status, user === managerClerkId ? 200 : 403);
      if (file.ok) {
        assert.ok(file.headers.get("content-disposition")?.includes(`.${format}`));
        assert.ok((await file.arrayBuffer()).byteLength > 100);
      }
    }
  }
  assert.equal((await request(`${path}/qr/preview`, { user: managerClerkId })).status, 200);
});

test("agency owners have separate five-seat limits for each Cafe", async () => {
  for (let index = 0; index < 5; index += 1) {
    const response = await request(
      `/v1/cafe-restaurant/profiles/${secondProfileId}/invitations`,
      {
        user: ownerClerkId,
        method: "POST",
        body: {
          email: `seat-${index}-${runId}@example.com`,
          permission: "VIEW",
        },
      },
    );
    assert.equal(response.status, 201);
  }

  const fullTeam = await request(
    `/v1/cafe-restaurant/profiles/${secondProfileId}/team`,
    { user: ownerClerkId },
  );
  assert.equal(fullTeam.status, 200);
  const team = (await fullTeam.json()) as {
    seatLimit: number;
    seatsUsed: number;
  };
  assert.equal(team.seatLimit, 5);
  assert.equal(team.seatsUsed, 5);

  const sixthSeat = await request(
    `/v1/cafe-restaurant/profiles/${secondProfileId}/invitations`,
    {
      user: ownerClerkId,
      method: "POST",
      body: {
        email: `seat-six-${runId}@example.com`,
        permission: "VIEW",
      },
    },
  );
  assert.equal(sixthSeat.status, 409);

  const otherCafeSeat = await request(
    `/v1/cafe-restaurant/profiles/${firstProfileId}/invitations`,
    {
      user: ownerClerkId,
      method: "POST",
      body: {
        email: `another-cafe-${runId}@example.com`,
        permission: "VIEW",
      },
    },
  );
  assert.equal(otherCafeSeat.status, 201);
});

test("Cafe invitation acceptance creates an isolated membership", async () => {
  const inviteResponse = await request(
    `/v1/cafe-restaurant/profiles/${firstProfileId}/invitations`,
    {
      user: ownerClerkId,
      method: "POST",
      body: {
        email: invitee.email,
        permission: "MANAGE",
      },
    },
  );
  assert.equal(inviteResponse.status, 201);
  const invite = (await inviteResponse.json()) as {
    invitation: { joinPath: string };
  };
  const token = invite.invitation.joinPath.split("/").at(-1);
  assert.ok(token);

  const acceptResponse = await request("/v1/cafe-team/accept", {
    user: inviteeClerkId,
    method: "POST",
    body: { token },
  });
  assert.equal(acceptResponse.status, 200);
  const membership = await db
    .select()
    .from(cafeRestaurantMembershipsTable)
    .where(eq(cafeRestaurantMembershipsTable.userId, inviteeId));
  assert.equal(membership.length, 1);
  assert.equal(membership[0]?.profileId, firstProfileId);
  assert.equal(membership[0]?.permission, "MANAGE");
});

test("published Cafe pages expose a snapshot and unpublish hides it", async () => {
  const theme = { secondary: "#e8efdd", accent: "#f6a500", background: "#faf9f5", coverPosition: 75 };
  await updateCafeRestaurantProfile(firstProfileId, { guestTheme: theme }, owner);
  await assert.rejects(() => updateCafeRestaurantProfile(firstProfileId, { guestTheme: { ...theme, accent: "not-a-colour" } }, owner));
  await assert.rejects(() => updateCafeRestaurantProfile(firstProfileId, { guestTheme: { ...theme, coverPosition: 101 } }, owner));
  const profile = await publishCafeRestaurantProfile(firstProfileId, owner);
  assert.equal(profile.status, "PUBLISHED");
  const publicCafe = await getPublicCafeRestaurant(profile.slug);
  const hours = (["MONDAY","TUESDAY","WEDNESDAY","THURSDAY","FRIDAY","SATURDAY","SUNDAY"] as const)
    .map((day, i) => ({ day, closed: i > 0, opensAt: i ? null : "21:30", closesAt: i ? null : "01:00" }));
  assert.equal(publicCafe.operatingHours, null);
  for (const invalid of [hours.slice(1), hours.map(() => hours[0]), hours.map(h => ({...h, closesAt:h.opensAt}))]) {
    await assert.rejects(updateCafeRestaurantProfile(firstProfileId, { operatingHours: invalid }, manager), /opening-hours/);
  }
  await updateCafeRestaurantProfile(firstProfileId, { operatingHours: hours }, manager);
  assert.equal((await getPublicCafeRestaurant(profile.slug)).operatingHours, null);
  await publishCafeRestaurantProfile(firstProfileId, owner);
  await updateCafeRestaurantProfile(firstProfileId, { operatingHours: null }, manager);
  assert.deepEqual((await getPublicCafeRestaurant(profile.slug)).operatingHours, hours);
  assert.deepEqual(publicCafe.guestTheme, theme);
  // Updating the legacy business row alone must not confer verified Google ratings on the Cafe page.
  await db.update(businessesTable).set({ googleRating: 4.6, googleReviewCount: 328 }).where(eq(businessesTable.id, firstBusinessId));
  const unverified = await getPublicCafeRestaurant(profile.slug);
  assert.equal(unverified.googleRating, null);
  assert.equal(unverified.googleReviewCount, null);
  // Only genuine Google-data provenance on the Cafe profile itself is displayed after publish.
  await db
    .update(cafeRestaurantProfilesTable)
    .set({
      googleRating: 4.6,
      googleReviewCount: 328,
      googleMetricsSource: "GOOGLE_PLACES_RESPONSE",
      googlePlaceVerifiedAt: new Date(),
    })
    .where(eq(cafeRestaurantProfilesTable.id, firstProfileId));
  await publishCafeRestaurantProfile(firstProfileId, owner);
  const rated = await getPublicCafeRestaurant(profile.slug);
  assert.equal(rated.googleRating, 4.6);
  assert.equal(rated.googleReviewCount, 328);
  assert.equal(rated.googleVerified, true);
  await updateCafeRestaurantProfile(firstProfileId, { guestTheme: { ...theme, accent: "#aabbcc" } }, owner);
  assert.deepEqual((await getPublicCafeRestaurant(profile.slug)).guestTheme, theme);
  assert.equal(publicCafe.displayName, "Manager Updated Cafe");

  await updateCafeRestaurantProfile(
    firstProfileId,
    { displayName: "Draft after publish" },
    owner,
  );
  assert.equal(
    (await getPublicCafeRestaurant(profile.slug)).displayName,
    "Manager Updated Cafe",
  );

  const [stored] = await db.select().from(cafeRestaurantProfilesTable).where(eq(cafeRestaurantProfilesTable.id, firstProfileId));
  assert.ok(stored.publishedSnapshot);
  try {
    await db.update(cafeRestaurantProfilesTable).set({
      coverObjectPath: "/objects/test-draft-cover",
      logoObjectPath: "/objects/test-draft-logo",
      publishedSnapshot: { ...stored.publishedSnapshot, coverObjectPath: "/objects/test-published-cover", logoObjectPath: "/objects/test-published-logo" },
    }).where(eq(cafeRestaurantProfilesTable.id, firstProfileId));
    await assert.rejects(() => updateCafeRestaurantProfile(firstProfileId, { clearCover: true, clearLogo: true }, viewer));
    const cleared = await updateCafeRestaurantProfile(firstProfileId, { clearCover: true, clearLogo: true }, owner);
    assert.equal(cleared.coverUrl, null);
    assert.equal(cleared.logoUrl, null);
    const stillPublished = await getPublicCafeRestaurant(profile.slug);
    assert.ok(stillPublished.coverUrl);
    assert.ok(stillPublished.logoUrl);
  } finally {
    await db.update(cafeRestaurantProfilesTable).set({ coverObjectPath: stored.coverObjectPath, logoObjectPath: stored.logoObjectPath, publishedSnapshot: stored.publishedSnapshot }).where(eq(cafeRestaurantProfilesTable.id, firstProfileId));
  }
  await unpublishCafeRestaurantProfile(firstProfileId, owner);
  await assert.rejects(
    () => getPublicCafeRestaurant(profile.slug),
    /Published Cafe page not found/,
  );
});

test("Cafe profiles seed module data without changing business records", async () => {
  const business = await db
    .select({
      name: businessesTable.name,
      address: businessesTable.address,
      brandColor: businessesTable.brandColor,
      welcomeMessage: businessesTable.welcomeMessage,
    })
    .from(businessesTable)
    .where(eq(businessesTable.id, firstBusinessId))
    .limit(1);
  assert.equal(business.length, 1);
  assert.equal(business[0]?.address, "First Street, Test City");
  assert.equal(business[0]?.brandColor, "#315e4c");
  assert.equal(business[0]?.welcomeMessage, "Welcome to our test cafe");
});

test("other organizations cannot read, modify, or manage another agency's Cafe profile", async () => {
  const getResp = await request(
    `/v1/cafe-restaurant/profiles/${firstProfileId}`,
    { user: otherOwnerClerkId },
  );
  assert.equal(getResp.status, 404);

  const patchResp = await request(
    `/v1/cafe-restaurant/profiles/${firstProfileId}`,
    {
      user: otherOwnerClerkId,
      method: "PATCH",
      body: { displayName: "Cross-tenant tamper" },
    },
  );
  assert.equal(patchResp.status, 404);

  const teamResp = await request(
    `/v1/cafe-restaurant/profiles/${firstProfileId}/team`,
    { user: otherOwnerClerkId },
  );
  assert.equal(teamResp.status, 404);

  const createForForeignBusiness = await request(
    "/v1/cafe-restaurant/profiles",
    {
      user: otherOwnerClerkId,
      method: "POST",
      body: { businessId: firstBusinessId },
    },
  );
  assert.equal(createForForeignBusiness.status, 404);
});

test("existing auth and business APIs keep working when Cafe schema is absent", async () => {
  setCafeRestaurantSchemaReadinessProbeForTests(async () => false);
  try {
    const meResp = await request("/v1/auth/me", { user: ownerClerkId });
    assert.equal(meResp.status, 200);

    const bizResp = await request("/v1/businesses", { user: ownerClerkId });
    assert.equal(bizResp.status, 200);

    const cafeResp = await request("/v1/cafe-restaurant/profiles", {
      user: ownerClerkId,
    });
    assert.equal(cafeResp.status, 503);
    assert.equal(
      ((await cafeResp.json()) as { code: string }).code,
      "CAFE_RESTAURANT_SCHEMA_NOT_READY",
    );
  } finally {
    setCafeRestaurantSchemaReadinessProbeForTests(undefined);
  }
});
