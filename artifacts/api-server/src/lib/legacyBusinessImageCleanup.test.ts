import assert from "node:assert/strict";
import test from "node:test";
import { resolveLegacyBusinessImageObjectPath } from "./legacyBusinessImageCleanup";

const objectPath = "/objects/uploads/550e8400-e29b-41d4-a716-446655440000";

test("resolves only canonical private upload object paths", () => {
  assert.equal(resolveLegacyBusinessImageObjectPath(objectPath, "/bucket"), objectPath);
  assert.equal(
    resolveLegacyBusinessImageObjectPath(
      "/api/storage/public-assets/uploads/550e8400-e29b-41d4-a716-446655440000",
      "/bucket",
    ),
    objectPath,
  );
  assert.equal(
    resolveLegacyBusinessImageObjectPath(
      "https://storage.googleapis.com/bucket/uploads/550e8400-e29b-41d4-a716-446655440000",
      "/bucket",
    ),
    objectPath,
  );
});

test("does not resolve unknown URLs, buckets, upload names, or traversal paths", () => {
  for (const value of [
    "https://example.com/logo.png",
    "https://storage.googleapis.com/another-bucket/uploads/550e8400-e29b-41d4-a716-446655440000",
    "/objects/uploads/not-a-uuid",
    "/objects/uploads/../private-file",
    "/api/storage/objects/uploads/550e8400-e29b-41d4-a716-446655440000?download=1",
  ]) {
    assert.equal(resolveLegacyBusinessImageObjectPath(value, "/bucket"), null);
  }
});