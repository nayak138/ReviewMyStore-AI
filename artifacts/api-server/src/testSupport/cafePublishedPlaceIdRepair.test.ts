import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { pool } from "@workspace/db";
import { assertIsolatedTestDatabase } from "./isolatedTestDatabase";
import { getPublicCafeReviewSettings } from "../services/cafeRestaurantEngagementService";

const repairSql = readFileSync(
  "migrations/cafe-independence-published-place-id-repair.sql",
  "utf8",
);

async function applyRepair(): Promise<number> {
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    const result = await client.query(repairSql);
    await client.query("COMMIT");
    const results = Array.isArray(result) ? result : [result];
    const updateResult = results.find((entry) => entry.command === "UPDATE");
    return updateResult?.rowCount ?? 0;
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally {
    client.release();
  }
}

test("corrective published_google_place_id repair is narrowly scoped and idempotent", async (t) => {
  await assertIsolatedTestDatabase(pool);
  const runKey = `repair_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
  const orgId = `${runKey}_org`;

  t.after(async () => {
    await pool.query(
      "DELETE FROM redirect_links WHERE cafe_profile_id IN (SELECT id FROM cafe_restaurant_profiles WHERE organization_id = $1)",
      [orgId],
    );
    await pool.query("DELETE FROM organizations WHERE id = $1", [orgId]);
  });

  const usage1 = `${runKey}_usage_1`;
  const usage2 = `${runKey}_usage_2`;
  const biz1 = `${runKey}_biz_1`;
  const biz2 = `${runKey}_biz_2`;
  const bizCleared = `${runKey}_biz_cleared`;
  const bizManual = `${runKey}_biz_manual`;
  const bizExisting = `${runKey}_biz_existing`;
  const bizDraft = `${runKey}_biz_draft`;
  const cafe1 = `${runKey}_cafe_1`;
  const cafe2 = `${runKey}_cafe_2`;
  const cafeCleared = `${runKey}_cafe_cleared`;
  const cafeManual = `${runKey}_cafe_manual`;
  const cafeExisting = `${runKey}_cafe_existing`;
  const cafeDraft = `${runKey}_cafe_draft`;
  const cafeStandalone = `${runKey}_cafe_standalone`;
  const slug1 = `${runKey}-saffron`;
  const slug2 = `${runKey}-brew`;
  const qr1 = `${runKey.slice(-6)}qr01`;
  const qr2 = `${runKey.slice(-6)}qr02`;

  const snapshot1 = JSON.stringify({
    displayName: "Legacy Saffron",
    features: { googleReviews: true, menu: true },
    businessContact: { address: "101 Legacy Road" },
  });
  const snapshot2 = JSON.stringify({
    displayName: "Legacy Brew House",
    features: { googleReviews: true, menu: true },
    businessContact: { phone: "+919876543210" },
  });

  await pool.query(
    `INSERT INTO organizations (id, name, slug, ai_quota, cafe_restaurants_limit)
     VALUES ($1, 'Repair Rehearsal Org', $2, 100, 10)`,
    [orgId, `${runKey}-org`],
  );

  await pool.query(
    `INSERT INTO public_review_usage_accounts (id, organization_id)
     VALUES ($1, $3), ($2, $3)`,
    [usage1, usage2, orgId],
  );

  await pool.query(
    `INSERT INTO public_review_usage_periods (id, usage_account_id, organization_id, period_start, period_end, "limit", used, reserved)
     VALUES ($1, $2, $3, '2026-12-01T00:00:00Z', '2027-01-01T00:00:00Z', 600, 42, 0)`,
    [`${runKey}_period_1`, usage1, orgId],
  );

  await pool.query(
    `INSERT INTO businesses (id, name, slug, category, organization_id, google_place_id, public_review_usage_account_id)
     VALUES
       ($1, 'Biz 1', $7, 'Cafe', $13, 'PlaceLegacyOne123', $14),
       ($2, 'Biz 2', $8, 'Cafe', $13, 'PlaceLegacyTwo456', $15),
       ($3, 'Biz Cleared', $9, 'Cafe', $13, 'PlaceCleared789', NULL),
       ($4, 'Biz Manual', $10, 'Cafe', $13, 'PlaceManualBiz000', NULL),
       ($5, 'Biz Existing', $11, 'Cafe', $13, 'PlaceBizOld999', NULL),
       ($6, 'Biz Draft', $12, 'Cafe', $13, 'PlaceDraftBiz111', NULL)`,
    [
      biz1,
      biz2,
      bizCleared,
      bizManual,
      bizExisting,
      bizDraft,
      `${runKey}-b1`,
      `${runKey}-b2`,
      `${runKey}-b3`,
      `${runKey}-b4`,
      `${runKey}-b5`,
      `${runKey}-b6`,
      orgId,
      usage1,
      usage2,
    ],
  );

  await pool.query(
    `INSERT INTO cafe_restaurant_profiles (
       id, organization_id, business_id, slug, display_name, status,
       published_snapshot, published_at,
       google_place_id, published_google_place_id,
       google_place_id_source, google_metrics_source, google_place_verified_at,
       google_rating, google_review_count, public_review_usage_account_id
     )
     VALUES
       ($1, $8, $9, $10, 'Legacy Saffron', 'PUBLISHED', $11::jsonb, now(), 'PlaceLegacyOne123', NULL, 'LEGACY_UNKNOWN', 'LEGACY_UNVERIFIED', NULL, NULL, NULL, $12),
       ($2, $8, $13, $14, 'Legacy Brew House', 'PUBLISHED', $15::jsonb, now(), 'PlaceLegacyTwo456', NULL, 'LEGACY_UNKNOWN', 'LEGACY_UNVERIFIED', NULL, 4.8, 120, $16),
       ($3, $8, $17, $18, 'Cleared Place Cafe', 'PUBLISHED', $11::jsonb, now(), NULL, NULL, 'LEGACY_UNKNOWN', 'LEGACY_UNVERIFIED', NULL, NULL, NULL, NULL),
       ($4, $8, $19, $20, 'Manual Place Cafe', 'PUBLISHED', $11::jsonb, now(), 'PlaceManualBiz000', NULL, 'MANUAL', 'LEGACY_UNVERIFIED', NULL, NULL, NULL, NULL),
       ($5, $8, $21, $22, 'Existing Valid Cafe', 'PUBLISHED', $11::jsonb, now(), 'PlaceBizOld999', 'PlaceAlreadyValid555', 'LEGACY_UNKNOWN', 'LEGACY_UNVERIFIED', NULL, NULL, NULL, NULL),
       ($6, $8, $23, $24, 'Draft Legacy Cafe', 'DRAFT', NULL, NULL, 'PlaceDraftBiz111', NULL, 'LEGACY_UNKNOWN', 'LEGACY_UNVERIFIED', NULL, NULL, NULL, NULL),
       ($7, $8, NULL, $25, 'Standalone Cafe', 'PUBLISHED', $11::jsonb, now(), NULL, NULL, 'LEGACY_UNKNOWN', 'LEGACY_UNVERIFIED', NULL, NULL, NULL, NULL)`,
    [
      cafe1,
      cafe2,
      cafeCleared,
      cafeManual,
      cafeExisting,
      cafeDraft,
      cafeStandalone,
      orgId,
      biz1,
      slug1,
      snapshot1,
      usage1,
      biz2,
      slug2,
      snapshot2,
      usage2,
      bizCleared,
      `${runKey}-cleared`,
      bizManual,
      `${runKey}-manual`,
      bizExisting,
      `${runKey}-existing`,
      bizDraft,
      `${runKey}-draft`,
      `${runKey}-standalone`,
    ],
  );

  await pool.query(
    `INSERT INTO cafe_restaurant_review_settings (profile_id, enabled)
     VALUES ($1, true), ($2, true)`,
    [cafe1, cafe2],
  );

  await pool.query(
    `INSERT INTO redirect_links (id, code, source_type, target_type, cafe_profile_id)
     VALUES ($1, $2, 'QR', 'CAFE', $3), ($4, $5, 'QR', 'CAFE', $6)`,
    [`${runKey}_rl1`, qr1, cafe1, `${runKey}_rl2`, qr2, cafe2],
  );

  const beforeSnapshots = await pool.query(
    `SELECT id, md5(published_snapshot::text) AS snap_md5
     FROM cafe_restaurant_profiles
     WHERE id IN ($1, $2)
     ORDER BY id`,
    [cafe1, cafe2],
  );

  // Before repair, both affected profiles return 404 from public review settings.
  await assert.rejects(() => getPublicCafeReviewSettings(slug1));
  await assert.rejects(() => getPublicCafeReviewSettings(slug2));

  // First execution repairs ONLY the two affected legacy PUBLISHED profiles.
  const firstCount = await applyRepair();
  assert.equal(firstCount, 2);

  // Second execution is a no-op (idempotent).
  const secondCount = await applyRepair();
  assert.equal(secondCount, 0);

  const afterRows = await pool.query(
    `SELECT id, status, google_place_id, published_google_place_id,
            google_place_id_source, google_metrics_source, google_place_verified_at,
            google_rating, google_review_count, public_review_usage_account_id,
            md5(published_snapshot::text) AS snap_md5
     FROM cafe_restaurant_profiles
     WHERE organization_id = $1`,
    [orgId],
  );
  const byId = new Map(afterRows.rows.map((row) => [row.id as string, row]));

  assert.equal(byId.get(cafe1)?.published_google_place_id, "PlaceLegacyOne123");
  assert.equal(byId.get(cafe1)?.google_place_id_source, "LEGACY_UNKNOWN");
  assert.equal(byId.get(cafe1)?.google_metrics_source, "LEGACY_UNVERIFIED");
  assert.equal(byId.get(cafe1)?.google_place_verified_at, null);
  assert.equal(byId.get(cafe1)?.google_rating, null);
  assert.equal(byId.get(cafe1)?.public_review_usage_account_id, usage1);

  assert.equal(byId.get(cafe2)?.published_google_place_id, "PlaceLegacyTwo456");
  assert.equal(byId.get(cafe2)?.google_place_id_source, "LEGACY_UNKNOWN");
  assert.equal(byId.get(cafe2)?.google_metrics_source, "LEGACY_UNVERIFIED");
  assert.equal(byId.get(cafe2)?.google_place_verified_at, null);
  assert.equal(byId.get(cafe2)?.google_rating, 4.8);
  assert.equal(byId.get(cafe2)?.google_review_count, 120);
  assert.equal(byId.get(cafe2)?.public_review_usage_account_id, usage2);

  // Snapshots untouched
  for (const prev of beforeSnapshots.rows) {
    assert.equal(byId.get(prev.id as string)?.snap_md5, prev.snap_md5);
  }

  // Non-matching profiles strictly untouched
  assert.equal(byId.get(cafeCleared)?.published_google_place_id, null);
  assert.equal(byId.get(cafeManual)?.published_google_place_id, null);
  assert.equal(byId.get(cafeExisting)?.published_google_place_id, "PlaceAlreadyValid555");
  assert.equal(byId.get(cafeDraft)?.published_google_place_id, null);
  assert.equal(byId.get(cafeStandalone)?.published_google_place_id, null);

  // Usage period and QR redirect links untouched
  const periodRow = await pool.query(
    `SELECT used, reserved FROM public_review_usage_periods WHERE id = $1`,
    [`${runKey}_period_1`],
  );
  assert.equal(periodRow.rows[0]?.used, 42);
  assert.equal(periodRow.rows[0]?.reserved, 0);

  const qrRows = await pool.query(
    `SELECT code, cafe_profile_id FROM redirect_links WHERE cafe_profile_id IN ($1, $2) ORDER BY code`,
    [cafe1, cafe2],
  );
  assert.equal(qrRows.rows.length, 2);

  // Public review settings now succeed for both repaired profiles
  const settings1 = await getPublicCafeReviewSettings(slug1);
  assert.equal(settings1.aiDraftingAvailable, true);
  assert.ok(settings1.googleReviewUrl.includes("PlaceLegacyOne123"));

  const settings2 = await getPublicCafeReviewSettings(slug2);
  assert.equal(settings2.aiDraftingAvailable, true);
  assert.ok(settings2.googleReviewUrl.includes("PlaceLegacyTwo456"));
});
