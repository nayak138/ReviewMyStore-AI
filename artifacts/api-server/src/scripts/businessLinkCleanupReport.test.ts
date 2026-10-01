import assert from "node:assert/strict";
import test from "node:test";
import { buildBusinessLinkCleanupReportEntry } from "./businessLinkCleanupReport";

test("cleanup report identifies a business and cleared fields without URL values", () => {
  const unsafeValues = {
    website: "javascript:alert('private legacy value')",
    instagramUrl: "https://instagram.com.evil.test/legacy",
    facebookUrl: "//facebook.com/legacy",
  };
  const report = buildBusinessLinkCleanupReportEntry(
    { id: "business-42", name: "Northstar Coffee" },
    Object.keys(unsafeValues) as Array<keyof typeof unsafeValues>,
  );
  const serialized = JSON.stringify(report);

  assert.deepEqual(report, {
    businessId: "business-42",
    businessName: "Northstar Coffee",
    clearedFields: ["website", "instagramUrl", "facebookUrl"],
  });
  for (const value of Object.values(unsafeValues)) {
    assert.equal(serialized.includes(value), false);
  }
});