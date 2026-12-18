import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, before, test } from "node:test";
import type { Server } from "node:http";
import express from "express";
import { eq, inArray } from "drizzle-orm";
import {
  db, pool, usersTable, organizationsTable, businessesTable, campaignsTable,
  platformBusinessWorkspaceTable, platformBusinessAuditTable, platformBusinessStaffTable, redirectLinksTable,
  productOrdersTable, productEntitlementsTable, scanEventsTable, privateFeedbackTable,
} from "@workspace/db";
import type { ManagedBusinessDetail } from "@workspace/api-zod";

const run = randomUUID();
const adminEmail = `platform-admin-${run}@example.com`;
// Synthetic test-process configuration only; never modify workspace secrets.
process.env.SUPER_ADMIN_EMAILS = adminEmail;
const clerkIds = { admin: `platform_admin_${run}`, owner: `platform_owner_${run}`, staff: `platform_staff_${run}` };
const businessId = randomUUID();
const secondBusinessId = randomUUID();
const firstOrderId = randomUUID();
const secondOrderId = randomUUID();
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
  const ownedIds = [businessId, secondBusinessId];
  await db.delete(privateFeedbackTable).where(inArray(privateFeedbackTable.businessId, ownedIds));
  await db.delete(scanEventsTable).where(inArray(scanEventsTable.businessId, ownedIds));
  await db.delete(productEntitlementsTable).where(inArray(productEntitlementsTable.businessId, ownedIds));
  await db.delete(productOrdersTable).where(inArray(productOrdersTable.id, [firstOrderId, secondOrderId]));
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
  assert.match(managed.reviewPath, /^\/r\/[A-Za-z0-9]{10}$/);
  const owners = await db.select().from(usersTable).where(eq(usersTable.organizationId, managed.business.organizationId));
  assert.equal(owners.length, 0);
});

test("Super Admin sees product analytics and private feedback separately by business", async () => {
  const secondBusinessResponse = await request("/admin/managed-businesses", "admin", "POST", {
    ...body,
    requestId: secondBusinessId,
    business: {
      ...body.business,
      name: `Another shop ${run.slice(0, 8)}`,
      googlePlaceId: `test_place_second_${run}`,
    },
  });
  assert.equal(secondBusinessResponse.status, 201, await secondBusinessResponse.clone().text());
  const secondManaged = await secondBusinessResponse.json() as ManagedBusinessDetail;

  const orderRows = [
    { id: firstOrderId, businessId, campaignId: managed.campaign.id, requestId: `request-${firstOrderId}` },
    { id: secondOrderId, businessId: secondBusinessId, campaignId: secondManaged.campaign.id, requestId: `request-${secondOrderId}` },
  ];
  for (const order of orderRows) {
    const [orderBusiness] = await db.select({
      publicReviewUsageAccountId: businessesTable.publicReviewUsageAccountId,
    }).from(businessesTable).where(eq(businessesTable.id, order.businessId)).limit(1);
    assert.ok(orderBusiness?.publicReviewUsageAccountId);
    await db.insert(productOrdersTable).values({
      ...order,
      productId: "QR_PDF",
      productName: "Standard QR PDF",
      amount: 99900,
      shippingAmount: 0,
      mode: "TEST",
      termsVersion: "analytics-test",
    });
    await db.insert(productEntitlementsTable).values({
      usageAccountId: orderBusiness.publicReviewUsageAccountId,
      businessId: order.businessId,
      orderId: order.id,
      mode: "TEST",
    });
  }

  const eventCounts = [
    { businessId, campaignId: managed.campaign.id, eventType: "QR_SCAN" as const, count: 2 },
    { businessId, campaignId: managed.campaign.id, eventType: "GOOGLE_REDIRECT" as const, count: 1 },
    { businessId, campaignId: managed.campaign.id, eventType: "REVIEW_GENERATED" as const, count: 3 },
    { businessId, campaignId: managed.campaign.id, eventType: "CALL_CLICK" as const, count: 4 },
    { businessId, campaignId: managed.campaign.id, eventType: "CONTACT_SAVED" as const, count: 5 },
    { businessId: secondBusinessId, campaignId: secondManaged.campaign.id, eventType: "QR_SCAN" as const, count: 7 },
    { businessId: secondBusinessId, campaignId: secondManaged.campaign.id, eventType: "GOOGLE_REDIRECT" as const, count: 6 },
    { businessId: secondBusinessId, campaignId: secondManaged.campaign.id, eventType: "REVIEW_GENERATED" as const, count: 5 },
    { businessId: secondBusinessId, campaignId: secondManaged.campaign.id, eventType: "CALL_CLICK" as const, count: 4 },
    { businessId: secondBusinessId, campaignId: secondManaged.campaign.id, eventType: "CONTACT_SAVED" as const, count: 3 },
  ];
  for (const event of eventCounts) {
    await db.insert(scanEventsTable).values(Array.from({ length: event.count }, () => ({
      eventType: event.eventType,
      organizationId: managed.business.organizationId,
      businessId: event.businessId,
      businessName: event.businessId === businessId ? managed.business.name : secondManaged.business.name,
      campaignId: event.campaignId,
      campaignName: event.campaignId === managed.campaign.id ? managed.campaign.name : secondManaged.campaign.name,
      redirectSuccess: true,
    })));
  }
  await db.insert(privateFeedbackTable).values([
    {
      organizationId: managed.business.organizationId,
      businessId,
      campaignId: managed.campaign.id,
      rating: 2,
      message: "The wait was longer than expected.",
      language: "en",
    },
    {
      organizationId: managed.business.organizationId,
      businessId: secondBusinessId,
      campaignId: secondManaged.campaign.id,
      rating: 1,
      message: "The service took too long.",
      language: "en",
    },
  ]);

  const firstResponse = await request(`/admin/product-analytics?businessId=${businessId}`, "admin");
  assert.equal(firstResponse.status, 200, await firstResponse.clone().text());
  const firstAnalytics = await firstResponse.json() as {
    businesses: { id: string }[];
    selectedBusinessId: string;
    summary: Record<string, number | string>;
    recentFeedback: { message: string; status: string; contact?: string }[];
  };
  // The shared platform workspace may already hold genuine Development
  // businesses, so assert this run's businesses are listed and the agency
  // business is not, rather than requiring an otherwise-empty workspace.
  const listedBusinessIds = new Set(firstAnalytics.businesses.map(item => item.id));
  assert.equal(listedBusinessIds.has(businessId), true);
  assert.equal(listedBusinessIds.has(secondBusinessId), true);
  assert.equal(listedBusinessIds.has(agencyBusinessId), false);
  assert.equal(firstAnalytics.selectedBusinessId, businessId);
  assert.equal(firstAnalytics.summary.estimatedQrScans, 2);
  assert.equal(firstAnalytics.summary.googleClickThroughs, 1);
  assert.equal(firstAnalytics.summary.reviewsGenerated, 3);
  assert.equal(firstAnalytics.summary.calls, 4);
  assert.equal(firstAnalytics.summary.contactsSaved, 5);
  assert.equal(firstAnalytics.summary.privateFeedback, 1);
  assert.equal(firstAnalytics.recentFeedback[0].message, "The wait was longer than expected.");
  assert.equal(firstAnalytics.recentFeedback[0].status, "NEW");
  assert.equal("contact" in firstAnalytics.recentFeedback[0], false);

  const secondResponse = await request(`/admin/product-analytics?businessId=${secondBusinessId}`, "admin");
  assert.equal(secondResponse.status, 200);
  const secondAnalytics = await secondResponse.json() as { summary: Record<string, number | string> };
  assert.equal(secondAnalytics.summary.estimatedQrScans, 7);
  assert.equal(secondAnalytics.summary.reviewsGenerated, 5);

  assert.equal((await request("/admin/product-analytics", null)).status, 401);
  assert.equal((await request("/admin/product-analytics", "owner")).status, 403);
  assert.equal((await request(`/admin/product-analytics?businessId=${agencyBusinessId}`, "admin")).status, 404);
  assert.equal((await request("/admin/product-analytics?businessId=not-a-uuid", "admin")).status, 400);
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
  // Existing businesses may not have a redirect row yet; visiting the list
  // should provision a stable short route before returning the copy link.
  await db.delete(redirectLinksTable).where(eq(redirectLinksTable.campaignId, managed.campaign.id));
  const response = await request(`/admin/managed-businesses?search=${encodeURIComponent(body.business.name)}`, "admin");
  assert.equal(response.status, 200);
  const list = await response.json() as { total: number; businesses: ManagedBusinessDetail[] };
  assert.equal(list.total, 1);
  assert.equal(list.businesses[0].business.id, businessId);
  assert.match(list.businesses[0].reviewPath, /^\/r\/[A-Za-z0-9]{10}$/);
  managed.reviewPath = list.businesses[0].reviewPath;
  assert.equal((await request("/admin/managed-businesses?page=0", "admin")).status, 400);
  const detail = await request(`/admin/managed-businesses/${businessId}`, "admin");
  assert.equal((await detail.json() as ManagedBusinessDetail).reviewPath, list.businesses[0].reviewPath);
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
