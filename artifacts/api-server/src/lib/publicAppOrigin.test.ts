import assert from "node:assert/strict";
import { test } from "node:test";
import {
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