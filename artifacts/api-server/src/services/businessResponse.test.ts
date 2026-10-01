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