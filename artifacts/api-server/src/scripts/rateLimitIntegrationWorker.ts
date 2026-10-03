import express from "express";
import {
  UpstashRedisCounterStore,
  rateLimit,
  type RateLimitCounterStore,
} from "../middlewares/rateLimit.ts";

const INTEGRATION_NAMESPACE = "reviewmystore:rate-limit-integration:v1";
const WINDOW_MS = 5 * 60 * 1_000;
const MAX_REQUESTS = 3;
const app = express();

async function main(): Promise<void> {
  const runId = process.env.RATE_LIMIT_INTEGRATION_RUN_ID;
  const url = process.env.UPSTASH_REDIS_REST_URL;
  const token = process.env.UPSTASH_REDIS_REST_TOKEN;
  if (!runId || !url || !token) throw new Error();

  const redis = new UpstashRedisCounterStore(url, token);
  const namespacedStore: RateLimitCounterStore = {
    increment(key, ttlMs) {
      return redis.increment(`${INTEGRATION_NAMESPACE}:${key}`, ttlMs);
    },
  };
  const limiter = rateLimit({
    category: `integration:${runId}`,
    windowMs: WINDOW_MS,
    max: MAX_REQUESTS,
    identity: () => `integration:${runId}`,
    store: namespacedStore,
  });

  let requestCount = 0;
  let server: ReturnType<typeof app.listen>;
  app.get(
    "/limited",
    (_req, res, next) => {
      requestCount += 1;
      res.once("finish", () => {
        if (requestCount === 4) {
          server.close(() => limiter.dispose());
        }
      });
      next();
    },
    limiter,
    (_req, res) => {
      res.sendStatus(204);
    },
  );

  server = app.listen(0, "127.0.0.1", () => {
    const address = server.address();
    if (!address || typeof address === "string") {
      server.close(() => limiter.dispose());
      throw new Error();
    }
    process.stdout.write(`${JSON.stringify({ port: address.port })}\n`);
  });
}

main().catch(() => {
  // Never print provider diagnostics, request headers, or credentials.
  process.exitCode = 1;
});