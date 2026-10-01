import { createHash } from "node:crypto";
import type { Request, RequestHandler } from "express";

export type RateLimitMiddleware = RequestHandler & {
  /** Kept for the server's shutdown registry; shared stores need no timer cleanup. */
  dispose: () => void;
};

export interface RateLimitCounterStore {
  increment(
    key: string,
    ttlMs: number,
  ): Promise<{ count: number; ttlMs: number }>;
}

const KEY_PREFIX = "reviewmystore:rate-limit:v1";
const LOCAL_MAX_ENTRIES = 10_000;
const STORE_UNAVAILABLE_RETRY_AFTER_SECONDS = 30;

const REDIS_INCREMENT_SCRIPT = `
local count = redis.call("INCR", KEYS[1])
if count == 1 then
  redis.call("PEXPIRE", KEYS[1], ARGV[1])
end
return { count, redis.call("PTTL", KEYS[1]) }
`.trim();

/** Every limiter created via rateLimit(), so shutdown can dispose them all. */
const registry = new Set<RateLimitMiddleware>();

/** Disposes all registered limiters. Idempotent. */
export function disposeAllRateLimiters(): void {
  for (const limiter of registry) limiter.dispose();
  registry.clear();
}

/**
 * Atomic fixed-window counter store backed by Upstash Redis's REST API.
 * The Lua script increments and applies the first-hit expiry atomically.
 */
export class UpstashRedisCounterStore implements RateLimitCounterStore {
  private readonly endpoint: string;

  constructor(
    url: string,
    private readonly token: string,
    private readonly fetcher: typeof fetch = fetch,
  ) {
    const parsed = new URL(url);
    if (parsed.protocol !== "https:") {
      throw new Error("UPSTASH_REDIS_REST_URL must use HTTPS.");
    }
    this.endpoint = parsed.toString().replace(/\/+$/, "");
    if (!this.token.trim()) {
      throw new Error("UPSTASH_REDIS_REST_TOKEN must not be empty.");
    }
  }

  async increment(
    key: string,
    ttlMs: number,
  ): Promise<{ count: number; ttlMs: number }> {
    const response = await this.fetcher(this.endpoint, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${this.token}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify([
        "EVAL",
        REDIS_INCREMENT_SCRIPT,
        "1",
        key,
        String(Math.max(1, Math.ceil(ttlMs))),
      ]),
      signal: AbortSignal.timeout(2_000),
    });
    if (!response.ok) {
      throw new Error(`Rate-limit Redis returned HTTP ${response.status}.`);
    }

    const payload: unknown = await response.json();
    if (!payload || typeof payload !== "object" || !("result" in payload)) {
      throw new Error("Rate-limit Redis returned an invalid response.");
    }
    const result = (payload as { result?: unknown }).result;
    if (
      !Array.isArray(result) ||
      result.length !== 2 ||
      !Number.isSafeInteger(Number(result[0])) ||
      !Number.isFinite(Number(result[1]))
    ) {
      throw new Error("Rate-limit Redis returned an invalid counter result.");
    }

    return {
      count: Number(result[0]),
      ttlMs: Math.max(0, Number(result[1])),
    };
  }
}

/**
 * Bounded development-only fallback. Expired entries are removed on demand;
 * when all slots are active, new keys fail closed rather than evicting a live
 * counter and silently weakening a limit.
 */
export class InMemoryRateLimitCounterStore implements RateLimitCounterStore {
  private readonly hits = new Map<string, { count: number; expiresAt: number }>();

  constructor(private readonly maxEntries = LOCAL_MAX_ENTRIES) {
    if (!Number.isInteger(maxEntries) || maxEntries < 1) {
      throw new Error("maxEntries must be a positive integer.");
    }
  }

  async increment(
    key: string,
    ttlMs: number,
  ): Promise<{ count: number; ttlMs: number }> {
    const now = Date.now();
    const existing = this.hits.get(key);
    if (existing && existing.expiresAt > now) {
      existing.count += 1;
      return {
        count: existing.count,
        ttlMs: Math.max(0, existing.expiresAt - now),
      };
    }
    if (existing) this.hits.delete(key);

    if (this.hits.size >= this.maxEntries) this.prune(now);
    if (this.hits.size >= this.maxEntries) {
      throw new Error("Development rate-limit store reached its capacity.");
    }

    const expiresAt = now + Math.max(1, ttlMs);
    this.hits.set(key, { count: 1, expiresAt });
    return { count: 1, ttlMs: expiresAt - now };
  }

  get size(): number {
    return this.hits.size;
  }

  private prune(now: number): void {
    for (const [key, entry] of this.hits) {
      if (entry.expiresAt <= now) this.hits.delete(key);
    }
  }
}

const localDevelopmentStore = new InMemoryRateLimitCounterStore();
let cachedRedis:
  | { url: string; token: string; store: UpstashRedisCounterStore }
  | undefined;
let hasTestStoreOverride = false;
let testStoreOverride: RateLimitCounterStore | undefined;

/** Injects a shared fake store in route-level tests and returns a restore hook. */
export function setRateLimitStoreForTesting(
  store: RateLimitCounterStore,
): () => void {
  const previousStore = testStoreOverride;
  const previouslyOverridden = hasTestStoreOverride;
  testStoreOverride = store;
  hasTestStoreOverride = true;
  return () => {
    testStoreOverride = previousStore;
    hasTestStoreOverride = previouslyOverridden;
  };
}

/** Validate startup configuration without revealing or logging the token. */
export function validateRateLimitConfiguration(
  env: NodeJS.ProcessEnv = process.env,
): void {
  const url = env.UPSTASH_REDIS_REST_URL?.trim();
  const token = env.UPSTASH_REDIS_REST_TOKEN?.trim();
  const production = env.NODE_ENV === "production";

  if (!url && !token) {
    if (production) {
      throw new Error(
        "Production rate limiting requires UPSTASH_REDIS_REST_URL and UPSTASH_REDIS_REST_TOKEN.",
      );
    }
    return;
  }
  if (!url || !token) {
    throw new Error(
      "UPSTASH_REDIS_REST_URL and UPSTASH_REDIS_REST_TOKEN must be configured together.",
    );
  }

  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    throw new Error("UPSTASH_REDIS_REST_URL must be a valid HTTPS URL.");
  }
  if (parsed.protocol !== "https:") {
    throw new Error("UPSTASH_REDIS_REST_URL must use HTTPS.");
  }
}

function getCounterStore(): RateLimitCounterStore {
  if (hasTestStoreOverride && testStoreOverride) return testStoreOverride;

  const url = process.env.UPSTASH_REDIS_REST_URL?.trim();
  const token = process.env.UPSTASH_REDIS_REST_TOKEN?.trim();
  if (url || token) {
    validateRateLimitConfiguration();
    if (!url || !token) {
      throw new Error(
        "UPSTASH_REDIS_REST_URL and UPSTASH_REDIS_REST_TOKEN must be configured together.",
      );
    }
    if (!cachedRedis || cachedRedis.url !== url || cachedRedis.token !== token) {
      cachedRedis = {
        url,
        token,
        store: new UpstashRedisCounterStore(url, token),
      };
    }
    return cachedRedis.store;
  }

  if (process.env.NODE_ENV === "production") {
    throw new Error(
      "Production rate limiting requires UPSTASH_REDIS_REST_URL and UPSTASH_REDIS_REST_TOKEN.",
    );
  }
  return localDevelopmentStore;
}

function anonymousIdentity(req: Request): string {
  // Express resolves req.ip through the trusted proxy chain configured in app.ts.
  // Never parse X-Forwarded-For directly.
  return req.ip ?? req.socket.remoteAddress ?? "unknown";
}

export function rateLimit({
  category,
  windowMs,
  max,
  identity = anonymousIdentity,
  store,
}: {
  /** Stable category name keeps each endpoint's budget independent. */
  category: string;
  windowMs: number;
  max: number;
  identity?: (req: Request) => string;
  /** Optional dependency injection for isolated middleware tests. */
  store?: RateLimitCounterStore;
}): RateLimitMiddleware {
  if (!/^[a-zA-Z0-9:_-]{1,100}$/.test(category)) {
    throw new Error("Rate-limit category must be a short stable identifier.");
  }
  if (!Number.isSafeInteger(windowMs) || windowMs <= 0) {
    throw new Error("windowMs must be a positive integer.");
  }
  if (!Number.isSafeInteger(max) || max <= 0) {
    throw new Error("max must be a positive integer.");
  }

  const middleware: RequestHandler = async (req, res, next) => {
    try {
      const now = Date.now();
      const windowId = Math.floor(now / windowMs);
      const windowEnd = (windowId + 1) * windowMs;
      const identityHash = createHash("sha256")
        .update(identity(req))
        .digest("hex");
      const key = `${KEY_PREFIX}:${category}:${identityHash}:${windowId}`;
      const counter = await (store ?? getCounterStore()).increment(
        key,
        Math.max(1, windowEnd - now),
      );
      if (counter.count > max) {
        res.setHeader(
          "Retry-After",
          Math.max(1, Math.ceil((windowEnd - Date.now()) / 1000)),
        );
        res.status(429).json({
          success: false,
          code: "RATE_LIMITED",
          message: "Too many requests. Please try again later.",
        });
        return;
      }
      next();
    } catch (error) {
      req.log?.error(
        { err: error, category },
        "Rate-limit counter store unavailable",
      );
      res.setHeader("Retry-After", STORE_UNAVAILABLE_RETRY_AFTER_SECONDS);
      res.status(503).json({
        success: false,
        code: "RATE_LIMIT_STORE_UNAVAILABLE",
        message: "Request protection is temporarily unavailable. Please try again.",
      });
    }
  };

  const limiter = Object.assign(middleware, {
    dispose: () => {
      registry.delete(limiter);
    },
  });
  registry.add(limiter);
  return limiter;
}