import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import express from "express";
import type { Server } from "node:http";
import { openrouter } from "@workspace/integrations-openrouter-ai";
import {
  InMemoryRateLimitCounterStore,
  setRateLimitStoreForTesting,
} from "../middlewares/rateLimit.ts";

let server: Server;
let base = "";
let restoreStore: (() => void) | undefined;
const originalCreate = openrouter.chat.completions.create;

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
  openrouter.chat.completions.create = originalCreate;
  restoreStore?.();
});

function request(ip: string, body: unknown = {}) {
  return fetch(`${base}/public/demo-review/generate`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "X-Forwarded-For": ip,
    },
    body: JSON.stringify(body),
  });
}

function validBody(overrides: Record<string, unknown> = {}) {
  return {
    sessionId: "landing-demo-test",
    keywords: ["helpful staff"],
    rating: 5,
    tone: "WARM",
    ...overrides,
  };
}

test("demo review generation allows 10 requests per minute per IP and then returns 429", async () => {
  const makeRequest = () => request("203.0.113.77");

  for (let attempt = 0; attempt < 10; attempt += 1) {
    assert.equal((await makeRequest()).status, 400);
  }
  const blocked = await makeRequest();
  assert.equal(blocked.status, 429);
  assert.equal(
    ((await blocked.json()) as { code: string }).code,
    "RATE_LIMITED",
  );
  assert.ok(blocked.headers.get("retry-after"));
});

test("demo rejects oversized keyword lists and keyword strings before provider work", async () => {
  const tooManyKeywords = await request(
    "203.0.113.78",
    validBody({ keywords: Array.from({ length: 9 }, () => "keyword") }),
  );
  assert.equal(tooManyKeywords.status, 400);

  const tooLongKeyword = await request(
    "203.0.113.79",
    validBody({ keywords: ["x".repeat(61)] }),
  );
  assert.equal(tooLongKeyword.status, 400);

  const tooLongSessionId = await request(
    "203.0.113.80",
    validBody({ sessionId: "x".repeat(129) }),
  );
  assert.equal(tooLongSessionId.status, 400);
});

test("demo provider calls are capped at 350 completion tokens", async () => {
  let maxTokens: number | null | undefined;
  openrouter.chat.completions.create = (async (...args) => {
    maxTokens = args[0].max_tokens;
    return {
      choices: [{ message: { content: "A concise generated review." } }],
    };
  }) as typeof openrouter.chat.completions.create;

  const response = await request("203.0.113.81", validBody());
  assert.equal(response.status, 200);
  assert.equal(maxTokens, 350);
});

test("demo global budget applies across distinct source IPs", async () => {
  restoreStore?.();
  restoreStore = setRateLimitStoreForTesting(
    new InMemoryRateLimitCounterStore(),
  );

  for (let attempt = 0; attempt < 100; attempt += 1) {
    const response = await request(`198.51.100.${(attempt % 250) + 1}`);
    assert.equal(
      response.status,
      400,
      `global request ${attempt + 1} should reach validation`,
    );
  }

  const blocked = await request("192.0.2.99");
  assert.equal(blocked.status, 429);
  assert.equal(
    ((await blocked.json()) as { code: string }).code,
    "RATE_LIMITED",
  );
  assert.ok(blocked.headers.get("retry-after"));
});