import assert from "node:assert/strict";
import { test } from "node:test";
import { BusinessUsageBusinessNotFoundError } from "./businessUsageService";
import { buildAdminPortalBusinessRows } from "./adminService";

const business = {
  id: "business-race-test",
  organizationId: "organization-race-test",
  name: "Race test business",
  slug: "race-test-business",
  category: "Retail",
  status: "ACTIVE",
  archivedAt: null,
  createdAt: new Date("2026-12-18T00:00:00.000Z"),
  organizationName: "Race test organization",
  organizationSlug: "race-test-organization",
};

test("Admin Portal skips only a business deleted before usage billing finishes", async () => {
  const deletedRows = await buildAdminPortalBusinessRows(
    [business],
    () => undefined,
    async () => {
      throw new BusinessUsageBusinessNotFoundError();
    },
  );
  assert.deepEqual(deletedRows, []);

  await assert.rejects(
    buildAdminPortalBusinessRows(
      [business],
      () => undefined,
      async () => {
        throw new Error("billing query failed");
      },
    ),
    /billing query failed/,
  );
});
