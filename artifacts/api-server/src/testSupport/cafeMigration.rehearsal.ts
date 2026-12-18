import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { pool } from "@workspace/db";
import { assertIsolatedTestDatabase } from "./isolatedTestDatabase";
import { itemSourceFingerprint } from "../services/cafeSurpriseMeLogic";
import { backfillCafeServingFacts } from "../services/cafeServingBackfill";
import { lookupRedirect } from "../services/redirectService";
import { isCafeRestaurantSchemaReady } from "../services/cafeRestaurantSchemaReadiness";
import { isCafeEngagementSchemaReady } from "../services/cafeRestaurantEngagementSchemaReadiness";
import { getCafeProfileAccess } from "../services/cafeRestaurantService";
import { getPublicCafeReviewSettings } from "../services/cafeRestaurantEngagementService";
import { db, usersTable } from "@workspace/db";

const sql = readFileSync("migrations/cafe-independence.sql", "utf8");
async function rows(query: string) {
  return (await pool.query(query)).rows;
}
async function apply() {
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    await client.query(sql);
    await client.query("COMMIT");
  } catch (e) {
    await client.query("ROLLBACK");
    throw e;
  } finally {
    client.release();
  }
}
async function snapshot() {
  const out: Record<string, unknown> = {};
  for (const table of [
    "organizations",
    "businesses",
    "campaigns",
    "redirect_links",
    "users",
    "product_orders",
    "product_entitlements",
    "business_usage_periods",
    "business_usage_reservations",
    "review_generation_reservations",
    "cafe_restaurant_profiles",
    "cafe_restaurant_memberships",
    "cafe_restaurant_menu_items",
    "cafe_restaurant_menu_variants",
    "cafe_restaurant_menu_categories",
    "cafe_restaurant_menu_revisions",
    "cafe_restaurant_surprise_me_item_metadata",
    "cafe_restaurant_analytics_daily",
  ]) {
    out[table] = await rows(`SELECT * FROM ${table} ORDER BY 1`);
  }
  return out;
}

test("isolated Cafe cutover, rollback, repeated DDL and staff facts", async (t) => {
  await assertIsolatedTestDatabase(pool);
  t.after(async () => {
    await pool.end();
  });
  const legacy = !(
    await rows("SELECT to_regclass('public_review_usage_accounts') AS id")
  )[0].id;
  if (!legacy) {
    await apply();
    await apply();
    assert.ok(await isCafeRestaurantSchemaReady());
    assert.ok(await isCafeEngagementSchemaReady());
    console.log("fresh final DDL plus two applications: ready");
    return;
  }
  const variant = { id: "v", label: "Regular", pricePaise: 24500 };
  const fp = itemSourceFingerprint(
    {
      id: "dish",
      name: "Dal",
      description: null,
      diet: "VEG",
      portionLabel: null,
      available: true,
      allergens: [],
      variants: [variant],
    },
    { id: "cat", name: "Mains" },
    variant,
  );
  await pool.query(`
 INSERT INTO organizations(id,name,slug,ai_quota) VALUES ('org','Test','test',37),('other','Other','other',0);
 INSERT INTO users(id,clerk_user_id,organization_id,name,email,role) VALUES ('staff','test','org','Test','staff@example.test','CAFE_TEAM_MEMBER'),('outside','other','other','Other','other@example.test','OWNER');
 INSERT INTO businesses(id,name,slug,category,organization_id,address,google_place_id,google_rating) VALUES ('biz','Legacy','legacy','Cafe','org','Test road','Place123456',4.3),('second','Second','second','Cafe','other',null,null,null);
 INSERT INTO campaigns(id,business_id,name,slug,status) VALUES ('camp','biz','Reviews','reviews','ACTIVE');
 INSERT INTO redirect_links(id,code,source_type,campaign_id) VALUES ('qr','abCDE23456','QR','camp');
 INSERT INTO cafe_restaurant_profiles(id,organization_id,business_id,slug,display_name,guest_theme,status,published_snapshot,published_at) VALUES ('cafe','org','biz','local','Local','{"accent":"#abcd12"}','PUBLISHED','{"displayName":"Local","features":{"googleReviews":true},"businessContact":{"address":"Test road"}}',now());
 INSERT INTO cafe_restaurant_review_settings(profile_id,enabled,campaign_id) VALUES ('cafe',true,'camp');
 INSERT INTO cafe_restaurant_memberships(organization_id,profile_id,user_id,permission) VALUES ('org','cafe','staff','MANAGE');
 INSERT INTO cafe_restaurant_menu_categories(id,profile_id,name) VALUES ('cat','cafe','Mains');
 INSERT INTO cafe_restaurant_menu_items(id,profile_id,category_id,name,diet) VALUES ('dish','cafe','cat','Dal','VEG'),('old','cafe','cat','Old','VEG');
 INSERT INTO cafe_restaurant_menu_variants(id,item_id,label,price_paise) VALUES ('v','dish','Regular',24500),('ov','old','Regular',10000);
 INSERT INTO cafe_restaurant_menu_revisions(profile_id,revision,snapshot) VALUES ('cafe',4,'{"categories":[{"id":"cat","items":[{"id":"dish","name":"Dal"}]}]}');
 INSERT INTO cafe_restaurant_surprise_me_item_metadata(profile_id,item_id,variant_id,source_fingerprint,serves_people,verified_by_user_id,verified_at) VALUES ('cafe','dish','v','${fp}',3,'staff',now()),('cafe','old','ov','stale',4,'staff',now());
 INSERT INTO cafe_restaurant_analytics_daily(profile_id,local_date,event_type,event_count) VALUES ('cafe','2026-10-01','cafe_open',12);
 INSERT INTO business_usage_periods(id,organization_id,business_id,metric,period_start,period_end,"limit",used) VALUES ('p','org','biz','PUBLIC_AI_GENERATIONS','2026-10-01','2026-11-01',600,119);
 INSERT INTO business_usage_reservations(id,organization_id,business_id,metric,period_start,amount,status) VALUES ('u','org','biz','PUBLIC_AI_GENERATIONS','2026-10-01',1,'SUCCEEDED');
 INSERT INTO review_generation_reservations(id,session_id,campaign_id,organization_id,status) VALUES ('r','session','camp','org','PENDING');
 INSERT INTO product_orders(id,request_id,product_id,product_name,amount,shipping_amount,mode,terms_version,payment_status,business_id,campaign_id) VALUES ('ord','req','QR_PDF','Test',99900,0,'TEST','test','PAID','biz','camp');
 INSERT INTO product_entitlements(business_id,order_id,mode) VALUES ('biz','ord','TEST');`);
  await assert.rejects(apply(), /Drain legacy/);
  assert.equal(
    (await rows("SELECT to_regclass('public_review_usage_accounts') AS id"))[0]
      .id,
    null,
  );
  await pool.query(
    "UPDATE review_generation_reservations SET status='SUCCEEDED'",
  );
  // Force failure after creating accounts and copying data. The transaction must
  // restore both the schema and all original rows before the operator retries.
  await pool.query("UPDATE business_usage_reservations SET status='INVALID'");
  await assert.rejects(apply(), { code: "23514" });
  assert.equal(
    (await rows("SELECT to_regclass('public_review_usage_accounts') AS id"))[0]
      .id,
    null,
  );
  assert.equal(
    (
      await rows("SELECT status FROM business_usage_reservations WHERE id='u'")
    )[0].status,
    "INVALID",
  );
  await pool.query("UPDATE business_usage_reservations SET status='SUCCEEDED'");
  const before = await snapshot();
  console.log("BEFORE", JSON.stringify(before));
  await apply();
  assert.ok(await isCafeRestaurantSchemaReady());
  assert.ok(await isCafeEngagementSchemaReady());
  assert.deepEqual(await backfillCafeServingFacts(true), {
    migrated: 1,
    stale: 1,
    alreadyPresent: 0,
  });
  assert.deepEqual(await backfillCafeServingFacts(), {
    migrated: 1,
    stale: 1,
    alreadyPresent: 0,
  });
  assert.deepEqual(await backfillCafeServingFacts(), {
    migrated: 0,
    stale: 1,
    alreadyPresent: 1,
  });
  const after = await snapshot();
  console.log("AFTER", JSON.stringify(after));
  for (const [table, data] of Object.entries(before)) {
    const old = data as Record<string, unknown>[];
    const now = after[table] as Record<string, unknown>[];
    assert.equal(now.length, old.length + Number(table === "redirect_links"));
    for (const row of old)
      assert.ok(
        now.some((current) =>
          Object.entries(row).every(
            ([key, val]) =>
              JSON.stringify(current[key]) === JSON.stringify(val),
          ),
        ),
        table,
      );
  }
  assert.deepEqual(
    await rows(
      "SELECT slug,cafe_restaurants_limit FROM organizations ORDER BY slug",
    ),
    [
      { slug: "other", cafe_restaurants_limit: 0 },
      { slug: "test", cafe_restaurants_limit: 1 },
    ],
  );
  assert.equal(
    (
      await rows(
        `SELECT 1 FROM businesses b JOIN cafe_restaurant_profiles p ON p.public_review_usage_account_id=b.public_review_usage_account_id JOIN product_entitlements e ON e.usage_account_id=b.public_review_usage_account_id JOIN public_review_usage_periods u ON u.usage_account_id=e.usage_account_id JOIN public_review_usage_reservations r ON r.usage_account_id=e.usage_account_id WHERE p.address='Test road' AND p.published_google_place_id='Place123456' AND p.google_place_verified_at IS NULL AND u.used=119 AND r.id='u' AND e.order_id='ord'`,
      )
    ).length,
    1,
  );
  const migratedReviewSettings = await getPublicCafeReviewSettings("local");
  assert.equal(migratedReviewSettings.aiDraftingAvailable, true);
  assert.ok(migratedReviewSettings.googleReviewUrl.includes("Place123456"));
  assert.equal(
    (
      await rows(
        "SELECT serves_people_min FROM cafe_restaurant_menu_variants WHERE id='v'",
      )
    )[0].serves_people_min,
    3,
  );
  assert.equal(
    (
      await rows(
        "SELECT serves_people_min FROM cafe_restaurant_menu_variants WHERE id='ov'",
      )
    )[0].serves_people_min,
    null,
  );
  const people = await db.select().from(usersTable);
  assert.equal(
    (
      await getCafeProfileAccess(
        "cafe",
        people.find((x) => x.id === "staff")!,
      )
    ).permission,
    "MANAGE",
  );
  await assert.rejects(
    getCafeProfileAccess(
      "cafe",
      people.find((x) => x.id === "outside")!,
    ),
  );
  assert.equal(
    (await lookupRedirect("abCDE23456")).targetPath,
    "/review/legacy/reviews",
  );
  const code = (
    await rows("SELECT code FROM redirect_links WHERE cafe_profile_id='cafe'")
  )[0].code;
  assert.equal((await lookupRedirect(code)).targetPath, "/cafe/local");
  await assert.rejects(
    pool.query(
      `UPDATE redirect_links SET code='abCDE23456' WHERE cafe_profile_id='cafe'`,
    ),
    { code: "23505" },
  );
  for (const table of ["items", "variants"])
    for (const [min, max] of [
      [null, 2],
      [2, null],
      [0, 1],
      [-1, 3],
      [4, 2],
      [1, 51],
    ]) {
      await assert.rejects(
        pool.query(
          `UPDATE cafe_restaurant_menu_${table} SET serves_people_min=$1,serves_people_max=$2`,
          [min, max],
        ),
        { code: "23514" },
      );
    }
  await apply();
  assert.deepEqual(await snapshot(), after);
  await pool.query(
    "UPDATE organizations SET cafe_restaurants_limit=7 WHERE id='org'; UPDATE public_review_usage_periods SET used=120 WHERE id='p'",
  );
  await apply();
  assert.equal(
    (
      await rows(
        "SELECT cafe_restaurants_limit FROM organizations WHERE id='org'",
      )
    )[0].cafe_restaurants_limit,
    7,
  );
  assert.equal(
    (await rows("SELECT used FROM public_review_usage_periods WHERE id='p'"))[0]
      .used,
    120,
  );
  assert.equal(
    (await rows("SELECT * FROM public_review_usage_accounts")).length,
    2,
  );
  console.log(
    "PASS rollback, repeat, identity, usage, entitlements, permissions, QR, snapshots, valid/stale backfill and 12 invalid ranges",
  );
});
