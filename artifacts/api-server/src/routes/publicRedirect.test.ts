import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { createHash, randomUUID } from "node:crypto";
import { eq } from "drizzle-orm";
import express, { type NextFunction, type Request, type Response } from "express";
import type { Server } from "node:http";
import {
  businessesTable,
  campaignsTable,
  db,
  googleRedirectTrackingTokensTable,
  organizationsTable,
  pool,
  redirectLinksTable,
  scanEventsTable,
} from "@workspace/db";

/**
 * Endpoint-level tests for the public QR scan route:
 *   POST /public/redirect/:code/resolve
 *
 * The route is unauthenticated and logs every hit as a scan event.  A bot
 * could inflate scan analytics at no cost, so the route is rate-limited per
 * IP (max 20 req / 60 s).  Tests verify that a 429 with a Retry-After
 * header is returned once the per-IP budget is exceeded.
 *
 * The underlying redirect/scan service may throw (code not found, DB
 * unavailable, etc.), but that is irrelevant here — the rate limiter runs
 * before the handler, and any response it allows through still counts as a
 * hit against the per-IP bucket.
 */

let server: Server;
let base: string;

before(async () => {
  const { default: router } = await import("./publicRedirect.ts");
  const app = express();
  // Mirror production: proxy-resolved client IPs (see app.ts).
  app.set("trust proxy", true);
  app.use(express.json());
  app.use("/", router);
  // Absorb any errors the route handler rethrows so the test process doesn't
  // crash when the DB or redirect service is unavailable.
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  app.use((err: unknown, _req: Request, res: Response, _next: NextFunction) => {
    res.status(500).json({ success: false, code: "INTERNAL_ERROR" });
  });
  await new Promise<void>((resolve) => {
    server = app.listen(0, () => resolve());
  });
  const addr = server.address();
  if (typeof addr === "object" && addr) base = `http://127.0.0.1:${addr.port}`;
});

after(async () => {
  server?.close();
  await pool.end();
});

// ---------------------------------------------------------------------------
// Helper
// ---------------------------------------------------------------------------

function postResolve(code: string, xff: string) {
  return fetch(`${base}/public/redirect/${encodeURIComponent(code)}/resolve`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      // Simulates the proxy-set client chain; with trust proxy enabled
      // req.ip resolves to the leftmost entry.
      "X-Forwarded-For": xff,
    },
    body: JSON.stringify({}),
  });
}

// ---------------------------------------------------------------------------
// Rate-limit tests
//
// Each test uses a distinct IP to prevent cross-test hit contamination.
// The first 20 requests may return any non-429 status (200, 404, 500)
// depending on whether the DB is reachable; the important assertion is
// that the 21st request returns 429 with a Retry-After header.
// ---------------------------------------------------------------------------

test("21st POST /public/redirect/:code/resolve from the same IP returns 429", async () => {
  const ip = "10.2.0.1";
  for (let i = 0; i < 20; i++) {
    const res = await postResolve("abc123", ip);
    assert.notEqual(
      res.status,
      429,
      `Request ${i + 1} should not be rate-limited yet`,
    );
  }
  const blocked = await postResolve("abc123", ip);
  assert.equal(blocked.status, 429);
  const json = (await blocked.json()) as { code: string };
  assert.equal(json.code, "RATE_LIMITED");
  // Retry-After header must be present so clients know when to retry.
  assert.ok(
    blocked.headers.get("retry-after"),
    "Retry-After header should be set on 429",
  );
});

test("different IPs have independent scan rate-limit buckets", async () => {
  const exhaustedIp = "10.2.0.2";
  const freshIp = "10.2.0.3";

  // Exhaust one IP.
  for (let i = 0; i < 21; i++) {
    await postResolve("abc123", exhaustedIp);
  }
  const blocked = await postResolve("abc123", exhaustedIp);
  assert.equal(blocked.status, 429);

  // A different IP should not be rate-limited.
  const res = await postResolve("abc123", freshIp);
  assert.notEqual(
    res.status,
    429,
    "A fresh IP should not be blocked by another IP's exhausted bucket",
  );
});

test("rate-limited scan IP is unblocked after the window expires", async () => {
  // Use a dedicated IP so this test's hits don't bleed into other tests.
  const ip = "10.2.0.9";
  const realDateNow = Date.now;

  try {
    // Exhaust the 20-request budget.
    for (let i = 0; i < 20; i++) {
      await postResolve("abc123", ip);
    }
    const blocked = await postResolve("abc123", ip);
    assert.equal(
      blocked.status,
      429,
      "21st request should be rate-limited (pre-condition)",
    );

    // Fast-forward Date.now by 61 s so the rate-limiter sees the window as
    // expired on the next request.  The rate limiter calls Date.now() on
    // every invocation, so patching the global is sufficient.
    const frozenNow = realDateNow();
    Date.now = () => frozenNow + 61_000;

    // The previously-blocked IP should now be allowed through again.
    const recovered = await postResolve("abc123", ip);
    assert.notEqual(
      recovered.status,
      429,
      "Previously-blocked scan IP should be unblocked after the rate-limit window expires",
    );
  } finally {
    // Always restore the real Date.now even if an assertion throws.
    Date.now = realDateNow;
  }
});

test("a suspended organization's QR redirect returns the generic unavailable response", async () => {
  const runId = randomUUID().replaceAll("-", "").slice(0, 10);
  const code = runId;
  let organizationId: string | undefined;

  try {
    const [organization] = await db
      .insert(organizationsTable)
      .values({
        name: `Suspended Redirect Test ${runId}`,
        slug: `suspended-redirect-${runId}`,
        status: "ACTIVE",
      })
      .returning();
    organizationId = organization.id;

    const businessSlug = `redirect-store-${runId}`;
    const campaignSlug = `redirect-campaign-${runId}`;
    const [business] = await db
      .insert(businessesTable)
      .values({
        organizationId,
        name: "Suspended Redirect Test Store",
        category: "Retail",
        slug: businessSlug,
        status: "ACTIVE",
      })
      .returning();
    const [campaign] = await db
      .insert(campaignsTable)
      .values({
        businessId: business.id,
        name: "Suspended Redirect Test Campaign",
        slug: campaignSlug,
        status: "ACTIVE",
      })
      .returning();
    await db.insert(redirectLinksTable).values({
      code,
      sourceType: "QR",
      campaignId: campaign.id,
      active: true,
    });

    // Social/AI preview GETs and HEADs must not create either kind of write.
    for (const method of ["GET", "HEAD", "GET"]) {
      const response = await fetch(`${base}/public/redirect/${code}/destination`, { method });
      assert.equal(response.status, 200);
      assert.equal(response.headers.get("cache-control"), "no-store");
      if (method === "HEAD") assert.equal(await response.text(), "");
      else assert.deepEqual(await response.json(), {
        targetPath: `/review/${businessSlug}/${campaignSlug}`,
      });
    }
    assert.equal((await db.select().from(scanEventsTable).where(eq(scanEventsTable.campaignId, campaign.id))).length, 0);
    assert.equal((await db.select().from(googleRedirectTrackingTokensTable).where(eq(googleRedirectTrackingTokensTable.campaignId, campaign.id))).length, 0);
    assert.equal((await fetch(`${base}/public/redirect/missing-${runId}/destination`)).status, 404);

    const liveResponse = await postResolve(code, "198.51.100.21");
    assert.equal(liveResponse.status, 200);
    const resolved = (await liveResponse.json()) as {
      targetPath: string;
      trackingToken: string;
    };
    assert.equal(resolved.targetPath, `/review/${businessSlug}/${campaignSlug}`);
    assert.match(resolved.trackingToken, /^[A-Za-z0-9_-]{43}$/);

    const tokenHash = createHash("sha256")
      .update(resolved.trackingToken)
      .digest("hex");
    const [storedToken] = await db
      .select()
      .from(googleRedirectTrackingTokensTable)
      .where(eq(googleRedirectTrackingTokensTable.tokenHash, tokenHash))
      .limit(1);
    assert.ok(storedToken, "The issued token should have a server-side session");
    assert.notEqual(storedToken.tokenHash, resolved.trackingToken);
    const [redirectLink] = await db
      .select({ id: redirectLinksTable.id })
      .from(redirectLinksTable)
      .where(eq(redirectLinksTable.code, code))
      .limit(1);
    assert.equal(storedToken.redirectLinkId, redirectLink.id);
    assert.equal(storedToken.campaignId, campaign.id);
    assert.equal(storedToken.action, "GOOGLE_REDIRECT");
    assert.ok(
      storedToken.expiresAt.getTime() - Date.now() > 29 * 60 * 1000,
      "Token should remain valid for approximately 30 minutes",
    );
    assert.ok(
      storedToken.expiresAt.getTime() - Date.now() <= 30 * 60 * 1000,
      "Token lifetime should not exceed 30 minutes",
    );

    await db
      .update(organizationsTable)
      .set({ status: "SUSPENDED" })
      .where(eq(organizationsTable.id, organizationId));

    const suspendedResponse = await postResolve(code, "198.51.100.22");
    assert.equal(suspendedResponse.status, 404);
    assert.deepEqual(await suspendedResponse.json(), {
      success: false,
      code: "NOT_FOUND",
      message: "This link is no longer active.",
    });
    for (const method of ["GET", "HEAD"]) {
      assert.equal((await fetch(`${base}/public/redirect/${code}/destination`, { method })).status, 404);
    }
    await db.update(organizationsTable).set({ status: "ACTIVE" }).where(eq(organizationsTable.id, organizationId));
    await db.update(redirectLinksTable).set({ active: false }).where(eq(redirectLinksTable.code, code));
    assert.equal((await fetch(`${base}/public/redirect/${code}/destination`)).status, 404);
    await db.update(redirectLinksTable).set({ active: true }).where(eq(redirectLinksTable.code, code));
    await db.update(campaignsTable).set({ archivedAt: new Date() }).where(eq(campaignsTable.id, campaign.id));
    assert.equal((await fetch(`${base}/public/redirect/${code}/destination`)).status, 404);
  } finally {
    if (organizationId) {
      await db
        .delete(organizationsTable)
        .where(eq(organizationsTable.id, organizationId));
    }
  }
});

test("a live QR redirect still navigates when scan and token persistence fail", async (t) => {
  const runId = randomUUID().replaceAll("-", "").slice(0, 10);
  let organizationId: string | undefined;

  try {
    const [organization] = await db
      .insert(organizationsTable)
      .values({
        name: `Fail Open Redirect Test ${runId}`,
        slug: `fail-open-redirect-${runId}`,
        status: "ACTIVE",
      })
      .returning();
    organizationId = organization.id;
    const [business] = await db
      .insert(businessesTable)
      .values({
        organizationId: organization.id,
        name: "Fail Open Redirect Test Store",
        category: "Retail",
        slug: `fail-open-store-${runId}`,
        status: "ACTIVE",
      })
      .returning();
    const [campaign] = await db
      .insert(campaignsTable)
      .values({
        businessId: business.id,
        name: "Fail Open Redirect Test Campaign",
        slug: `fail-open-campaign-${runId}`,
        status: "ACTIVE",
      })
      .returning();
    const code = `failopen${runId}`;
    await db.insert(redirectLinksTable).values({
      code,
      sourceType: "QR",
      campaignId: campaign.id,
      active: true,
    });

    // Both write paths are deliberately unavailable. Resolving the short link
    // must still return the customer-facing review page target.
    t.mock.method(db, "transaction", async () => {
      throw new Error("injected scan persistence failure");
    });
    t.mock.method(db, "insert", () => {
      throw new Error("injected tracking token persistence failure");
    });

    const response = await postResolve(code, "198.51.100.212");
    assert.equal(response.status, 200);
    const result = (await response.json()) as {
      targetPath: string;
      trackingToken?: string;
    };
    assert.equal(
      result.targetPath,
      `/review/${business.slug}/${campaign.slug}`,
    );
    assert.equal(result.trackingToken, undefined);
  } finally {
    if (organizationId) {
      await db
        .delete(organizationsTable)
        .where(eq(organizationsTable.id, organizationId));
    }
  }
});
