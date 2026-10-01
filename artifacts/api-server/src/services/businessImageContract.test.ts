import assert from "node:assert/strict";
import test from "node:test";
import {
  CreateBusinessBody,
  GetPublicReviewPageResponse,
  ListBusinessesResponse,
  UpdateBusinessBody,
} from "@workspace/api-zod";

test("business API contracts omit owner-uploaded logo and cover fields", () => {
  const businessResponse = ListBusinessesResponse.shape.businesses.element;
  for (const schema of [
    CreateBusinessBody,
    UpdateBusinessBody,
    businessResponse,
  ]) {
    assert.equal("logoUrl" in schema.shape, false);
    assert.equal("coverImageUrl" in schema.shape, false);
  }
});

test("business API contracts retain Google Places photo fields", () => {
  const businessResponse = ListBusinessesResponse.shape.businesses.element;
  assert.ok("placeImageUrl" in CreateBusinessBody.shape);
  assert.ok("placeImageUrl" in UpdateBusinessBody.shape);
  assert.ok("placeImageUrl" in businessResponse.shape);
  assert.ok(
    "headerImageUrl" in GetPublicReviewPageResponse.shape.business.shape,
  );
});