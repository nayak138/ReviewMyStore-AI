import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, before, test } from "node:test";
import type { Server } from "node:http";
import express from "express";
import { eq, inArray } from "drizzle-orm";
import {
  db, pool, usersTable, organizationsTable, businessesTable, campaignsTable,
  platformBusinessWorkspaceTable, platformBusinessAuditTable, platformBusinessStaffTable,
} from "@workspace/db";
import type { ManagedBusinessDetail } from "@workspace/api-zod";

const run = randomUUID();
const adminEmail = `platform-admin-${run}@example.com`;
// Synthetic test-process configuration only; never modify workspace secrets.
process.env.SUPER_ADMIN_EMAILS = adminEmail;
const clerkIds = { admin: `platform_admin_${run}`, owner: `platform_owner_${run}`, staff: `platform_staff_${run}` };
const businessId = randomUUID();
const userIds: string[] = [];
let ownerOrgId: string;
let agencyBusinessId: string;
let staffUserId: string;
let server: Server;
let base: string;
let priorWorkspaceId: string | undefined;
let managed: ManagedBusinessDetail;
const body = {
  requestId: businessId,
  business: {
    name: `Sharma Sweets ${run.slice(0, 8)}`, category: "Sweet shop",
    phone: "+91 98765 43210", googlePlaceId: `test_place_${run}`,
    website: "https://example.com", instagramUrl: "https://instagram.com/sharmasweets",
    facebookUrl: null, whatsappNumber: "+91 98765 43210", address: "Jaipur, Rajasthan",
  },
  campaign: {
    name: "Google Reviews", status: "ACTIVE",
    description: "Front counter",
    keywords: [{ label: "Fresh sweets", category: "PRODUCT_SERVICE" }, { label: "Helpful staff", category: "EXPERIENCE" }],
  },
};

async function request(path: string, actor: keyof typeof clerkIds | null, method = "GET", data?: unknown) {
  return fetch(`${base}${path}`, {
    method,
    headers: {
      ...(actor ? { "x-test-clerk-user": clerkIds[actor] } : {}),
      ...(data ? { "content-type": "application/json" } : {}),
    },
    ...(data ? { body: JSON.stringify(data) } : {}),
  });
}

before(async () => {
  const [workspace] = await db.select().from(platformBusinessWorkspaceTable);
  priorWorkspaceId = workspace?.organizationId;
  const [org] = await db.insert(organizationsTable).values({ name: "Agency fixture", slug: `agency-${run}` }).returning();
  ownerOrgId = org.id;
  for (const role of ["admin", "owner", "staff"] as const) {
    const [user] = await db.insert(usersTable).values({
      name: `Test ${role}`, email: role === "admin" ? adminEmail : `${role}-${run}@example.com`,
      role: role === "admin" ? "SUPER_ADMIN" : "OWNER",
      organizationId: role === "admin" ? null : org.id, clerkUserId: clerkIds[role],
    }).returning();
    userIds.push(user.id);
    if (role === "staff") staffUserId = user.id;
  }
  const [business] = await db.insert(businessesTable).values({
    name: "Unrelated agency business", category: "Cafe", slug: `agency-business-${run}`, organizationId: org.id,
  }).returning();
  agencyBusinessId = business.id;
  const { default: router } = await import("./platformBusinesses");
  const { default: tenantRouter } = await import("./businesses");
  const { default: adminRouter } = await import("./admin");
  const app = express();
  app.use(express.json());
  app.use((req, _res, next) => {
    const auth = Object.assign(() => ({ userId: req.header("x-test-clerk-user") ?? null, tokenType: "session_token" }),
      { [Symbol.for("@clerk/express.auth")]: true });
    Object.assign(req, { auth, log: { error() {}, info() {} } });
    next();
  });
  app.use(router, tenantRouter, adminRouter);
  server = app.listen(0);
  await new Promise<void>(resolve => server.once("listening", resolve));
  const address = server.address();
  if (!address || typeof address === "string") throw new Error("No test port");
  base = `http://127.0.0.1:${address.port}`;
});

after(async () => {
  server?.close();
  const ownedIds = [businessId];
  await db.delete(businessesTable).where(inArray(businessesTable.id, ownedIds));
  await db.delete(platformBusinessAuditTable).where(inArray(platformBusinessAuditTable.targetId, [...ownedIds, ...userIds]));
  await db.delete(usersTable).where(inArray(usersTable.id, userIds));
  await db.delete(organizationsTable).where(eq(organizationsTable.id, ownerOrgId));
  if (!priorWorkspaceId) {
    const [workspace] = await db.select().from(platformBusinessWorkspaceTable);
    if (workspace) {
      const remaining = await db.select({ id: businessesTable.id }).from(businessesTable)
        .where(eq(businessesTable.organizationId, workspace.organizationId)).limit(1);
      if (!remaining.length) {
        await db.delete(platformBusinessWorkspaceTable).where(eq(platformBusinessWorkspaceTable.organizationId, workspace.organizationId));
        await db.delete(organizationsTable).where(eq(organizationsTable.id, workspace.organizationId));
      }
    }
  }
  await pool.end();
});

test("anonymous and ungranted agency accounts cannot manage platform businesses", async () => {
  assert.equal((await request("/admin/managed-businesses", null)).status, 401);
  for (const actor of ["owner", "staff"] as const) {
    assert.equal((await request("/admin/managed-businesses", actor)).status, 403);
    assert.equal((await request("/admin/managed-businesses", actor, "POST", body)).status, 403);
    const access = await request("/admin/managed-business-access", actor);
    assert.deepEqual(await access.json(), { canManageBusinesses: false, canManageStaff: false });
  }
});

test("required fields, phone, URLs and blank keywords are validated before writes", async () => {
  for (const invalid of [
    { ...body, business: { ...body.business, name: " " } },
    { ...body, business: { ...body.business, phone: "" } },
    { ...body, business: { ...body.business, website: "javascript:alert(1)" } },
    { ...body, business: { ...body.business, whatsappNumber: "9876543210" } },
    { ...body, campaign: { ...body.campaign, keywords: [{ label: " ", category: "EXPERIENCE" }] } },
  ]) {
    assert.equal((await request("/admin/managed-businesses", "admin", "POST", invalid)).status, 400);
  }
  const rows = await db.select().from(businessesTable).where(eq(businessesTable.id, businessId));
  assert.equal(rows.length, 0);
});

test("Super Admin creates a platform-owned business, campaign and keywords atomically", async () => {
  const response = await request("/admin/managed-businesses", "admin", "POST", {
    ...body, organizationId: ownerOrgId, business: { ...body.business, organizationId: ownerOrgId },
  });
  assert.equal(response.status, 201, await response.clone().text());
  managed = await response.json() as ManagedBusinessDetail;
  assert.equal(managed.business.id, businessId);
  assert.notEqual(managed.business.organizationId, ownerOrgId);
  assert.equal(managed.business.phone, "+919876543210");
  assert.equal(managed.campaign.status, "ACTIVE");
  assert.equal(managed.keywords.length, 2);
  assert.match(managed.reviewPath, /^\/review\/sharma-sweets-/);
  const owners = await db.select().from(usersTable).where(eq(usersTable.organizationId, managed.business.organizationId));
  assert.equal(owners.length, 0);
});

test("retries and concurrent duplicate place submissions cannot duplicate resources", async () => {
  const attempts = await Promise.all([
    request("/admin/managed-businesses", "admin", "POST", body),
    request("/admin/managed-businesses", "admin", "POST", body),
    request("/admin/managed-businesses", "admin", "POST", { ...body, requestId: randomUUID() }),
  ]);
  assert.deepEqual(attempts.map(r => r.status), [201, 201, 409]);
  assert.equal((await attempts[0].json() as ManagedBusinessDetail).campaign.id, managed.campaign.id);
  const campaigns = await db.select().from(campaignsTable).where(eq(campaignsTable.businessId, businessId));
  assert.equal(campaigns.length, 1);
});

test("managed businesses are discoverable and survive list/detail reload", async () => {
  const response = await request(`/admin/managed-businesses?search=${encodeURIComponent(body.business.name)}`, "admin");
  assert.equal(response.status, 200);
  const list = await response.json() as { total: number; businesses: ManagedBusinessDetail[] };
  assert.equal(list.total, 1);
  assert.equal(list.businesses[0].business.id, businessId);
  assert.equal((await request("/admin/managed-businesses?page=0", "admin")).status, 400);
  const detail = await request(`/admin/managed-businesses/${businessId}`, "admin");
  assert.equal((await detail.json() as ManagedBusinessDetail).reviewPath, managed.reviewPath);
});

test("internal QR download fails clearly without an origin and produces a PDF when configured", async () => {
  process.env.PUBLIC_APP_ORIGIN = "";
  assert.equal((await request(`/admin/managed-businesses/${businessId}/qr.pdf`, "admin")).status, 503);
  process.env.PUBLIC_APP_ORIGIN = "https://example.test";
  const response = await request(`/admin/managed-businesses/${businessId}/qr.pdf`, "admin");
  assert.equal(response.status, 200);
  assert.match(response.headers.get("content-type") ?? "", /application\/pdf/);
  assert.match(response.headers.get("content-disposition") ?? "", /attachment;/);
  assert.equal(Buffer.from(await response.arrayBuffer()).subarray(0, 4).toString(), "%PDF");
});

test("saving contacts, campaign status and keywords keeps the public URL stable", async () => {
  const response = await request(`/admin/managed-businesses/${businessId}`, "admin", "PUT", {
    business: { ...body.business, name: "New shop name", website: null, instagramUrl: null, whatsappNumber: null },
    campaign: { ...body.campaign, name: "Counter standee", status: "DISABLED", keywords: [body.campaign.keywords[0]] },
  });
  assert.equal(response.status, 200, await response.clone().text());
  const updated = await response.json() as ManagedBusinessDetail;
  assert.equal(updated.reviewPath, managed.reviewPath);
  assert.equal(updated.business.website, null);
  assert.equal(updated.business.instagramUrl, null);
  assert.equal(updated.business.whatsappNumber, null);
  assert.equal(updated.campaign.status, "DISABLED");
  assert.equal(updated.keywords.length, 1);
  assert.equal(updated.keywords[0].id, managed.keywords[0].id);
});

test("platform and agency resources cannot be crossed through IDs or existing tenant routes", async () => {
  assert.equal((await request(`/admin/managed-businesses/${agencyBusinessId}`, "admin")).status, 404);
  assert.equal((await request(`/admin/managed-businesses/${agencyBusinessId}`, "admin", "PUT", body)).status, 404);
  assert.equal((await request(`/businesses/${businessId}`, "owner")).status, 404);
  assert.equal((await request(`/admin/managed-businesses/${businessId}/qr.pdf`, "owner")).status, 403);
});

test("platform tenant cannot be changed or claimed through agency administration", async () => {
  const id = managed.business.organizationId;
  assert.equal((await request(`/admin/agencies/${id}`, "admin", "PATCH", { status: "SUSPENDED" })).status, 404);
  assert.equal((await request(`/admin/agencies/${id}/invitations`, "admin", "POST", { email: `claim-${run}@example.com` })).status, 404);
  const portal = await request("/admin/portal", "admin");
  assert.equal(portal.status, 200, await portal.clone().text());
  const result = await portal.json() as { agencies: { id: string }[]; businesses: { id: string }[] };
  assert.ok(!result.agencies.some(a => a.id === id));
  assert.ok(!result.businesses.some(b => b.id === businessId));
});

test("explicit staff grants enable managed businesses but not global admin or staff grants", async () => {
  assert.equal((await request("/admin/platform-business-staff", "owner", "POST", { email: `staff-${run}@example.com` })).status, 403);
  const grant = await request("/admin/platform-business-staff", "admin", "POST", { email: `staff-${run}@example.com` });
  assert.equal(grant.status, 200);
  assert.equal((await request("/admin/managed-businesses", "staff")).status, 200);
  assert.equal((await request("/admin/portal", "staff")).status, 403);
  assert.equal((await request("/admin/platform-business-staff", "staff")).status, 403);
  assert.equal((await request("/admin/platform-business-staff", "staff", "POST", { email: `owner-${run}@example.com` })).status, 403);
  assert.equal((await request(`/admin/managed-businesses/${agencyBusinessId}`, "staff")).status, 404);
  const access = await request("/admin/managed-business-access", "staff");
  assert.deepEqual(await access.json(), { canManageBusinesses: true, canManageStaff: false });
  const [user] = await db.select().from(usersTable).where(eq(usersTable.id, staffUserId));
  assert.equal(user.role, "OWNER");
  assert.equal(user.organizationId, ownerOrgId);
});

test("suspension and revocation immediately prevent staff access", async () => {
  await db.update(usersTable).set({ status: "SUSPENDED" }).where(eq(usersTable.id, staffUserId));
  assert.equal((await request("/admin/managed-businesses", "staff")).status, 403);
  await db.update(usersTable).set({ status: "ACTIVE" }).where(eq(usersTable.id, staffUserId));
  assert.equal((await request(`/admin/platform-business-staff/${staffUserId}`, "admin", "DELETE")).status, 200);
  assert.equal((await request("/admin/managed-businesses", "staff")).status, 403);
  assert.equal((await request(`/admin/managed-businesses/${businessId}`, "staff", "PUT", body)).status, 403);
  const grants = await db.select().from(platformBusinessStaffTable).where(eq(platformBusinessStaffTable.userId, staffUserId));
  assert.equal(grants.length, 0);
});

test("business mutations and staff permission changes have durable audit records", async () => {
  const events = await db.select().from(platformBusinessAuditTable)
    .where(inArray(platformBusinessAuditTable.targetId, [businessId, staffUserId]));
  assert.deepEqual(events.map(e => e.action).sort(), ["BUSINESS_CREATED", "BUSINESS_UPDATED", "STAFF_GRANTED", "STAFF_REVOKED"]);
});
