import assert from "node:assert/strict";
import { test } from "node:test";
import {
  getProductOrderOrigin,
  parsePublicAppOrigin,
  validatePublicAppOriginConfiguration,
} from "./publicAppOrigin";

test("public app origin normalizes trailing slashes and the default HTTPS port", () => {
  assert.equal(
    parsePublicAppOrigin(" https://5-star.ai:443/// "),
    "https://5-star.ai",
  );
});

test("public app origin allows an unset value outside production", () => {
  assert.equal(
    validatePublicAppOriginConfiguration({ NODE_ENV: "development" }),
    undefined,
  );
});

test("product-order links use the dev host rather than the live origin in test mode", () => {
  assert.equal(
    getProductOrderOrigin({
      NODE_ENV: "test",
      PUBLIC_APP_ORIGIN: "https://5-star.ai",
      REPLIT_DOMAINS: "5-star.ai",
      REPLIT_DEV_DOMAIN: "reviewmystore-test.replit.dev",
    }),
    "https://reviewmystore-test.replit.dev",
  );
});

test("product-order links fail closed if a dev host is missing or malformed", () => {
  assert.equal(
    getProductOrderOrigin({
      NODE_ENV: "development",
      PUBLIC_APP_ORIGIN: "https://5-star.ai",
    }),
    undefined,
  );
  assert.equal(
    getProductOrderOrigin({
      NODE_ENV: "development",
      REPLIT_DEV_DOMAIN: "https://reviewmystore-test.replit.dev/path",
    }),
    undefined,
  );
});

test("published product-order links use the canonical configured origin", () => {
  assert.equal(
    getProductOrderOrigin({
      NODE_ENV: "production",
      PUBLIC_APP_ORIGIN: "https://5-star.ai/",
      REPLIT_DEV_DOMAIN: "reviewmystore-test.replit.dev",
    }),
    "https://5-star.ai",
  );
});

test("production requires PUBLIC_APP_ORIGIN", () => {
  assert.throws(
    () => validatePublicAppOriginConfiguration({ NODE_ENV: "production" }),
    /Missing required production environment variable PUBLIC_APP_ORIGIN/,
  );
});

test("production rejects invalid PUBLIC_APP_ORIGIN values with actionable errors", () => {
  for (const value of [
    "not a URL",
    "http://5-star.ai",
    "https://user:password@5-star.ai",
    "https://5-star.ai/path",
    "https://5-star.ai?campaign=1",
    "https://5-star.ai#reviews",
  ]) {
    assert.throws(
      () =>
        validatePublicAppOriginConfiguration({
          NODE_ENV: "production",
          PUBLIC_APP_ORIGIN: value,
        }),
      /PUBLIC_APP_ORIGIN/,
      `Expected ${value} to be rejected`,
    );
  }
});