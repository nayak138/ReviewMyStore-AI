import assert from "node:assert/strict";
import test from "node:test";
import { businessForViewer } from "./businessResponse";

test("business responses keep agency notes private from team members", () => {
  const business = {
    id: "business-1",
    agencyNotes: "Internal renewal discussion",
  };

  assert.equal(businessForViewer(business, "OWNER").agencyNotes, business.agencyNotes);
  assert.deepEqual(
    JSON.parse(JSON.stringify(businessForViewer(business, "TEAM_MEMBER"))),
    { id: business.id },
  );
});

test("business responses replace unsafe legacy contact links with null", () => {
  const unsafeWebsite = "javascript:alert('legacy value')";
  const unsafeInstagram = "https://instagram.com.evil.test/store";
  const business = {
    id: "business-1",
    website: unsafeWebsite,
    instagramUrl: unsafeInstagram,
    facebookUrl: "https://www.facebook.com/store",
  };

  const response = businessForViewer(business, "OWNER");

  assert.equal(response.website, null);
  assert.equal(response.instagramUrl, null);
  assert.equal(response.facebookUrl, business.facebookUrl);
  assert.equal(JSON.stringify(response).includes(unsafeWebsite), false);
  assert.equal(JSON.stringify(response).includes(unsafeInstagram), false);
});