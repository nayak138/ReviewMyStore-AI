import { test } from "node:test";
import assert from "node:assert/strict";
import type { Request, Response } from "express";
import {
  InMemoryRateLimitCounterStore,
  UpstashRedisCounterStore,
  rateLimit,
  validateRateLimitConfiguration,
  type RateLimitCounterStore,
} from "./rateLimit.ts";

function makeReq(ip: string, headers: Record<string, string> = {}): Request {
  return {
    ip,
    headers,
    socket: { remoteAddress: "127.0.0.1" },
  } as unknown as Request;
}

function makeRes() {
  const out = {
    statusCode: 0,
    body: undefined as unknown,
    headers: {} as Record<string, string | number>,
  };
  const res = {
    setHeader(name: string, value: string | number) {
      out.headers[name] = value;
      return res;
    },
    status(code: number) {
      out.statusCode = code;
      return res;
    },
    json(body: unknown) {
      out.body = body;
      return res;
    },
  } as unknown as Response;
  return { res, out };
}

async function run(
  middleware: ReturnType<typeof rateLimit>,
  req: Request,
): Promise<{ nextCalled: boolean; out: ReturnType<typeof makeRes>["out"] }> {
  const { res, out } = makeRes();
  let nextCalled = false;
  await middleware(req, res, () => {
    nextCalled = true;
  });
  return { nextCalled, out };
}

function createLimiter(
  store: RateLimitCounterStore,
  options: { category?: string; max?: number; windowMs?: number } = {},
) {
  return rateLimit({
    category: options.category ?? "test:route",
    windowMs: options.windowMs ?? 60_000,
    max: options.max ?? 5,
    store,
  });
}

test("allows up to max requests, then returns a consistent 429 and Retry-After", async () => {
  const limiter = createLimiter(new InMemoryRateLimitCounterStore(), { max: 5 });
  for (let i = 0; i < 5; i++) {
    const { nextCalled } = await run(limiter, makeReq("203.0.113.7"));
    assert.equal(nextCalled, true, `request ${i + 1} should pass`);
  }

  const blocked = await run(limiter, makeReq("203.0.113.7"));
  assert.equal(blocked.nextCalled, false);
  assert.equal(blocked.out.statusCode, 429);
  assert.deepEqual(blocked.out.body, {
    success: false,
    code: "RATE_LIMITED",
    message: "Too many requests. Please try again later.",
  });
  assert.ok(Number(blocked.out.headers["Retry-After"]) >= 1);
});

test("uses Express-resolved req.ip, not client-supplied forwarding headers", async () => {
  const limiter = createLimiter(new InMemoryRateLimitCounterStore(), { max: 2 });
  await run(
    limiter,
    makeReq("198.51.100.1", { "x-forwarded-for": "10.0.0.1" }),
  );
  await run(
    limiter,
    makeReq("198.51.100.1", { "x-forwarded-for": "10.0.0.2" }),
  );
  const blocked = await run(
    limiter,
    makeReq("198.51.100.1", { "x-forwarded-for": "9.9.9.9" }),
  );
  assert.equal(blocked.out.statusCode, 429);
});

test("separate categories and client IPs have independent fixed-window buckets", async () => {
  const store = new InMemoryRateLimitCounterStore();
  const pageLimiter = createLimiter(store, {
    category: "public-review:page",
    max: 1,
  });
  const generationLimiter = createLimiter(store, {
    category: "public-review:generate",
    max: 1,
  });
  await run(pageLimiter, makeReq("203.0.113.1"));
  assert.equal(
    (await run(pageLimiter, makeReq("203.0.113.1"))).out.statusCode,
    429,
  );
  assert.equal(
    (await run(generationLimiter, makeReq("203.0.113.1"))).nextCalled,
    true,
  );
  assert.equal(
    (await run(pageLimiter, makeReq("203.0.113.2"))).nextCalled,
    true,
  );
});

test("an aggregate identity applies one shared limit across distributed IPs", async () => {
  const store = new InMemoryRateLimitCounterStore();
  const aggregateLimiter = rateLimit({
    category: "places:aggregate:test",
    windowMs: 60_000,
    max: 2,
    identity: () => "all-public-places",
    store,
  });

  assert.equal(
    (await run(aggregateLimiter, makeReq("203.0.113.10"))).nextCalled,
    true,
  );
  assert.equal(
    (await run(aggregateLimiter, makeReq("203.0.113.11"))).nextCalled,
    true,
  );
  const blocked = await run(aggregateLimiter, makeReq("203.0.113.12"));
  assert.equal(blocked.nextCalled, false);
  assert.equal(blocked.out.statusCode, 429);
});

test("separate middleware instances share the same atomic counter under concurrency", async () => {
  const store = new InMemoryRateLimitCounterStore();
  const first = createLimiter(store, { max: 7 });
  const second = createLimiter(store, { max: 7 });

  const results = await Promise.all(
    Array.from({ length: 24 }, (_, index) =>
      run(index % 2 === 0 ? first : second, makeReq("203.0.113.50")),
    ),
  );
  assert.equal(results.filter((result) => result.nextCalled).length, 7);
  assert.equal(
    results.filter((result) => result.out.statusCode === 429).length,
    17,
  );
});

test("fixed-window expiry allows requests in the next window", async () => {
  const originalNow = Date.now;
  let now = 1_700_000_000_000;
  Date.now = () => now;
  try {
    const limiter = createLimiter(new InMemoryRateLimitCounterStore(), {
      max: 1,
      windowMs: 1_000,
    });
    assert.equal((await run(limiter, makeReq("203.0.113.3"))).nextCalled, true);
    assert.equal(
      (await run(limiter, makeReq("203.0.113.3"))).out.statusCode,
      429,
    );
    now += 1_000;
    assert.equal((await run(limiter, makeReq("203.0.113.3"))).nextCalled, true);
  } finally {
    Date.now = originalNow;
  }
});

test("a shared-store failure fails closed with a safe 503 response", async () => {
  const failedStore: RateLimitCounterStore = {
    async increment() {
      throw new Error(
        "private backend detail: provider=redis authorization=Bearer test-token",
      );
    },
  };
  const limiter = createLimiter(failedStore);
  const blocked = await run(limiter, makeReq("203.0.113.8"));
  assert.equal(blocked.nextCalled, false);
  assert.equal(blocked.out.statusCode, 503);
  assert.equal(blocked.out.headers["Retry-After"], 30);
  assert.deepEqual(blocked.out.body, {
    success: false,
    code: "RATE_LIMIT_STORE_UNAVAILABLE",
    message: "Request protection is temporarily unavailable. Please try again.",
  });
  const serializedBody = JSON.stringify(blocked.out.body);
  assert.equal(serializedBody.includes("private backend"), false);
  assert.equal(serializedBody.includes("redis"), false);
  assert.equal(serializedBody.includes("test-token"), false);
});

test("production with no shared store fails closed instead of using local memory", async () => {
  const originalNodeEnv = process.env.NODE_ENV;
  const originalUrl = process.env.UPSTASH_REDIS_REST_URL;
  const originalToken = process.env.UPSTASH_REDIS_REST_TOKEN;
  process.env.NODE_ENV = "production";
  delete process.env.UPSTASH_REDIS_REST_URL;
  delete process.env.UPSTASH_REDIS_REST_TOKEN;
  try {
    const limiter = rateLimit({
      category: "test:production-missing-store",
      windowMs: 60_000,
      max: 1,
    });
    const response = await run(limiter, makeReq("203.0.113.9"));
    assert.equal(response.nextCalled, false);
    assert.equal(response.out.statusCode, 503);
    assert.equal(
      (response.out.body as { code: string }).code,
      "RATE_LIMIT_STORE_UNAVAILABLE",
    );
  } finally {
    if (originalNodeEnv === undefined) delete process.env.NODE_ENV;
    else process.env.NODE_ENV = originalNodeEnv;
    if (originalUrl === undefined) delete process.env.UPSTASH_REDIS_REST_URL;
    else process.env.UPSTASH_REDIS_REST_URL = originalUrl;
    if (originalToken === undefined) delete process.env.UPSTASH_REDIS_REST_TOKEN;
    else process.env.UPSTASH_REDIS_REST_TOKEN = originalToken;
  }
});

test("authenticated user and tenant identities remain isolated, including platform users", async () => {
  const store = new InMemoryRateLimitCounterStore();
  const limiter = rateLimit({
    category: "account:data-export",
    windowMs: 60_000,
    max: 1,
    store,
    identity: (req) =>
      `user:${req.appUser!.id}:organization:${req.appUser!.organizationId ?? "platform"}`,
  });
  const authenticatedReq = (id: string, organizationId: string | null) =>
    Object.assign(makeReq("203.0.113.20"), {
      appUser: { id, organizationId },
    }) as Request;

  assert.equal(
    (await run(limiter, authenticatedReq("user-a", "org-a"))).nextCalled,
    true,
  );
  assert.equal(
    (await run(limiter, authenticatedReq("user-a", "org-a"))).out.statusCode,
    429,
  );
  assert.equal(
    (await run(limiter, authenticatedReq("user-b", "org-a"))).nextCalled,
    true,
  );
  assert.equal(
    (await run(limiter, authenticatedReq("user-a", "org-b"))).nextCalled,
    true,
  );
  assert.equal(
    (await run(limiter, authenticatedReq("platform-a", null))).nextCalled,
    true,
  );
  assert.equal(
    (await run(limiter, authenticatedReq("platform-b", null))).nextCalled,
    true,
  );
});

test("development fallback enforces a hard cardinality cap and reuses expired slots", async () => {
  const originalNow = Date.now;
  let now = 1_700_000_000_000;
  Date.now = () => now;
  try {
    const store = new InMemoryRateLimitCounterStore(1);
    await store.increment("first-key", 50);
    await assert.rejects(store.increment("second-key", 50), /capacity/);
    assert.equal(store.size, 1);
    now += 51;
    const next = await store.increment("second-key", 50);
    assert.equal(next.count, 1);
    assert.equal(store.size, 1);
  } finally {
    Date.now = originalNow;
  }
});

test("Upstash uses one atomic EVAL command with the window expiry", async () => {
  let requestUrl = "";
  let requestBody: unknown;
  let authorization = "";
  const fakeFetch: typeof fetch = async (input, init) => {
    requestUrl = String(input);
    authorization = new Headers(init?.headers).get("authorization") ?? "";
    requestBody = JSON.parse(String(init?.body));
    return new Response(JSON.stringify({ result: [3, 12_345] }), {
      headers: { "Content-Type": "application/json" },
    });
  };
  const store = new UpstashRedisCounterStore(
    "https://redis.example.test/",
    "test-token",
    fakeFetch,
  );
  const result = await store.increment("reviewmystore:rate-limit:v1:test", 12_345);
  assert.equal(requestUrl, "https://redis.example.test");
  assert.equal(authorization, "Bearer test-token");
  assert.equal(Array.isArray(requestBody), true);
  assert.equal((requestBody as unknown[])[0], "EVAL");
  assert.equal((requestBody as unknown[])[3], "reviewmystore:rate-limit:v1:test");
  assert.equal((requestBody as unknown[])[4], "12345");
  assert.deepEqual(result, { count: 3, ttlMs: 12_345 });
});

test("production requires both Upstash REST settings and HTTPS", () => {
  assert.throws(
    () => validateRateLimitConfiguration({ NODE_ENV: "production" }),
    /UPSTASH_REDIS_REST_URL and UPSTASH_REDIS_REST_TOKEN/,
  );
  assert.throws(
    () =>
      validateRateLimitConfiguration({
        NODE_ENV: "production",
        UPSTASH_REDIS_REST_URL: "http://redis.example.test",
        UPSTASH_REDIS_REST_TOKEN: "test-token",
      }),
    /must use HTTPS/,
  );
  assert.doesNotThrow(() =>
    validateRateLimitConfiguration({
      NODE_ENV: "production",
      UPSTASH_REDIS_REST_URL: "https://redis.example.test",
      UPSTASH_REDIS_REST_TOKEN: "test-token",
    }),
  );
});