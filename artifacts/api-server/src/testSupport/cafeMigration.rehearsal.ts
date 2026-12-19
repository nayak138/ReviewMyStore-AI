import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { pool } from "@workspace/db";
import { assertIsolatedTestDatabase } from "./isolatedTestDatabase";
import { itemSourceFingerprint } from "../services/cafeSurpriseMeLogic";
import { backfillCafeServingFacts } from "../services/cafeServingBackfill";
import { lookupRedirect } from "../services/redirectService";
import { hasLifetimeReviewEntitlement } from "../services/productEntitlementService";
import { isCafeRestaurantSchemaReady } from "../services/cafeRestaurantSchemaReadiness";
import { isCafeEngagementSchemaReady } from "../services/cafeRestaurantEngagementSchemaReadiness";
import { getCafeProfileAccess } from "../services/cafeRestaurantService";
import { getPublicCafeReviewSettings } from "../services/cafeRestaurantEngagementService";
import { db, usersTable } from "@workspace/db";

const stage = (name: string) => readFileSync(`migrations/cafe-independence-${name}.sql`, "utf8");
const expand = stage("expand"), backfill = stage("backfill"), contract = stage("contract");
async function rows(query: string) {
  return (await pool.query(query)).rows;
}
async function catalog(label: string) {
  const definitions = (await rows(stage("catalog"))).map(row=>row.definition);
  console.log("CATALOG",label,definitions.length,createHash("sha256").update(JSON.stringify(definitions)).digest("hex"));
  if (process.env.CAFE_CAPTURE_CATALOG) for (const definition of definitions) console.log(label+"|"+definition);
  return definitions;
}
async function apply(sql: string) {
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
    "product_payment_events",
    "product_order_email_events",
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
    const final = await catalog("final");
    await apply(stage("dev-a"));
    await catalog("expand");
    await apply(stage("dev-b"));
    assert.deepEqual(await catalog("restored"),final);
    await assert.rejects(apply(contract), /marker is missing/);
    assert.ok(await isCafeRestaurantSchemaReady());
    assert.ok(await isCafeEngagementSchemaReady());
    console.log("fresh final schema ready; no implicit conversion marker");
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
 ALTER TABLE cafe_restaurant_profiles DROP COLUMN guest_theme;
 ALTER TABLE cafe_restaurant_profiles RENAME CONSTRAINT cafe_restaurant_profiles_business_id_businesses_id_fk TO cafe_restaurant_profiles_business_id_fkey;
 ALTER TABLE product_entitlements RENAME CONSTRAINT product_entitlements_business_id_businesses_id_fk TO product_entitlements_business_id_fkey;
 INSERT INTO organizations(id,name,slug,ai_quota) VALUES ('org','Test','test',37),('other','Other','other',0);
 INSERT INTO users(id,clerk_user_id,organization_id,name,email,role) VALUES ('staff','test','org','Test','staff@example.test','CAFE_TEAM_MEMBER'),('outside','other','other','Other','other@example.test','OWNER');
 INSERT INTO businesses(id,name,slug,category,organization_id,address,google_place_id,google_rating) VALUES ('biz','Legacy','legacy','Cafe','org','Test road','Place123456',4.3),('second','Second','second','Cafe','other',null,null,null);
 INSERT INTO campaigns(id,business_id,name,slug,status) VALUES ('camp','biz','Reviews','reviews','ACTIVE');
 INSERT INTO redirect_links(id,code,source_type,campaign_id) VALUES ('qr','abCDE23456','QR','camp');
 UPDATE businesses SET default_language='hi' WHERE id='biz';
 INSERT INTO cafe_restaurant_profiles(id,organization_id,business_id,slug,display_name,status,published_snapshot,published_at) VALUES ('cafe','org','biz','local','Local','PUBLISHED','{"displayName":"Local","features":{"googleReviews":true},"businessContact":{"address":"Test road"}}',now());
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
 UPDATE product_orders SET mode='LIVE',provisioning_status='READY',fulfilment_status='COMPLETED',payment_id='pay_fixture',razorpay_order_id='order_fixture',email_status='SENT';
 INSERT INTO product_orders(id,request_id,product_id,product_name,amount,shipping_amount,mode,terms_version,payment_status,provisioning_status,fulfilment_status,payment_id,razorpay_order_id,email_status) VALUES
   ('ord_ref','req_ref','QR_PDF','Test',99900,0,'LIVE','test','REFUNDED','READY','CONFIGURATION_PENDING','pay_ref','order_ref','SENT'),
   ('ord_pend_rec','req_pend','QR_PDF','Test',79900,0,'LIVE','test','PENDING','PENDING','CONFIGURATION_PENDING',null,'order_pend_rec','WAITING_FOR_PAYMENT'),
   ('ord_fail_rec','req_fail','QR_PDF','Test',79900,0,'LIVE','test','FAILED','PENDING','CONFIGURATION_PENDING',null,'order_fail_rec','WAITING_FOR_PAYMENT'),
   ('ord_scrub','req_scrub','QR_PDF','Test',79900,0,'LIVE','test','PENDING','PENDING','CONFIGURATION_PENDING',null,'order_scrub','WAITING_FOR_PAYMENT'),
   ('034280c4-caa7-489a-8cef-35aebcaa2eac','req_setup','QR_PDF','Test',79900,0,'LIVE','test','PENDING','PENDING','CONFIGURATION_PENDING',null,null,'WAITING_FOR_PAYMENT');
 UPDATE product_orders SET reconciliation_checked_at=now(), updated_at=now()-interval '5 minutes' WHERE id IN ('ord_pend_rec','ord_fail_rec');
 UPDATE product_orders SET personal_data_scrubbed_at=now()-interval '1 day', updated_at=now()-interval '31 days', created_at=now()-interval '31 days' WHERE id='ord_scrub';
 UPDATE product_orders SET issue='PAYMENT_ORDER_SETUP_PENDING', created_at=now()-interval '28 days', updated_at=now()-interval '28 days' WHERE id='034280c4-caa7-489a-8cef-35aebcaa2eac';
 INSERT INTO product_payment_events(id,body_hash) VALUES ('event','fixturehash');
 INSERT INTO product_order_email_events(provider_event_id,order_id,email_id,event_type) VALUES ('email','ord','fixture','delivered');
 INSERT INTO product_entitlements(business_id,order_id,mode) VALUES ('biz','ord','LIVE');`);
  const old = await import(process.env.CAFE_LEGACY_REDIRECT!);
  const checkOld = async () => assert.equal((await old.lookupRedirect("abCDE23456")).targetPath,"/review/legacy/reviews");
  await checkOld();
  await pool.query("UPDATE review_generation_reservations SET status='SUCCEEDED'");
  const before = await snapshot();
  const baseline = await rows(stage("preflight"));
  assert.ok(Object.entries(baseline[0]).every(([key,n])=> !key.startsWith("stop_") || n==="0"));
  await apply(expand);
  await apply(expand);
  const expanded = await catalog("expand");
  await checkOld();
  console.log("PASS legacy QR service before and after repeated expansion");
  await assert.rejects(apply(contract), /marker is missing/);
  await pool.query("UPDATE review_generation_reservations SET status='PENDING'");
  await assert.rejects(apply(backfill), /Drain all/);
  await pool.query(
    "UPDATE review_generation_reservations SET status='SUCCEEDED'",
  );
  for (const [table, column, value, reset, where, error] of [
    ["business_usage_reservations","status","PENDING","SUCCEEDED","id='u'",/Drain all/],
    ["business_usage_periods","reserved","1","0","id='p'",/Drain all/],
    ["product_orders","payment_status","AUTHORIZED","PAID","id='ord'",/LIVE checkout/],
    ["product_orders","payment_status","REVIEW_REQUIRED","PAID","id='ord'",/LIVE checkout/],
    ["product_orders","provisioning_status","NEEDS_REVIEW","READY","id='ord'",/LIVE checkout/],
  ] as const) {
    await pool.query(`UPDATE ${table} SET ${column}=$1 WHERE ${where}`,[value]);
    await assert.rejects(apply(backfill),error);
    await pool.query(`UPDATE ${table} SET ${column}=$1 WHERE ${where}`,[reset]);
  }
  // Refined order gate negative cases: status, missing payment_id, or age >24h alone NEVER bypasses.
  for (const [label, insertSql, cleanupSql] of [
    [
      "old unreconciled PENDING (>30d, no payment_id)",
      `INSERT INTO product_orders(id,request_id,product_id,product_name,amount,shipping_amount,mode,terms_version,payment_status,provisioning_status,razorpay_order_id,created_at,updated_at)
       VALUES ('ord_bad','req_bad','QR_PDF','Test',79900,0,'LIVE','test','PENDING','PENDING','order_bad',now()-interval '40 days',now()-interval '40 days')`,
      `DELETE FROM product_orders WHERE id='ord_bad'`,
    ],
    [
      "old unreconciled FAILED (>30d, no payment_id)",
      `INSERT INTO product_orders(id,request_id,product_id,product_name,amount,shipping_amount,mode,terms_version,payment_status,provisioning_status,razorpay_order_id,created_at,updated_at)
       VALUES ('ord_bad','req_bad','QR_PDF','Test',79900,0,'LIVE','test','FAILED','PENDING','order_bad',now()-interval '40 days',now()-interval '40 days')`,
      `DELETE FROM product_orders WHERE id='ord_bad'`,
    ],
    [
      "stale reconciliation_checked_at (>6h)",
      `INSERT INTO product_orders(id,request_id,product_id,product_name,amount,shipping_amount,mode,terms_version,payment_status,provisioning_status,razorpay_order_id,reconciliation_checked_at,created_at,updated_at)
       VALUES ('ord_bad','req_bad','QR_PDF','Test',79900,0,'LIVE','test','PENDING','PENDING','order_bad',now()-interval '7 hours',now()-interval '2 days',now()-interval '2 days')`,
      `DELETE FROM product_orders WHERE id='ord_bad'`,
    ],
    [
      "reconciliation_checked_at older than updated_at",
      `INSERT INTO product_orders(id,request_id,product_id,product_name,amount,shipping_amount,mode,terms_version,payment_status,provisioning_status,razorpay_order_id,reconciliation_checked_at,created_at,updated_at)
       VALUES ('ord_bad','req_bad','QR_PDF','Test',79900,0,'LIVE','test','FAILED','PENDING','order_bad',now()-interval '10 minutes',now()-interval '2 days',now()-interval '1 minute')`,
      `DELETE FROM product_orders WHERE id='ord_bad'`,
    ],
    [
      "unverified PAYMENT_ORDER_SETUP_PENDING without razorpay_order_id",
      `INSERT INTO product_orders(id,request_id,product_id,product_name,amount,shipping_amount,mode,terms_version,payment_status,provisioning_status,issue,created_at,updated_at)
       VALUES ('ord_bad','req_bad','QR_PDF','Test',79900,0,'LIVE','test','PENDING','PENDING','PAYMENT_ORDER_SETUP_PENDING',now()-interval '30 days',now()-interval '30 days')`,
      `DELETE FROM product_orders WHERE id='ord_bad'`,
    ],
    [
      "active lease_until on reconciled PENDING order",
      `INSERT INTO product_orders(id,request_id,product_id,product_name,amount,shipping_amount,mode,terms_version,payment_status,provisioning_status,razorpay_order_id,reconciliation_checked_at,lease_until,updated_at)
       VALUES ('ord_bad','req_bad','QR_PDF','Test',79900,0,'LIVE','test','PENDING','PENDING','order_bad',now(),now()+interval '5 minutes',now()-interval '1 minute')`,
      `DELETE FROM product_orders WHERE id='ord_bad'`,
    ],
    [
      "AUTHORIZED even with fresh reconciliation_checked_at",
      `INSERT INTO product_orders(id,request_id,product_id,product_name,amount,shipping_amount,mode,terms_version,payment_status,provisioning_status,razorpay_order_id,reconciliation_checked_at,updated_at)
       VALUES ('ord_bad','req_bad','QR_PDF','Test',79900,0,'LIVE','test','AUTHORIZED','PENDING','order_bad',now(),now()-interval '1 minute')`,
      `DELETE FROM product_orders WHERE id='ord_bad'`,
    ],
  ] as const) {
    await pool.query(insertSql);
    await assert.rejects(pool.query(backfill), /LIVE checkout/, `expected gate block for: ${label}`);
    await pool.query(cleanupSql);
  }
  console.log("PASS missing marker, pending generation/usage/reserved, and all refined LIVE order gate stops");
  await pool.query("UPDATE organizations SET cafe_restaurants_limit=5 WHERE id='other'");
  await pool.query("UPDATE business_usage_reservations SET status='INVALID'");
  // Standalone autocommit DO execution (no outer BEGIN/COMMIT) must roll back atomically on error.
  await assert.rejects(pool.query(backfill), { code: "23514" });
  assert.deepEqual(await rows("SELECT * FROM public_review_usage_accounts"),[]);
  assert.deepEqual(await rows("SELECT * FROM cafe_independence_migration_state"),[]);
  assert.equal((await rows("SELECT cafe_restaurants_limit FROM organizations WHERE id='org'"))[0].cafe_restaurants_limit,0);
  assert.equal(
    (
      await rows("SELECT status FROM business_usage_reservations WHERE id='u'")
    )[0].status,
    "INVALID",
  );
  await pool.query("UPDATE business_usage_reservations SET status='SUCCEEDED'");
  // Verify SHARE ROW EXCLUSIVE lock enforcement and 5s lock_timeout rollback under concurrent writer contention.
  const blocker = await pool.connect();
  try {
    await blocker.query("BEGIN");
    await blocker.query("LOCK TABLE product_orders IN ROW EXCLUSIVE MODE");
    await assert.rejects(pool.query(backfill), { code: "55P03" });
    assert.deepEqual(await rows("SELECT * FROM public_review_usage_accounts"), []);
    assert.deepEqual(await rows("SELECT * FROM cafe_independence_migration_state"), []);
  } finally {
    await blocker.query("ROLLBACK");
    blocker.release();
  }
  console.log("PASS standalone autocommit DO rollback and 5s lock_timeout contention abort (55P03)");
  const interrupted = await pool.connect();
  try {
    await interrupted.query("BEGIN");
    await interrupted.query(backfill);
    assert.equal((await interrupted.query("SELECT * FROM cafe_independence_migration_state")).rowCount,1);
  } finally {
    interrupted.release(true); // close before COMMIT, as on operator disconnect
  }
  assert.deepEqual(await rows("SELECT * FROM cafe_independence_migration_state"),[]);
  // Execute final conversion as a standalone autocommit DO statement (matching SQL console semantics).
  await pool.query(backfill);
  const verify = async () => {
    assert.deepEqual(await rows(stage("preflight")),baseline);
    const checks = (await rows(stage("verify")))[0];
    console.log("Conversion assertions",checks);
    assert.ok(Object.values(checks).every(value=>value==="0"));
  };
  await verify();
  const converted = await snapshot();
  await apply(backfill);
  assert.deepEqual(await snapshot(),converted);
  await checkOld();
  assert.equal((await rows("SELECT default_language FROM cafe_restaurant_profiles"))[0].default_language,"hi");
  await apply(contract);
  await apply(contract);
  await verify();
  assert.equal(await hasLifetimeReviewEntitlement("biz"),true);
  assert.equal(await hasLifetimeReviewEntitlement("second"),false);
  console.log("PASS disconnect before commit, recovery, lifetime eligibility, no extra grants");
  const final = await catalog("final");
  // Populate the conflicting Development shape, including legacy CASCADE and RESTRICT.
  await pool.query(`ALTER TABLE cafe_restaurant_profiles RENAME CONSTRAINT cafe_restaurant_profiles_business_id_fkey TO cafe_restaurant_profiles_business_id_businesses_id_fk;
    ALTER TABLE product_entitlements RENAME CONSTRAINT product_entitlements_business_id_fkey TO product_entitlements_business_id_businesses_id_fk;
    ALTER TABLE cafe_restaurant_profiles ADD CONSTRAINT cafe_restaurant_profiles_business_id_fkey FOREIGN KEY(business_id) REFERENCES businesses(id) ON DELETE CASCADE;
    ALTER TABLE product_entitlements ADD CONSTRAINT product_entitlements_business_id_fkey FOREIGN KEY(business_id) REFERENCES businesses(id) ON DELETE RESTRICT;`);
  await apply(stage("dev-a"));
  await apply(stage("dev-a"));
  assert.deepEqual(await catalog("devA"), expanded);
  await apply(stage("dev-b"));
  await apply(stage("dev-b"));
  assert.deepEqual(await catalog("devB"), final);
  assert.deepEqual(await snapshot(),converted);
  console.log("PASS populated conflicting Development simulation; A/B staging matches both catalogs and preserves rows");
  assert.deepEqual(await rows(`SELECT conrelid::regclass::text AS relation,confdeltype FROM pg_constraint
    WHERE confrelid='businesses'::regclass AND conrelid IN ('cafe_restaurant_profiles'::regclass,'product_entitlements'::regclass) ORDER BY 1`),
    [{relation:"cafe_restaurant_profiles",confdeltype:"n"},{relation:"product_entitlements",confdeltype:"n"}]);
  console.log("PASS atomic rollback, recovery, repeated conversion and contract, one SET NULL per Business FK");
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
  console.log("Preservation comparison: original column values by table",Object.fromEntries(Object.entries(before).map(([k,v])=>[k,(v as unknown[]).length])));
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
      { slug: "other", cafe_restaurants_limit: 5 },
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
  await apply(backfill);
  assert.deepEqual(await snapshot(), after);
  await pool.query(
    "UPDATE organizations SET cafe_restaurants_limit=7 WHERE id='org'; UPDATE public_review_usage_periods SET used=120 WHERE id='p'",
  );
  await apply(backfill);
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
