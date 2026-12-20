import type { CafeMenuItem, CafeMenuDraft } from "@workspace/api-zod";
import { assertIsolatedTestDatabase } from "../testSupport/isolatedTestDatabase.js";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import type { Server } from "node:http";
import path from "node:path";
import { after, before, test } from "node:test";
import express from "express";
import { eq } from "drizzle-orm";
import {
  businessesTable,
  cafeRestaurantMembershipsTable,
  db,
  organizationsTable,
  pool,
  usersTable,
} from "@workspace/db";
import { setCafeMenuSchemaReadinessProbeForTests } from "../services/cafeMenuSchemaReadiness";
import { setCafeRestaurantSchemaReadinessProbeForTests } from "../services/cafeRestaurantSchemaReadiness";
import cafeRestaurantRouter from "./cafeRestaurant";
import cafeRestaurantMenuRouter from "./cafeRestaurantMenu";
import cafeRestaurantMenuSpreadsheetImportRouter from "./cafeRestaurantMenuSpreadsheetImport";

const runId = randomUUID().replaceAll("-", "").slice(0, 12);
const ownerClerkId = `cafe-sheet-owner-${runId}`;
const managerClerkId = `cafe-sheet-manager-${runId}`;
const viewerClerkId = `cafe-sheet-viewer-${runId}`;
const otherOwnerClerkId = `cafe-sheet-other-${runId}`;

let organizationId = "";
let otherOrganizationId = "";
let profileId = "";
let profileSlug = "";
let server: Server;
let base = "";

let verifiedTarget = false;
before(async () => {
  await assertIsolatedTestDatabase(pool);
  verifiedTarget = true;

  const [org] = await db.insert(organizationsTable).values({
    name: `Cafe Sheet Test ${runId}`,
    slug: `cafe-sheet-test-${runId}`,
    status: "ACTIVE",
    cafeRestaurantsLimit: 10,
  }).returning();
  organizationId = org.id;

  const [otherOrg] = await db.insert(organizationsTable).values({
    name: `Cafe Sheet Other ${runId}`,
    slug: `cafe-sheet-other-${runId}`,
    status: "ACTIVE",
    cafeRestaurantsLimit: 10,
  }).returning();
  otherOrganizationId = otherOrg.id;

  await db.insert(usersTable).values([
    {
      organizationId,
      clerkUserId: ownerClerkId,
      name: "Sheet Owner",
      email: `sheet-owner-${runId}@example.com`,
      role: "OWNER",
      status: "ACTIVE",
    },
    {
      organizationId: otherOrganizationId,
      clerkUserId: otherOwnerClerkId,
      name: "Sheet Other Owner",
      email: `sheet-other-${runId}@example.com`,
      role: "OWNER",
      status: "ACTIVE",
    },
  ]);

  const [manager] = await db.insert(usersTable).values({
    organizationId,
    clerkUserId: managerClerkId,
    name: "Sheet Manager",
    email: `sheet-manager-${runId}@example.com`,
    role: "CAFE_TEAM_MEMBER",
    status: "ACTIVE",
  }).returning();

  const [viewer] = await db.insert(usersTable).values({
    organizationId,
    clerkUserId: viewerClerkId,
    name: "Sheet Viewer",
    email: `sheet-viewer-${runId}@example.com`,
    role: "CAFE_TEAM_MEMBER",
    status: "ACTIVE",
  }).returning();

  const [business] = await db.insert(businessesTable).values({
    organizationId,
    name: `Sheet Brew House ${runId}`,
    category: "Cafe",
    slug: `sheet-brew-${runId}`,
  }).returning();

  setCafeRestaurantSchemaReadinessProbeForTests(async () => true);
  setCafeMenuSchemaReadinessProbeForTests(async () => true);

  const app = express();
  app.use((req, _res, next) => {
    (req as unknown as Record<string, unknown>).log = { error: () => {}, warn: () => {}, info: () => {} };
    const clerkId = req.header("x-test-clerk-id") ?? null;
    const authFn = () => ({ userId: clerkId, tokenType: "session_token" });
    Object.assign(authFn, {
      [Symbol.for("@clerk/express.auth")]: true,
    });
    (req as unknown as Record<string, unknown>).auth = authFn;
    next();
  });
  app.use("/api/v1", express.json({ limit: "2mb" }));
  app.use("/api/v1", cafeRestaurantRouter);
  app.use("/api/v1", cafeRestaurantMenuRouter);
  app.use("/api/v1", cafeRestaurantMenuSpreadsheetImportRouter);

  server = app.listen(0, "127.0.0.1");
  await new Promise<void>((resolve) => server.once("listening", resolve));
  const address = server.address();
  if (!address || typeof address === "string") throw new Error("Could not bind test server");
  base = `http://127.0.0.1:${address.port}/api/v1`;

  const createProfileRes = await fetch(`${base}/cafe-restaurant/profiles`, {
    method: "POST",
    headers: { "content-type": "application/json", "x-test-clerk-id": ownerClerkId },
    body: JSON.stringify({ businessId: business.id }),
  });
  assert.equal(createProfileRes.status, 201);
  const createdProfile = (await createProfileRes.json()) as { id: string; slug: string };
  profileId = createdProfile.id;
  profileSlug = createdProfile.slug;

  await db.insert(cafeRestaurantMembershipsTable).values([
    { organizationId, profileId, userId: manager.id, permission: "MANAGE" },
    { organizationId, profileId, userId: viewer.id, permission: "VIEW" },
  ]);
});

after(async () => {
  if (!verifiedTarget) return;
  setCafeRestaurantSchemaReadinessProbeForTests(undefined);
  setCafeMenuSchemaReadinessProbeForTests(undefined);
  if (server) {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
  if (organizationId) {
    await pool.query(
      "UPDATE redirect_links SET active = false, cafe_profile_id = NULL, campaign_id = NULL, retired_at = NOW() WHERE cafe_profile_id IN (SELECT id FROM cafe_restaurant_profiles WHERE organization_id = $1)",
      [organizationId],
    );
    await db.delete(organizationsTable).where(eq(organizationsTable.id, organizationId));
  }
  if (otherOrganizationId) {
    await pool.query(
      "UPDATE redirect_links SET active = false, cafe_profile_id = NULL, campaign_id = NULL, retired_at = NOW() WHERE cafe_profile_id IN (SELECT id FROM cafe_restaurant_profiles WHERE organization_id = $1)",
      [otherOrganizationId],
    );
    await db.delete(organizationsTable).where(eq(organizationsTable.id, otherOrganizationId));
  }
});

test("spreadsheet routes enforce Owner/MANAGE/VIEW/cross-tenant RBAC, preserve dish IDs/images/Chef Specials, and keep published menu untouched", async () => {
  const sheetBase = `${base}/cafe-restaurant/profiles/${profileId}/menu/spreadsheet`;
  const menuBase = `${base}/cafe-restaurant/profiles/${profileId}/menu`;

  // 1. Seed an initial draft category, dish with image_object_path + Chef's Special, and publish revision 1
  const catRes = await fetch(`${menuBase}/categories`, {
    method: "POST",
    headers: { "content-type": "application/json", "x-test-clerk-id": ownerClerkId },
    body: JSON.stringify({ name: "Beverages" }),
  });
  assert.equal(catRes.status, 201);
  const cat = (await catRes.json()) as { id: string };

  const itemRes = await fetch(`${menuBase}/items`, {
    method: "POST",
    headers: { "content-type": "application/json", "x-test-clerk-id": ownerClerkId },
    body: JSON.stringify({
      categoryId: cat.id,
      name: "Masala Chai",
      description: "Original chai",
      diet: "VEG",
      allergens: [],
      portionLabel: null,
      badge: null,
      available: true,
      variants: [{ label: "Cup", pricePaise: 4000 }],
    }),
  });
  assert.equal(itemRes.status, 201, await itemRes.clone().text());
  const originalItem = (await itemRes.json()) as { id: string };

  await pool.query(
    `UPDATE cafe_restaurant_menu_items SET image_object_path = $2, available = false WHERE id = $1 AND profile_id = $3`,
    [originalItem.id, "/objects/uploads/private/chai-6e.webp", profileId],
  );

  const now = new Date();
  const specialRes = await fetch(`${menuBase}/chef-specials`, {
    method: "POST",
    headers: { "content-type": "application/json", "x-test-clerk-id": ownerClerkId },
    body: JSON.stringify({
      description: "Morning Special",
      startsAt: new Date(now.getTime() - 3600_000).toISOString(),
      endsAt: new Date(now.getTime() + 86_400_000).toISOString(),
      enabled: true,
      items: [{ itemId: originalItem.id, specialPricePaise: 3500 }],
    }),
  });
  assert.equal(specialRes.status, 201);

  const publishProfileRes = await fetch(`${base}/cafe-restaurant/profiles/${profileId}/publish`, {
    method: "POST",
    headers: { "x-test-clerk-id": ownerClerkId },
  });
  assert.equal(publishProfileRes.status, 200);

  const publishMenuRes = await fetch(`${menuBase}/publish`, {
    method: "POST",
    headers: { "x-test-clerk-id": ownerClerkId },
  });
  assert.equal(publishMenuRes.status, 200);
  const publicBefore = (await (await fetch(`${base}/public/cafes/${profileSlug}/menu`)).json()) as {
    publication: { revision: number };
    categories: Array<{ items: Array<{ id: string; name: string; variants: Array<{ pricePaise: number }> }> }>;
  };
  assert.equal(publicBefore.categories[0].items[0].variants[0].pricePaise, 4000);

  // 2. RBAC checks: unauthenticated -> 401, VIEW -> 403, unrelated tenant -> 404
  const unauthRes = await fetch(`${sheetBase}/file/csv`, {
    method: "POST",
    headers: { "content-type": "text/csv" },
    body: "Category,Dish Name,Price\nBeverages,Masala Chai,55",
  });
  assert.equal(unauthRes.status, 401);

  const viewRes = await fetch(`${sheetBase}/file/csv`, {
    method: "POST",
    headers: { "content-type": "text/csv", "x-test-clerk-id": viewerClerkId },
    body: "Category,Dish Name,Price\nBeverages,Masala Chai,55",
  });
  assert.equal(viewRes.status, 403);

  const otherRes = await fetch(`${sheetBase}/file/csv`, {
    method: "POST",
    headers: { "content-type": "text/csv", "x-test-clerk-id": otherOwnerClerkId },
    body: "Category,Dish Name,Price\nBeverages,Masala Chai,55",
  });
  assert.equal(otherRes.status, 404);

  // 3. MANAGE teammate parses real Excel template, previews, and MERGEs into draft
  const templatePath = path.resolve(
    import.meta.dirname,
    "../../../../artifacts/reviewmystore/public/downloads/5-STAR-AI-Menu-Template.xlsx",
  );
  const templateBytes = await readFile(templatePath);
  const parseXlsxRes = await fetch(`${sheetBase}/file/xlsx`, {
    method: "POST",
    headers: {
      "content-type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      "x-test-clerk-id": managerClerkId,
    },
    body: templateBytes,
  });
  assert.equal(parseXlsxRes.status, 200);
  const parsedTemplate = (await parseXlsxRes.json()) as { dishes: unknown[]; issues: unknown[] };
  assert.equal(parsedTemplate.issues.length, 0);
  assert.equal(parsedTemplate.dishes.length, 3);

  // Parse CSV that updates Masala Chai price to Rs 55 and adds Filter Coffee
  const parseCsvRes = await fetch(`${sheetBase}/file/csv`, {
    method: "POST",
    headers: { "content-type": "text/csv", "x-test-clerk-id": managerClerkId },
    body: "Category,Dish Name,Price,Variant,Diet,Description\nBeverages,Masala Chai,55,Cup,Veg,Imported shared description\nBeverages,Filter Coffee,70,Cup,Veg,",
  });
  assert.equal(parseCsvRes.status, 200);
  const parsedCsv = (await parseCsvRes.json()) as { dishes: unknown[]; issues: unknown[] };
  assert.equal(parsedCsv.issues.length, 0);

  const previewRes = await fetch(`${sheetBase}/preview`, {
    method: "POST",
    headers: { "content-type": "application/json", "x-test-clerk-id": managerClerkId },
    body: JSON.stringify({ mode: "MERGE", dishes: parsedCsv.dishes }),
  });
  assert.equal(previewRes.status, 200);
  const preview = (await previewRes.json()) as { fingerprint: string; counts: { added: number; matchedUpdated: number } };
  assert.equal(preview.counts.added, 1);
  assert.equal(preview.counts.matchedUpdated, 1);

  const applyRes = await fetch(`${sheetBase}/import`, {
    method: "POST",
    headers: { "content-type": "application/json", "x-test-clerk-id": managerClerkId },
    body: JSON.stringify({
      mode: "MERGE",
      dishes: parsedCsv.dishes,
      fingerprint: preview.fingerprint,
      confirmImport: true,
      confirmReplace: false,
    }),
  });
  assert.equal(applyRes.status, 200);

  // 4. Verify dish ID, image_object_path, available=false, and Chef's Special link survived MERGE
  const itemRow = (await pool.query<{ id: string; image_object_path: string | null; available: boolean; description: string | null }>(
    `SELECT id, image_object_path, available, description FROM cafe_restaurant_menu_items WHERE id = $1`,
    [originalItem.id],
  )).rows[0];
  assert.equal(itemRow?.id, originalItem.id);
  assert.equal(itemRow?.image_object_path, "/objects/uploads/private/chai-6e.webp");
  assert.equal(itemRow?.available, false);
  assert.equal(itemRow?.description, "Imported shared description");

  const specialLinks = (await pool.query<{ item_id: string }>(
    `SELECT item_id FROM cafe_restaurant_chef_special_items WHERE profile_id = $1 AND item_id = $2`,
    [profileId, originalItem.id],
  )).rows;
  assert.equal(specialLinks.length, 1);

  // 5. Verify published menu is STILL untouched (revision unchanged, price still 4000 paise)
  const publicAfter = (await (await fetch(`${base}/public/cafes/${profileSlug}/menu`)).json()) as {
    publication: { revision: number };
    categories: Array<{ items: Array<{ id: string; name: string; variants: Array<{ pricePaise: number }> }> }>;
  };
  assert.equal(publicAfter.publication.revision, publicBefore.publication.revision);
  assert.equal(publicAfter.categories[0].items.length, 1);
  assert.equal(publicAfter.categories[0].items[0].variants[0].pricePaise, 4000);
});

test("legacy 20-column import treats explicit manager values as facts, ignores deprecated flags, preserves 6-column MERGE, and publishes", async () => {
  const sheetBase = `${base}/cafe-restaurant/profiles/${profileId}/menu/spreadsheet`;
  const menuBase = `${base}/cafe-restaurant/profiles/${profileId}/menu`;

  const csv20 = [
    "Category,Dish Name,Price,Variant,Diet,Description,Course Role,Allergens,Badge,Custom Badge,Minimum People,Maximum People,Serving Note,Diet Confirmed,Serving Confirmed,Available,Variant Minimum People,Variant Maximum People,Variant Serving Note,Variant Serving Confirmed",
    'Starters,Smoked Paneer,280,Regular,Veg,Charred cottage cheese.,STARTER,"Milk, Wheat",Bestseller,Chef Pick,2,4,Six pieces,No,No,Yes,2,3,Regular plate,No',
    'Starters,Smoked Paneer,420,Sharing,Veg,Charred cottage cheese.,STARTER,"Milk, Wheat",Bestseller,Chef Pick,2,4,Six pieces,No,No,Yes,3,5,Sharing platter,No',
  ].join("\n");

  const parseRes = await fetch(`${sheetBase}/file/csv`, {
    method: "POST",
    headers: { "content-type": "text/csv", "x-test-clerk-id": managerClerkId },
    body: csv20,
  });
  assert.equal(parseRes.status, 200);
  const parsed = (await parseRes.json()) as { dishes: unknown[]; issues: unknown[] };
  assert.equal(parsed.issues.length, 0);

  const previewRes = await fetch(`${sheetBase}/preview`, {
    method: "POST",
    headers: { "content-type": "application/json", "x-test-clerk-id": managerClerkId },
    body: JSON.stringify({ mode: "MERGE", dishes: parsed.dishes }),
  });
  assert.equal(previewRes.status, 200);
  const preview = (await previewRes.json()) as { fingerprint: string };

  const applyRes = await fetch(`${sheetBase}/import`, {
    method: "POST",
    headers: { "content-type": "application/json", "x-test-clerk-id": managerClerkId },
    body: JSON.stringify({
      mode: "MERGE",
      dishes: parsed.dishes,
      fingerprint: preview.fingerprint,
      confirmImport: true,
      confirmReplace: false,
    }),
  });
  assert.equal(applyRes.status, 200);

  // The deprecated confirmation columns say No, but explicit manager-supplied values are accepted.
  const dbRow = (await pool.query<{
    id: string;
    category_id: string;
    course_role: string | null;
    allergens: string[];
    badge: string | null;
    custom_badge: string | null;
    serves_people_min: number | null;
    serves_people_max: number | null;
    serving_note: string | null;
    diet_verified_at: string | null;
    serving_verified_at: string | null;
  }>(
    `SELECT id, category_id, course_role::text, allergens, badge, custom_badge,
            serves_people_min, serves_people_max, serving_note, diet_verified_at, serving_verified_at
       FROM cafe_restaurant_menu_items
      WHERE profile_id = $1 AND name = 'Smoked Paneer'`,
    [profileId],
  )).rows[0];
  assert.ok(dbRow);
  assert.equal(dbRow.course_role, "STARTER");
  assert.deepEqual(dbRow.allergens, ["Milk", "Wheat"]);
  assert.equal(dbRow.badge, "Bestseller");
  assert.equal(dbRow.custom_badge, "Chef Pick");
  assert.equal(dbRow.serves_people_min, 2);
  assert.equal(dbRow.serves_people_max, 4);
  assert.equal(dbRow.serving_note, "Six pieces");
  assert.ok(dbRow.diet_verified_at);
  assert.ok(dbRow.serving_verified_at);

  const readDish = async (user: string) => {
    const response = await fetch(menuBase, { headers: { "x-test-clerk-id": user } });
    assert.equal(response.status, 200);
    const draft = await response.json() as CafeMenuDraft;
    return draft.categories.flatMap(c => c.items).find(i => i.id === dbRow.id)!;
  };
  const save = async (dish: CafeMenuItem) => {
    const response = await fetch(`${menuBase}/items/${dbRow.id}`, {
      method: "PATCH",
      headers: { "content-type": "application/json", "x-test-clerk-id": managerClerkId },
      body: JSON.stringify(dish),
    });
    assert.equal(response.status, 200);
    return readDish(managerClerkId);
  };
  const imported = await readDish(managerClerkId);
  const saved = await save({ ...imported, available: false });
  for (const dish of [imported, saved]) {
    assert.deepEqual([dish.courseRole, dish.courseRoleConfirmed, dish.diet, dish.dietConfirmed], ["STARTER", true, "VEG", true]);
    assert.deepEqual([dish, ...dish.variants].map(v => [v.servesPeopleMin, v.servesPeopleMax, v.servingNote, v.servingConfirmed]), [
      [2, 4, "Six pieces", true], [2, 3, "Regular plate", true], [3, 5, "Sharing platter", true],
    ]);
  }
  assert.equal((await readDish(viewerClerkId)).servingNote, "Six pieces");
  await save({ ...saved, available: true });

  // Seed legacy portion_label to verify 6-column MERGE preserves all existing metadata + portion_label
  await pool.query(
    `UPDATE cafe_restaurant_menu_items SET portion_label = 'Legacy 250g' WHERE id = $1`,
    [dbRow.id],
  );
  const parse6Res = await fetch(`${sheetBase}/file/csv`, {
    method: "POST",
    headers: { "content-type": "text/csv", "x-test-clerk-id": managerClerkId },
    body: "Category,Dish Name,Price,Variant,Diet,Description\nStarters,Smoked Paneer,295,Regular,Veg,",
  });
  const parsed6 = (await parse6Res.json()) as { dishes: unknown[] };
  const preview6 = (await (await fetch(`${sheetBase}/preview`, {
    method: "POST",
    headers: { "content-type": "application/json", "x-test-clerk-id": managerClerkId },
    body: JSON.stringify({ mode: "MERGE", dishes: parsed6.dishes }),
  })).json()) as { fingerprint: string };
  const apply6Res = await fetch(`${sheetBase}/import`, {
    method: "POST",
    headers: { "content-type": "application/json", "x-test-clerk-id": managerClerkId },
    body: JSON.stringify({
      mode: "MERGE",
      dishes: parsed6.dishes,
      fingerprint: preview6.fingerprint,
      confirmImport: true,
      confirmReplace: false,
    }),
  });
  assert.equal(apply6Res.status, 200);

  const afterMerge = (await pool.query<{
    badge: string | null;
    custom_badge: string | null;
    portion_label: string | null;
    allergens: string[];
    course_role: string | null;
  }>(
    `SELECT badge, custom_badge, portion_label, allergens, course_role::text
       FROM cafe_restaurant_menu_items WHERE id = $1`,
    [dbRow.id],
  )).rows[0];
  assert.equal(afterMerge.badge, "Bestseller");
  assert.equal(afterMerge.custom_badge, "Chef Pick");
  assert.equal(afterMerge.portion_label, "Legacy 250g");
  assert.deepEqual(afterMerge.allergens, ["Milk", "Wheat"]);
  assert.equal(afterMerge.course_role, "STARTER");

  // Publish and verify customBadge + portionLabel travel to public menu
  const pubRes = await fetch(`${menuBase}/publish`, {
    method: "POST",
    headers: { "x-test-clerk-id": ownerClerkId },
  });
  assert.equal(pubRes.status, 200);
  const publicMenu = (await (await fetch(`${base}/public/cafes/${profileSlug}/menu`)).json()) as {
    categories: Array<{ items: Array<{ id: string; name: string; customBadge?: string | null; portionLabel?: string | null; diet?: string | null; dietConfirmed: boolean; courseRole?: string | null; servesPeopleMin?: number | null; servesPeopleMax?: number | null; servingNote?: string | null; variants: Array<{servesPeopleMin?: number | null; servesPeopleMax?: number | null; servingNote?: string | null}> }> }>;
  };
  const publishedPaneer = publicMenu.categories.flatMap((c) => c.items).find((i) => i.name === "Smoked Paneer");
  assert.ok(publishedPaneer);
  assert.equal(publishedPaneer.customBadge, "Chef Pick");
  assert.equal(publishedPaneer.portionLabel, "Legacy 250g");
  assert.equal(publishedPaneer.diet, "VEG");
  assert.equal(publishedPaneer.dietConfirmed, true);
  assert.equal(publishedPaneer.courseRole, "STARTER");
  assert.deepEqual(
    [publishedPaneer.servesPeopleMin, publishedPaneer.servesPeopleMax, publishedPaneer.servingNote],
    [2, 4, "Six pieces"],
  );
  assert.deepEqual(
    publishedPaneer.variants.map((variant) => [variant.servesPeopleMin, variant.servesPeopleMax, variant.servingNote]),
    [[2, 3, "Regular plate"], [3, 5, "Sharing platter"]],
  );

  const latestSnapshot = async () => (await pool.query(
    `SELECT snapshot FROM cafe_restaurant_menu_revisions WHERE profile_id=$1 ORDER BY revision DESC LIMIT 1`, [profileId],
  )).rows[0].snapshot as CafeMenuDraft;
  for (const menu of [await latestSnapshot(), publicMenu as unknown as CafeMenuDraft]) {
    const row = menu.categories.flatMap(c => c.items).find(i => i.id === dbRow.id)!;
    assert.equal(row.courseRole, "STARTER");
    assert.equal(row.diet, "VEG");
    assert.deepEqual([row.servesPeopleMin, row.servesPeopleMax, row.servingNote], [2, 4, "Six pieces"]);
    assert.deepEqual(row.variants.map((v) => [v.servesPeopleMin, v.servesPeopleMax, v.servingNote]), [
      [2, 3, "Regular plate"], [3, 5, "Sharing platter"],
    ]);
  }
  const merged = await readDish(managerClerkId);
  const verified = await save({ ...merged, servingConfirmed: true, courseRoleConfirmed: true,
    variants: merged.variants.map((v, i) => ({ ...v, servingConfirmed: i === 0 })) });
  assert.equal(verified.servingConfirmed, true);
  assert.equal(verified.courseRoleConfirmed, true);
  assert.equal(verified.variants[0].servingConfirmed, true);
  assert.equal(verified.dietConfirmed, true);
  const resaved = await save({ ...verified, servingConfirmed: false, courseRoleConfirmed: false,
    variants: verified.variants.map(v => ({ ...v, servingConfirmed: false })) });
  assert.equal(resaved.servingNote, "Six pieces");
  assert.equal(resaved.variants[0].servingNote, "Regular plate");
  assert.equal(resaved.servingConfirmed, true);
  assert.equal(resaved.variants[0].servingConfirmed, true);
  assert.equal(resaved.courseRoleConfirmed, true);

  // Clear customBadge via PATCH /menu/items/:id while preserving portionLabel
  const patchRes = await fetch(`${menuBase}/items/${dbRow.id}`, {
    method: "PATCH",
    headers: { "content-type": "application/json", "x-test-clerk-id": ownerClerkId },
    body: JSON.stringify({
      categoryId: dbRow.category_id,
      name: "Smoked Paneer",
      description: "Charred cottage cheese.",
      diet: "VEG",
      dietConfirmed: true,
      allergens: ["Milk", "Wheat"],
      portionLabel: "Legacy 250g",
      badge: "Bestseller",
      customBadge: null,
      available: true,
      variants: [{ label: "Regular", pricePaise: 29500 }],
    }),
  });
  assert.equal(patchRes.status, 200);
  const patched = (await patchRes.json()) as { customBadge?: string | null; portionLabel?: string | null };
  assert.equal(patched.customBadge, null);
  assert.equal(patched.portionLabel, "Legacy 250g");
  const retained = await readDish(managerClerkId);
  assert.equal(retained.servingNote, "Six pieces");
  assert.equal(retained.variants[0].servingNote, "Regular plate");
  assert.equal(retained.courseRole, "STARTER");
  const blank = { servesPeopleMin: null, servesPeopleMax: null, servingNote: null };
  const cleared = await save({ ...retained, ...blank, courseRole: null, variants: retained.variants.map(v => ({ ...v, ...blank })) });
  assert.equal(cleared.courseRole, null);
  for (const v of [cleared, ...cleared.variants]) {
    assert.deepEqual([v.servesPeopleMin, v.servesPeopleMax, v.servingNote, v.servingConfirmed], [null, null, null, false]);
  }
});
