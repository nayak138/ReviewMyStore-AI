import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, test } from "node:test";
import { and, eq } from "drizzle-orm";
import {
  cafeRestaurantSurpriseMeReservationsTable,
  cafeRestaurantSurpriseMeUsagePeriodsTable,
  db,
  pool,
} from "@workspace/db";
import {
  CafeSurpriseMeQuotaError,
  reserveSurpriseMeRequest,
  setSurpriseMePlatformScopeNamespaceForTests,
  surpriseMePlatformScopeKey,
} from "./cafeSurpriseMeUsage";

const profileId = randomUUID();
const spendProfileId = randomUUID();
const periodDay = new Date().toISOString().slice(0, 10);
let verifiedDevelopment = false;
// Never reserve against the genuine shared PLATFORM:{day} spending row.
const testPlatformNamespace = `usage-${randomUUID()}`;
setSurpriseMePlatformScopeNamespaceForTests(testPlatformNamespace);
const testPlatformScopeKey = surpriseMePlatformScopeKey(periodDay);

async function assertVerifiedDevelopment() {
  if (
    process.env.NODE_ENV === "production" ||
    process.env.REPLIT_DEPLOYMENT === "1"
  ) {
    throw new Error("Surprise Me usage tests cannot run in a deployed environment.");
  }
  const result = await pool.query<{
    name: string;
    oid: string;
    system_identifier: string;
  }>(`
    SELECT
      current_database() AS name,
      (SELECT oid FROM pg_database WHERE datname = current_database())::text AS oid,
      (SELECT system_identifier::text FROM pg_control_system()) AS system_identifier
  `);
  const row = result.rows[0];
  const connectionHost = new URL(process.env.DATABASE_URL ?? "postgres://invalid/invalid")
    .hostname.toLowerCase();
  if (
    row?.name !== "heliumdb" ||
    row.oid !== "16384" ||
    row.system_identifier !== "7669936998506754068" ||
    connectionHost !== "helium" ||
    new URL(process.env.DATABASE_URL ?? "postgres://invalid/invalid").pathname !== "/heliumdb"
  ) {
    throw new Error("Refusing to run Surprise Me usage tests outside the verified Development database.");
  }
  verifiedDevelopment = true;
}

after(async () => {
  setSurpriseMePlatformScopeNamespaceForTests(undefined);
  if (!verifiedDevelopment) return;
  await db
    .delete(cafeRestaurantSurpriseMeUsagePeriodsTable)
    .where(eq(cafeRestaurantSurpriseMeUsagePeriodsTable.scopeKey, testPlatformScopeKey));
  for (const id of [profileId, spendProfileId]) {
    await db
      .delete(cafeRestaurantSurpriseMeReservationsTable)
      .where(
        and(
          eq(cafeRestaurantSurpriseMeReservationsTable.profileId, id),
          eq(cafeRestaurantSurpriseMeReservationsTable.periodDay, periodDay),
        ),
      );
    await db
      .delete(cafeRestaurantSurpriseMeUsagePeriodsTable)
      .where(
        and(
          eq(cafeRestaurantSurpriseMeUsagePeriodsTable.profileId, id),
          eq(cafeRestaurantSurpriseMeUsagePeriodsTable.periodDay, periodDay),
        ),
      );
  }
});

test("tests reserve platform spending only in an isolated test row", () => {
  assert.match(testPlatformScopeKey, /^PLATFORM-TEST:usage-/);
  assert.notEqual(testPlatformScopeKey, `PLATFORM:${periodDay}`);
});

test("normal runtime cannot enable the test-only platform scope", () => {
  const original = process.env.NODE_ENV;
  setSurpriseMePlatformScopeNamespaceForTests(undefined);
  process.env.NODE_ENV = "production";
  try {
    assert.throws(
      () => setSurpriseMePlatformScopeNamespaceForTests("normal-runtime"),
      /only available in test processes/,
    );
    assert.equal(surpriseMePlatformScopeKey(periodDay), `PLATFORM:${periodDay}`);
  } finally {
    if (original === undefined) delete process.env.NODE_ENV;
    else process.env.NODE_ENV = original;
    setSurpriseMePlatformScopeNamespaceForTests(testPlatformNamespace);
  }
});

test(
  "concurrent daily reservations allow exactly 200 Cafe requests and reject the rest",
  { timeout: 60_000 },
  async () => {
    await assertVerifiedDevelopment();
    const attempts = await Promise.all(
      Array.from({ length: 205 }, async () => {
        try {
          return {
            ok: true as const,
            reservation: await reserveSurpriseMeRequest(profileId, 0),
          };
        } catch (error) {
          if (error instanceof CafeSurpriseMeQuotaError) {
            return { ok: false as const };
          }
          throw error;
        }
      }),
    );
    assert.equal(attempts.filter((attempt) => attempt.ok).length, 200);
    assert.equal(attempts.filter((attempt) => !attempt.ok).length, 5);
  },
);

test(
  "concurrent monetary spending cap ($1.00/Cafe/day) rejects excess spend independently of the 200-request quota",
  { timeout: 60_000 },
  async () => {
    await assertVerifiedDevelopment();
    const tenCentsEach = 10_000_000; // $0.01 per request; 100 requests = $1.00 cap
    const attempts = await Promise.all(
      Array.from({ length: 115 }, async () => {
        try {
          return {
            ok: true as const,
            reservation: await reserveSurpriseMeRequest(
              spendProfileId,
              tenCentsEach,
            ),
          };
        } catch (error) {
          if (error instanceof CafeSurpriseMeQuotaError) {
            return { ok: false as const };
          }
          throw error;
        }
      }),
    );
    assert.equal(attempts.filter((attempt) => attempt.ok).length, 100);
    assert.equal(attempts.filter((attempt) => !attempt.ok).length, 15);
  },
);
