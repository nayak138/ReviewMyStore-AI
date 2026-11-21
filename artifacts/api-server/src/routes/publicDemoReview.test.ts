import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import express from "express";
import type { Server } from "node:http";
import {
  InMemoryRateLimitCounterStore,
  setRateLimitStoreForTesting,
} from "../middlewares/rateLimit.ts";

let server: Server;
let base = "";
let restoreStore: (() => void) | undefined;

before(async () => {
  restoreStore = setRateLimitStoreForTesting(
    new InMemoryRateLimitCounterStore(),
  );
  const { default: router } = await import("./publicDemoReview.ts");
  const app = express();
  app.set("trust proxy", true);
  app.use(express.json());
  app.use("/", router);
  await new Promise<void>((resolve) => {
    server = app.listen(0, () => resolve());
  });
  const address = server.address();
  if (typeof address === "object" && address) {
    base = `http://127.0.0.1:${address.port}`;
  }
});

after(async () => {
  await new Promise<void>((resolve, reject) => {
    if (!server) return resolve();
    server.close((error) => (error ? reject(error) : resolve()));
  });
  restoreStore?.();
});

test("demo review generation allows 10 requests per minute and then returns 429", async () => {
  const request = () =>
    fetch(`${base}/public/demo-review/generate`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "X-Forwarded-For": "203.0.113.77",
      },
      body: JSON.stringify({}),
    });

  for (let attempt = 0; attempt < 10; attempt += 1) {
    assert.equal((await request()).status, 400);
  }
  const blocked = await request();
  assert.equal(blocked.status, 429);
  assert.equal(
    ((await blocked.json()) as { code: string }).code,
    "RATE_LIMITED",
  );
  assert.ok(blocked.headers.get("retry-after"));
});