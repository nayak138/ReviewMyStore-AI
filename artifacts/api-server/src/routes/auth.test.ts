import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, before, test } from "node:test";
import express from "express";
import type { NextFunction, Request, Response } from "express";
import type { Server } from "node:http";
import { eq } from "drizzle-orm";
import { db, organizationsTable, pool, usersTable } from "@workspace/db";
import {
  setRateLimitStoreForTesting,
  type RateLimitCounterStore,
} from "../middlewares/rateLimit.ts";

const runId = randomUUID().slice(0, 8);
const clerkUserId = `auth-route-test-${runId}`;
let userId: string;
let organizationId: string;
let server: Server;
let base = "";
let rateLimitTestStore: {
  reset: () => void;
  increment: RateLimitCounterStore["increment"];
};
let restoreRateLimitStore: (() => void) | undefined;

before(async () => {
  const counters = new Map<string, { count: number; expiresAt: number }>();
  rateLimitTestStore = {
    reset() {
      counters.clear();
    },
    async increment(key, ttlMs) {
      const now = Date.now();
      const current = counters.get(key);
      if (current && current.expiresAt > now) {
        current.count += 1;
        return { count: current.count, ttlMs: current.expiresAt - now };
      }
      counters.set(key, { count: 1, expiresAt: now + ttlMs });
      return { count: 1, ttlMs };
    },
  };
  restoreRateLimitStore = setRateLimitStoreForTesting(rateLimitTestStore);

  const [organization] = await db
    .insert(organizationsTable)
    .values({
      name: `Auth Route Test Agency ${runId}`,
      slug: `auth-route-test-agency-${runId}`,
      status: "ACTIVE",
    })
    .returning();
  organizationId = organization.id;

  const [user] = await db
    .insert(usersTable)
    .values({
      organizationId,
      clerkUserId,
      name: "Account Export Test",
      email: `account-export-${runId}@example.com`,
      role: "OWNER",
      status: "ACTIVE",
    })
    .returning();
  userId = user.id;

  const [{ default: authRouter }, { default: businessesRouter }] =
    await Promise.all([import("./auth.ts"), import("./businesses.ts")]);
  const app = express();
  app.set("trust proxy", true);
  app.use((req, _res, next) => {
    const testUser = req.headers["x-test-clerk-user"];
    const authFn = () => ({
      userId: typeof testUser === "string" && testUser ? testUser : null,
      tokenType: "session_token",
    });
    (req as unknown as Record<string | symbol, unknown>).auth = Object.assign(
      authFn,
      { [Symbol.for("@clerk/express.auth")]: true },
    );
    (req as unknown as { log: { info: () => void; warn: () => void } }).log = {
      info: () => {},
      warn: () => {},
    };
    next();
  });
  app.use(express.json());
  app.use("/", authRouter);
  app.use("/", businessesRouter);
  app.use(
    (err: unknown, _req: Request, res: Response, _next: NextFunction) => {
      res.status(500).json({ success: false, code: "INTERNAL_ERROR", err });
    },
  );

  await new Promise<void>((resolve, reject) => {
    server = app.listen(0, (error) => {
      if (error) reject(error);
      else resolve();
    });
  });
  const address = server.address();
  if (typeof address === "object" && address) {
    base = `http://127.0.0.1:${address.port}`;
  }
});

after(async () => {
  server?.close();
  restoreRateLimitStore?.();
  await db.delete(usersTable).where(eq(usersTable.id, userId));
  await db
    .delete(organizationsTable)
    .where(eq(organizationsTable.id, organizationId));
  await pool.end();
});

function request(
  path: string,
  options: {
    user?: string;
    body?: unknown;
    ip?: string;
    method?: string;
  } = {},
) {
  return fetch(`${base}${path}`, {
    method: options.method ?? "POST",
    headers: {
      "Content-Type": "application/json",
      ...(options.user ? { "x-test-clerk-user": options.user } : {}),
      ...(options.ip ? { "x-forwarded-for": options.ip } : {}),
    },
    ...(options.body === undefined
      ? {}
      : { body: JSON.stringify(options.body) }),
  });
}

test("account export requires authentication", async () => {
  const response = await request("/auth/data-export", { ip: "198.51.100.10" });
  assert.equal(response.status, 401);
  const data = (await response.json()) as { code: string };
  assert.equal(data.code, "UNAUTHENTICATED");
});

test("account export contains only account-scoped data", async () => {
  const response = await request("/auth/data-export", {
    user: clerkUserId,
    ip: "198.51.100.11",
  });
  assert.equal(response.status, 200);
  const data = (await response.json()) as {
    scope: string;
    account: { id: string; email: string; organizationId?: string };
    excludedData: string[];
  };

  assert.equal(data.scope, "ACCOUNT");
  assert.equal(data.account.id, userId);
  assert.equal(data.account.email, `account-export-${runId}@example.com`);
  assert.ok(Array.isArray(data.excludedData));
  assert.ok(data.excludedData.includes("businesses"));
  assert.equal("organizationId" in data.account, false);
  assert.equal("clerkUserId" in data.account, false);
});

test("deactivation requires the exact explicit confirmation", async () => {
  const response = await request("/auth/deactivation-request", {
    user: clerkUserId,
    ip: "198.51.100.12",
    body: { confirmation: "delete everything" },
  });
  assert.equal(response.status, 400);
  const data = (await response.json()) as { code: string };
  assert.equal(data.code, "EXPLICIT_CONFIRMATION_REQUIRED");
});

test("deactivation request is pending and does not change account data", async () => {
  const response = await request("/auth/deactivation-request", {
    user: clerkUserId,
    ip: "198.51.100.13",
    body: { confirmation: "DEACTIVATE" },
  });
  assert.equal(response.status, 202);
  const data = (await response.json()) as {
    status: string;
    message: string;
  };

  assert.equal(data.status, "PENDING_REVIEW");
  assert.match(data.message, /no business or workspace data has been changed/i);

  const [user] = await db
    .select({ status: usersTable.status })
    .from(usersTable)
    .where(eq(usersTable.id, userId));
  assert.equal(user.status, "ACTIVE");
});

test("deactivation requests allow three attempts per authenticated account per day", async () => {
  rateLimitTestStore.reset();
  for (let attempt = 0; attempt < 3; attempt += 1) {
    const response = await request("/auth/deactivation-request", {
      user: clerkUserId,
      ip: `198.51.100.${30 + attempt}`,
      body: { confirmation: "not-confirmed" },
    });
    assert.equal(response.status, 400);
  }
  const blocked = await request("/auth/deactivation-request", {
    user: clerkUserId,
    ip: "198.51.100.33",
    body: { confirmation: "not-confirmed" },
  });
  assert.equal(blocked.status, 429);
  assert.equal(
    ((await blocked.json()) as { code: string }).code,
    "RATE_LIMITED",
  );
});

test("a suspended account cannot access protected routes", async () => {
  await db
    .update(usersTable)
    .set({ status: "SUSPENDED" })
    .where(eq(usersTable.id, userId));

  try {
    const response = await request("/auth/data-export", {
      user: clerkUserId,
      ip: "198.51.100.15",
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
      .where(eq(usersTable.id, userId));
  }
});

test("a suspended organization cannot access tenant-scoped routes", async () => {
  await db
    .update(organizationsTable)
    .set({ status: "SUSPENDED" })
    .where(eq(organizationsTable.id, organizationId));

  try {
    const response = await request("/businesses", {
      user: clerkUserId,
      ip: "198.51.100.16",
      method: "GET",
    });
    assert.equal(response.status, 403);
    assert.deepEqual(await response.json(), {
      success: false,
      code: "ORGANIZATION_SUSPENDED",
      message: "This organization has been suspended.",
    });
  } finally {
    await db
      .update(organizationsTable)
      .set({ status: "ACTIVE" })
      .where(eq(organizationsTable.id, organizationId));
  }
});

test("active users in suspended organizations can still access account routes", async () => {
  await db
    .update(organizationsTable)
    .set({ status: "SUSPENDED" })
    .where(eq(organizationsTable.id, organizationId));

  try {
    const response = await request("/auth/data-export", {
      user: clerkUserId,
      ip: "198.51.100.17",
    });
    assert.equal(response.status, 200);
  } finally {
    await db
      .update(organizationsTable)
      .set({ status: "ACTIVE" })
      .where(eq(organizationsTable.id, organizationId));
  }
});

test("account export is limited per authenticated account rather than per IP", async () => {
  rateLimitTestStore.reset();
  for (let attempt = 0; attempt < 3; attempt += 1) {
    const response = await request("/auth/data-export", {
      user: clerkUserId,
      ip: `198.51.100.${20 + attempt}`,
    });
    assert.equal(response.status, 200);
  }
  const blocked = await request("/auth/data-export", {
    user: clerkUserId,
    ip: "198.51.100.23",
  });
  assert.equal(blocked.status, 429);
  const data = (await blocked.json()) as { code: string };
  assert.equal(data.code, "RATE_LIMITED");
});