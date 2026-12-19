import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { randomUUID } from "node:crypto";
import express from "express";
import type { Server } from "node:http";
import { eq, inArray } from "drizzle-orm";
import {
  businessesTable,
  db,
  organizationsTable,
  pool,
  productEntitlementsTable,
  productOrdersTable,
  publicReviewUsageAccountsTable,
  publicReviewUsagePeriodsTable,
  usersTable,
} from "@workspace/db";
import { allowlistSuperAdminEmailsForTest } from "../testSupport/superAdminAllowlist";

const runId = randomUUID().slice(0, 8);
// SUPER_ADMIN fixtures must be allowlisted, exactly like real Super Admins.
const restoreSuperAdminAllowlist = allowlistSuperAdminEmailsForTest(`admin-guard-admin-${runId}@example.com`);
const ownerClerkId = `user_admin_guard_owner_${runId}`;
const adminClerkId = `user_admin_guard_admin_${runId}`;
let ownerId: string;
let adminId: string;
let businessId: string;
let organizationId: string;
let server: Server;
let baseUrl: string;
const portalErrors: unknown[] = [];

before(async () => {
  const [organization] = await db
    .insert(organizationsTable)
    .values({
      name: `Admin Guard Agency ${runId}`,
      slug: `admin-guard-agency-${runId}`,
    })
    .returning();
  organizationId = organization.id;
  const [owner] = await db
    .insert(usersTable)
    .values({
      organizationId: organization.id,
      clerkUserId: ownerClerkId,
      name: "Regular Agency Owner",
      email: `admin-guard-owner-${runId}@example.com`,
      role: "OWNER",
      status: "ACTIVE",
    })
    .returning();
  const [business] = await db
    .insert(businessesTable)
    .values({
      organizationId: organization.id,
      name: "Admin pricing test business",
      category: "Retail",
      slug: `admin-pricing-business-${runId}`,
      status: "ACTIVE",
    })
    .returning();
  const [admin] = await db
    .insert(usersTable)
    .values({
      organizationId: null,
      clerkUserId: adminClerkId,
      name: "Platform Admin",
      email: `admin-guard-admin-${runId}@example.com`,
      role: "SUPER_ADMIN",
      status: "ACTIVE",
    })
    .returning();
  ownerId = owner.id;
  adminId = admin.id;
  businessId = business.id;

  const { default: adminRouter } = await import("./admin.ts");
  const app = express();
  app.use(express.json());
  app.use((req, _res, next) => {
    const clerkUserId = req.header("x-test-clerk-user") ?? null;
    const authFn = () => ({ userId: clerkUserId, tokenType: "session_token" });
    Object.assign(authFn, {
      [Symbol.for("@clerk/express.auth")]: true,
    });
    (req as unknown as { auth: typeof authFn }).auth = authFn;
    (req as unknown as { log: { error: () => void } }).log = {
      error: () => {},
    };
    next();
  });
  app.use("/", adminRouter);
  app.use(((error, _req, res, _next) => {
    portalErrors.push(error);
    res.status(500).json({ message: error instanceof Error ? error.message : String(error) });
  }) as import("express").ErrorRequestHandler);
  await new Promise<void>((resolve, reject) => {
    server = app.listen(0, () => resolve());
    server.once("error", reject);
  });
  const address = server.address();
  if (!address || typeof address === "string") {
    throw new Error("Could not determine test server address");
  }
  baseUrl = `http://127.0.0.1:${address.port}`;
});

after(async () => {
  restoreSuperAdminAllowlist();
  server?.close();
  const [owner] = await db
    .select({ organizationId: usersTable.organizationId })
    .from(usersTable)
    .where(eq(usersTable.id, ownerId));
  await db.delete(usersTable).where(eq(usersTable.id, ownerId));
  await db.delete(usersTable).where(eq(usersTable.id, adminId));
  if (owner?.organizationId) {
    await db
      .delete(organizationsTable)
      .where(eq(organizationsTable.id, owner.organizationId));
  }
  await pool.end();
});

test("regular agency owners cannot access the admin portal API", async () => {
  const response = await fetch(`${baseUrl}/admin/portal`, {
    headers: { "x-test-clerk-user": ownerClerkId },
  });
  assert.equal(response.status, 403);
  assert.deepEqual(await response.json(), {
    success: false,
    code: "FORBIDDEN",
    message: "You do not have permission to access this resource.",
  });
});

test("unauthenticated callers cannot access the admin portal API", async () => {
  const response = await fetch(`${baseUrl}/admin/portal`);
  assert.equal(response.status, 401);
  const body = (await response.json()) as { code: string };
  assert.equal(body.code, "UNAUTHENTICATED");
});

test("regular agency owners cannot view or check shared provider reservations", async () => {
  const headers = { "x-test-clerk-user": ownerClerkId };
  const listResponse = await fetch(`${baseUrl}/admin/shared-review-imports`, {
    headers,
  });
  assert.equal(listResponse.status, 403);

  const checkResponse = await fetch(
    `${baseUrl}/admin/shared-review-imports/${randomUUID()}/check`,
    { method: "POST", headers },
  );
  assert.equal(checkResponse.status, 403);
});

test("active Super Admins retain platform access when a tenant is suspended", async () => {
  await db
    .update(organizationsTable)
    .set({ status: "SUSPENDED" })
    .where(eq(organizationsTable.id, organizationId));

  try {
    const response = await fetch(`${baseUrl}/admin/shared-review-imports`, {
      headers: { "x-test-clerk-user": adminClerkId },
    });
    assert.equal(response.status, 200);
    const body = (await response.json()) as { attempts: unknown[] };
    assert.ok(Array.isArray(body.attempts));
  } finally {
    await db
      .update(organizationsTable)
      .set({ status: "ACTIVE" })
      .where(eq(organizationsTable.id, organizationId));
  }
});

test("suspended Super Admins cannot access the platform API", async () => {
  await db
    .update(usersTable)
    .set({ status: "SUSPENDED" })
    .where(eq(usersTable.id, adminId));

  try {
    const response = await fetch(`${baseUrl}/admin/shared-review-imports`, {
      headers: { "x-test-clerk-user": adminClerkId },
    });
    assert.equal(response.status, 403);
    assert.deepEqual(await response.json(), {
      success: false,
      code: "USER_SUSPENDED",
      message: "Your account has been suspended.",
    });
  } finally {
    await db
      .update(usersTable)
      .set({ status: "ACTIVE" })
      .where(eq(usersTable.id, adminId));
  }
});

test("only super admins can set a business quote and view its billing tiers", async () => {
  const ownerResponse = await fetch(
    `${baseUrl}/admin/businesses/${businessId}/usage-pricing`,
    {
      method: "PATCH",
      headers: {
        "content-type": "application/json",
        "x-test-clerk-user": ownerClerkId,
      },
      body: JSON.stringify({
        quotedMonthlyBaseAmountCents: 12_500,
        currency: "USD",
      }),
    },
  );
  assert.equal(ownerResponse.status, 403);

  const updateResponse = await fetch(
    `${baseUrl}/admin/businesses/${businessId}/usage-pricing`,
    {
      method: "PATCH",
      headers: {
        "content-type": "application/json",
        "x-test-clerk-user": adminClerkId,
      },
      body: JSON.stringify({
        quotedMonthlyBaseAmountCents: 12_500,
        currency: "USD",
      }),
    },
  );
  assert.equal(updateResponse.status, 200);
  const billing = (await updateResponse.json()) as {
    quotedMonthlyBaseAmountCents: number;
    currency: string;
    highestMultiplier: number;
    manualInvoiceTotalCents: number;
  };
  assert.equal(billing.quotedMonthlyBaseAmountCents, 12_500);
  assert.equal(billing.currency, "USD");
  assert.equal(billing.highestMultiplier, 1);
  assert.equal(billing.manualInvoiceTotalCents, 12_500);

  const portalResponse = await fetch(`${baseUrl}/admin/portal`, {
    headers: { "x-test-clerk-user": adminClerkId },
  });
  assert.equal(portalResponse.status, 200);
  const portal = (await portalResponse.json()) as {
    businesses: Array<{
      id: string;
      ownerName: string | null;
      ownerEmail: string | null;
      usageBilling: { quotedMonthlyBaseAmountCents: number | null };
    }>;
    usageTierAlerts: unknown[];
  };
  const priced = portal.businesses.find((business) => business.id === businessId);
  assert.equal(priced?.ownerName, "Regular Agency Owner");
  assert.equal(priced?.ownerEmail, `admin-guard-owner-${runId}@example.com`);
  assert.equal(priced?.usageBilling.quotedMonthlyBaseAmountCents, 12_500);
  assert.ok(Array.isArray(portal.usageTierAlerts));
});

test("Admin Portal usage reporting is safe while a Business and its organization are deleted", async () => {
  const targetBusinessOrgId = randomUUID();
  const targetOrganizationId = randomUUID();
  const targetBusinessId = randomUUID();
  const targetOrganizationBusinessId = randomUUID();
  const stableUsageAccountId = randomUUID();
  const entitlementOrderId = randomUUID();
  const raceKey = BigInt(`0x${randomUUID().replaceAll("-", "").slice(0, 15)}`);
  const suffix = randomUUID().replaceAll("-", "");
  const triggerFunction = `admin_usage_race_${suffix}`;
  const triggerName = `admin_usage_race_trigger_${suffix}`;
  type PoolClient = { query: typeof pool.query; release: () => void };
  const deletionClients: PoolClient[] = [];
  const deletionPromises: Promise<unknown>[] = [];
  let guardClient: PoolClient | undefined;
  let portalPromise: Promise<Response> | undefined;

  const waitFor = async (
    predicate: () => Promise<boolean>,
    label: string,
  ) => {
    const deadline = Date.now() + 8_000;
    while (Date.now() < deadline) {
      if (await predicate()) return;
      await new Promise((resolve) => setTimeout(resolve, 10));
    }
    throw new Error(`Timed out waiting for ${label}.`);
  };

  await db.insert(organizationsTable).values([
    { id: targetBusinessOrgId, name: "Business Delete Race", slug: `business-delete-race-${suffix}` },
    { id: targetOrganizationId, name: "Organization Delete Race", slug: `organization-delete-race-${suffix}` },
  ]);
  await db.insert(businessesTable).values([
    {
      id: targetBusinessId,
      organizationId: targetBusinessOrgId,
      name: "Delete During Admin Portal Usage Read",
      category: "Retail",
      slug: `business-delete-race-${suffix}`,
    },
    {
      id: targetOrganizationBusinessId,
      organizationId: targetOrganizationId,
      name: "Cascade Delete During Admin Portal Usage Read",
      category: "Retail",
      slug: `organization-delete-race-${suffix}`,
    },
  ]);

  // Keep a stable usage account and lifetime entitlement in the same portal
  // result; usage reads must not rewrite either while unrelated rows are deleted.
  await db.insert(publicReviewUsageAccountsTable).values({
    id: stableUsageAccountId,
    organizationId,
  });
  await db.update(businessesTable)
    .set({ publicReviewUsageAccountId: stableUsageAccountId })
    .where(eq(businessesTable.id, businessId));
  await db.insert(productOrdersTable).values({
    id: entitlementOrderId,
    requestId: `admin-race-${suffix}`,
    productId: "QR_PDF",
    productName: "Cafe lifetime review allowance",
    amount: 0,
    shippingAmount: 0,
    mode: "TEST",
    termsVersion: "admin-race-test",
    paymentStatus: "PAID",
    businessId,
  });
  await db.insert(productEntitlementsTable).values({
    usageAccountId: stableUsageAccountId,
    businessId,
    orderId: entitlementOrderId,
    mode: "TEST",
  });

  try {
    portalErrors.length = 0;
    await pool.query(`
      CREATE FUNCTION public.${triggerFunction}() RETURNS trigger
      LANGUAGE plpgsql AS $$
      BEGIN
        IF NEW.business_id IN ('${targetBusinessId}', '${targetOrganizationBusinessId}') THEN
          PERFORM pg_advisory_xact_lock(${raceKey.toString()});
        END IF;
        RETURN NEW;
      END;
      $$;
      CREATE TRIGGER ${triggerName}
      BEFORE INSERT ON public.business_usage_periods
      FOR EACH ROW EXECUTE FUNCTION public.${triggerFunction}();
    `);

    guardClient = await pool.connect();
    await guardClient.query("SELECT pg_advisory_lock($1::bigint)", [raceKey.toString()]);

    portalPromise = fetch(`${baseUrl}/admin/portal`, {
      headers: { "x-test-clerk-user": adminClerkId },
    });

    // The trigger pauses each usage-period insert after getBusinessUsageSummary
    // has locked the organization/business rows and before ensurePeriod writes.
    await waitFor(async () => {
      const { rows } = await pool.query<{ waiting: number }>(
        `SELECT count(*)::int AS waiting
         FROM pg_stat_activity
         WHERE wait_event_type = 'Lock'
           AND query ILIKE '%business_usage_periods%'`,
      );
      return rows[0].waiting >= 2;
    }, "both Admin Portal usage-period inserts to reach the deletion window");

    const businessDeleteClient = await pool.connect();
    const organizationDeleteClient = await pool.connect();
    deletionClients.push(businessDeleteClient, organizationDeleteClient);
    const [{ pid: businessDeletePid }] = (await businessDeleteClient.query<{ pid: number }>(
      "SELECT pg_backend_pid() AS pid",
    )).rows;
    const [{ pid: organizationDeletePid }] = (await organizationDeleteClient.query<{ pid: number }>(
      "SELECT pg_backend_pid() AS pid",
    )).rows;
    const businessDeletePromise = businessDeleteClient.query(
      "DELETE FROM businesses WHERE id = $1",
      [targetBusinessId],
    );
    const organizationDeletePromise = organizationDeleteClient.query(
      "DELETE FROM organizations WHERE id = $1",
      [targetOrganizationId],
    );
    deletionPromises.push(businessDeletePromise, organizationDeletePromise);

    await waitFor(async () => {
      const { rows } = await pool.query<{ waiting: number }>(
        `SELECT count(*)::int AS waiting
         FROM pg_stat_activity
         WHERE pid = ANY($1::int[])
           AND wait_event_type = 'Lock'`,
        [[businessDeletePid, organizationDeletePid]],
      );
      return rows[0].waiting === 2;
    }, "Business and organization deletion to wait behind the usage read locks");

    await guardClient.query("SELECT pg_advisory_unlock($1::bigint)", [raceKey.toString()]);
    const portalResponse = await portalPromise;
    assert.equal(portalResponse.status, 200, await portalResponse.clone().text());
    const portal = await portalResponse.json() as {
      businesses: Array<{ id: string; usageBilling: { categories: unknown[] } }>;
    };
    assert.ok(portal.businesses.some((row) => row.id === targetBusinessId));
    assert.ok(portal.businesses.some((row) => row.id === targetOrganizationBusinessId));
    assert.ok(portal.businesses.find((row) => row.id === targetBusinessId)?.usageBilling.categories.length);
    assert.deepEqual(portalErrors, []);

    await Promise.all([businessDeletePromise, organizationDeletePromise]);

    const stableAccount = await db.select()
      .from(publicReviewUsageAccountsTable)
      .where(eq(publicReviewUsageAccountsTable.id, stableUsageAccountId));
    const entitlement = await db.select()
      .from(productEntitlementsTable)
      .where(eq(productEntitlementsTable.usageAccountId, stableUsageAccountId));
    const stablePeriods = await db.select()
      .from(publicReviewUsagePeriodsTable)
      .where(eq(publicReviewUsagePeriodsTable.usageAccountId, stableUsageAccountId));
    assert.equal(stableAccount.length, 1);
    assert.equal(entitlement.length, 1);
    assert.equal(entitlement[0].businessId, businessId);
    assert.ok(stablePeriods.length >= 1);

    const removedBusinesses = await db.select({ id: businessesTable.id })
      .from(businessesTable)
      .where(inArray(businessesTable.id, [targetBusinessId, targetOrganizationBusinessId]));
    assert.deepEqual(removedBusinesses, []);

    // Confirm the database still enforces the relationship that caused the
    // original race; the application fix must coordinate locks, not weaken it.
    const fkError = await pool.query(
      `INSERT INTO business_usage_periods
        (organization_id, business_id, metric, period_start, period_end, "limit")
       VALUES ($1, $2, 'GOOGLE_REVIEW_IMPORTS', now(), now() + interval '1 month', 200)`,
      [targetBusinessOrgId, targetBusinessId],
    ).then(
      () => null,
      (error: { code?: string; constraint?: string; message?: string }) => error,
    );
    assert.equal(fkError?.code, "23503");
    assert.equal(
      fkError?.constraint,
      "business_usage_periods_business_id_businesses_id_fk",
    );
    console.log(
      `ADMIN_PORTAL_DELETE_RACE_ROOT_CAUSE sqlstate=${fkError.code} constraint=${fkError.constraint}`,
    );
  } finally {
    if (guardClient) {
      await guardClient.query("SELECT pg_advisory_unlock($1::bigint)", [raceKey.toString()]);
    }
    await Promise.allSettled([portalPromise].filter(Boolean) as Promise<Response>[]);
    await Promise.allSettled(deletionPromises);
    await pool.query(`DROP TRIGGER IF EXISTS ${triggerName} ON public.business_usage_periods`);
    await pool.query(`DROP FUNCTION IF EXISTS public.${triggerFunction}()`);
    for (const client of deletionClients) client.release();
    guardClient?.release();

    await db.delete(productEntitlementsTable)
      .where(eq(productEntitlementsTable.usageAccountId, stableUsageAccountId));
    await db.delete(productOrdersTable).where(eq(productOrdersTable.id, entitlementOrderId));
    await db.delete(publicReviewUsagePeriodsTable)
      .where(eq(publicReviewUsagePeriodsTable.usageAccountId, stableUsageAccountId));
    await db.update(businessesTable)
      .set({ publicReviewUsageAccountId: null })
      .where(eq(businessesTable.id, businessId));
    await db.delete(publicReviewUsageAccountsTable)
      .where(eq(publicReviewUsageAccountsTable.id, stableUsageAccountId));
    await db.delete(businessesTable)
      .where(inArray(businessesTable.id, [targetBusinessId, targetOrganizationBusinessId]));
    await db.delete(organizationsTable)
      .where(inArray(organizationsTable.id, [targetBusinessOrgId, targetOrganizationId]));
  }
});

test("regular agency owners cannot reset platform tenant data", async () => {
  const response = await fetch(`${baseUrl}/admin/platform-data`, {
    method: "DELETE",
    headers: {
      "content-type": "application/json",
      "x-test-clerk-user": ownerClerkId,
    },
    body: JSON.stringify({ confirmation: "DELETE ALL AGENCIES" }),
  });

  assert.equal(response.status, 403);
});

test("a Super Admin must provide the exact platform-reset confirmation", async () => {
  const response = await fetch(`${baseUrl}/admin/platform-data`, {
    method: "DELETE",
    headers: {
      "content-type": "application/json",
      "x-test-clerk-user": adminClerkId,
    },
    body: JSON.stringify({ confirmation: "delete everything" }),
  });

  assert.equal(response.status, 400);
  const [owner] = await db
    .select({ id: usersTable.id })
    .from(usersTable)
    .where(eq(usersTable.id, ownerId));
  assert.equal(owner?.id, ownerId, "invalid confirmation must not delete data");
});