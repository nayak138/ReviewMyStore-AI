import assert from "node:assert/strict";
import test from "node:test";
import {
  applySpreadsheetImport,
  canManageSpreadsheetMenuImport,
  previewSpreadsheetImport,
  type SpreadsheetDish,
} from "./spreadsheetMenuImport";

function fakeDatabase() {
  const calls: Array<{ sql: string; values: unknown[] }> = [];
  let committed = false;
  let released = false;
  const query = async <R extends Record<string, unknown> = Record<string, unknown>>(
    sql: string,
    values: unknown[] = [],
  ) => {
    calls.push({ sql, values });
    let rows: Array<Record<string, unknown>> = [];
    if (/SELECT COALESCE\(max\(sort_order\) \+ 1, 0\) AS n\s+FROM cafe_restaurant_menu_categories/i.test(sql)) {
      rows = [{ n: 0 }];
    } else if (/SELECT COALESCE\(max\(sort_order\) \+ 1, 0\) AS n\s+FROM cafe_restaurant_menu_items/i.test(sql)) {
      rows = [{ n: 0 }];
    } else if (/INSERT INTO cafe_restaurant_menu_categories/i.test(sql)) {
      rows = [{ id: "category-created" }];
    } else if (/INSERT INTO cafe_restaurant_menu_items/i.test(sql)) {
      rows = [{ id: "dish-created" }];
    } else if (sql === "COMMIT") {
      committed = true;
    }
    return { rows: rows as R[], rowCount: rows.length };
  };
  const client = { query, release: () => { released = true; } };
  const database = { query, connect: async () => client };
  return {
    database,
    calls,
    wasCommitted: () => committed,
    wasReleased: () => released,
  };
}

const dishes: SpreadsheetDish[] = [{
  category: "Beverages",
  name: "Masala Chai",
  description: "Tea with spices.",
  diet: "VEG",
  variants: [{ label: "Cup", pricePaise: 4500 }],
}];

test("spreadsheet access allows owners and MANAGE teammates but rejects VIEW teammates", () => {
  assert.equal(canManageSpreadsheetMenuImport({ isOwner: true, permission: null }), true);
  assert.equal(canManageSpreadsheetMenuImport({ isOwner: false, permission: "MANAGE" }), true);
  assert.equal(canManageSpreadsheetMenuImport({ isOwner: false, permission: "VIEW" }), false);
  assert.equal(canManageSpreadsheetMenuImport({ isOwner: false, permission: null }), false);
});

test("preview and apply are profile-scoped and mutate only the private draft tables", async () => {
  const fake = fakeDatabase();
  const profileId = "profile-development-1";
  const preview = await previewSpreadsheetImport(profileId, dishes, "MERGE", fake.database);
  assert.equal(preview.canImport, true);
  assert.equal(preview.counts.added, 1);
  assert.equal(preview.counts.categoriesAdded, 1);

  const summary = await applySpreadsheetImport(
    profileId,
    dishes,
    "MERGE",
    preview.fingerprint,
    true,
    false,
    fake.database,
  );
  assert.equal(summary.added, 1);
  assert.equal(fake.wasCommitted(), true);
  assert.equal(fake.wasReleased(), true);
  const dataQueries = fake.calls.filter(({ sql }) =>
    /FROM cafe_restaurant_|INTO cafe_restaurant_|UPDATE cafe_restaurant_|DELETE FROM cafe_restaurant_/.test(sql),
  );
  assert.ok(dataQueries.length > 0);
  for (const { sql, values } of dataQueries) {
    assert.doesNotMatch(sql, /menu_revisions|menu_revision_assets|published_revision/i);
    if (/WHERE profile_id = \$1/i.test(sql)) {
      assert.equal(values[0], profileId, `profile scope missing from ${sql}`);
    }
    if (/INSERT INTO cafe_restaurant_menu_(?:categories|items)\b/i.test(sql)) {
      assert.equal(values[0], profileId, `insert scope missing from ${sql}`);
    }
  }
});

test("replace requires explicit confirmation before opening a database transaction", async () => {
  let connects = 0;
  const fake = fakeDatabase();
  const database = {
    ...fake.database,
    connect: async () => {
      connects += 1;
      return fake.database.connect();
    },
  };
  await assert.rejects(
    applySpreadsheetImport("profile-development-1", dishes, "REPLACE", "fingerprint", true, false, database),
    /Confirm that you want to replace/,
  );
  assert.equal(connects, 0);
});

test("merge updates matching dish prices while retaining its ID, photo, availability, and special links", async () => {
  const profileId = "profile-owned";
  const category = { id: "category-1", name: "Beverages", sort_order: 0, updated_at: "2026-01-01" };
  const item = {
    id: "dish-existing",
    category_id: "category-1",
    name: "Masala Chai",
    description: "Existing description",
    diet: "VEG",
    image_object_path: "/objects/uploads/private/chai.jpg",
    available: false,
    sort_order: 3,
    updated_at: "2026-01-01",
  };
  const untouchedItem = {
    id: "dish-untouched",
    category_id: "category-1",
    name: "Bottled Water",
    description: null,
    diet: "VEG",
    image_object_path: null,
    available: true,
    sort_order: 5,
    updated_at: "2026-01-01",
  };
  const variant = {
    id: "variant-existing",
    item_id: "dish-existing",
    label: "Cup",
    price_paise: 4500,
    sort_order: 0,
    updated_at: "2026-01-01",
  };
  const calls: Array<{ sql: string; values: unknown[] }> = [];
  let committed = false;
  const query = async <R extends Record<string, unknown> = Record<string, unknown>>(
    sql: string,
    values: unknown[] = [],
  ) => {
    calls.push({ sql, values });
    let rows: Array<Record<string, unknown>> = [];
    if (/SELECT id, name, sort_order FROM cafe_restaurant_menu_categories/i.test(sql)) rows = [category];
    else if (/SELECT id, name, sort_order, updated_at FROM cafe_restaurant_menu_categories/i.test(sql)) rows = [category];
    else if (/SELECT id, category_id, name, description, diet::text, allergens/i.test(sql)) rows = [item, untouchedItem];
    else if (/SELECT id, category_id, name, description, diet::text, diet_verified_at/i.test(sql)) rows = [item, untouchedItem];
    else if (/SELECT v\.id, v\.item_id, v\.label, v\.price_paise, v\.sort_order,\s+v\.serves_people_min/i.test(sql)) rows = [variant];
    else if (/SELECT id, item_id, label, price_paise, sort_order,\s+serves_people_min/i.test(sql)) rows = [variant];
    else if (/INSERT INTO cafe_restaurant_menu_items/i.test(sql)) rows = [{ id: "dish-created" }];
    else if (sql === "COMMIT") committed = true;
    return { rows: rows as R[], rowCount: rows.length };
  };
  const client = { query, release: () => {} };
  const database = { query, connect: async () => client };
  const input: SpreadsheetDish[] = [
    {
      category: "Beverages",
      name: "Aloo Tikki",
      description: null,
      diet: "VEG",
      variants: [{ label: "Plate", pricePaise: 9000 }],
    },
    {
      category: "Beverages",
      name: "Masala Chai",
      description: null,
      diet: null,
      variants: [{ label: "Cup", pricePaise: 5000 }],
    },
  ];
  const preview = await previewSpreadsheetImport(profileId, input, "MERGE", database);
  assert.equal(preview.counts.added, 1);
  assert.equal(preview.counts.matchedUpdated, 1);
  const result = await applySpreadsheetImport(profileId, input, "MERGE", preview.fingerprint, true, false, database);
  assert.equal(result.matchedUpdated, 1);
  assert.equal(result.added, 1);
  assert.equal(committed, true);
  assert.ok(calls.some(({ sql, values }) => /UPDATE cafe_restaurant_menu_items/.test(sql) && values[0] === "dish-existing" && values[1] === profileId));
  assert.ok(calls.some(({ sql, values }) => /UPDATE cafe_restaurant_menu_variants/.test(sql) && values[0] === "variant-existing"));
  assert.ok(calls.every(({ sql }) => !/UPDATE cafe_restaurant_menu_items[\s\S]*image_object_path|DELETE FROM cafe_restaurant_chef_special_items/.test(sql)));
  assert.equal(calls.some(({ sql }) => /DELETE FROM cafe_restaurant_chef_special_items/.test(sql)), false);
  assert.ok(calls.some(({ sql, values }) => /INSERT INTO cafe_restaurant_menu_items/.test(sql) && values[2] === "Aloo Tikki" && values[13] === 0));
  assert.ok(calls.some(({ sql, values }) => /UPDATE cafe_restaurant_menu_items/.test(sql) && values[0] === "dish-existing" && values[13] === 1));
  assert.ok(calls.some(({ sql, values }) => /UPDATE cafe_restaurant_menu_items/.test(sql) && values[0] === "dish-untouched" && values[2] === 2));

  calls.length = 0;
  committed = false;
  const replaceInput: SpreadsheetDish[] = [
    {
      category: "Beverages",
      name: "Aloo Tikki",
      description: null,
      diet: "VEG",
      variants: [{ label: "Plate", pricePaise: 9000 }],
    },
    {
      category: "Beverages",
      name: "Masala Chai",
      description: null,
      diet: null,
      variants: [
        { label: "Pot", pricePaise: 8000 },
        { label: "Cup", pricePaise: 5000 },
      ],
    },
  ];
  const replacePreview = await previewSpreadsheetImport(profileId, replaceInput, "REPLACE", database);
  await applySpreadsheetImport(
    profileId,
    replaceInput,
    "REPLACE",
    replacePreview.fingerprint,
    true,
    true,
    database,
  );
  const categoryUpdate = calls.find(({ sql }) => /UPDATE cafe_restaurant_menu_categories/.test(sql));
  const existingDishUpdate = calls.find(({ sql }) => /UPDATE cafe_restaurant_menu_items/.test(sql));
  const newDishInsert = calls.find(({ sql }) => /INSERT INTO cafe_restaurant_menu_items/.test(sql));
  const existingVariantUpdate = calls.find(({ sql }) => /UPDATE cafe_restaurant_menu_variants/.test(sql));
  const newVariantInsert = calls.find(({ sql }) => /INSERT INTO cafe_restaurant_menu_variants/.test(sql));
  assert.equal(categoryUpdate?.values[2], 0);
  assert.equal(existingDishUpdate?.values[0], "dish-existing");
  assert.equal(existingDishUpdate?.values[13], 1);
  assert.equal(newDishInsert?.values[2], "Aloo Tikki");
  assert.equal(newDishInsert?.values[13], 0);
  assert.equal(existingVariantUpdate?.values[0], "variant-existing");
  assert.equal(existingVariantUpdate?.values[2], 1);
  assert.equal(newVariantInsert?.values[1], "Pot");
  assert.equal(newVariantInsert?.values[3], 0);
});

test("extended fields persist on insert/update, blank MERGE cells preserve existing metadata, and source confirmation flags never set staff verification", async () => {
  const fake = fakeDatabase();
  const profileId = "profile-extended-1";
  const extendedDishes: SpreadsheetDish[] = [{
    category: "Starters",
    name: "Sample Paneer",
    description: "Chargrilled paneer.",
    diet: "VEG",
    courseRole: "STARTER",
    allergens: ["Milk", "Wheat"],
    badge: "Staff pick",
    customBadge: "Chef note",
    servesPeopleMin: 2,
    servesPeopleMax: 4,
    servingNote: "Six pieces",
    available: false,
    sourceDietConfirmed: true,
    sourceServingConfirmed: true,
    variants: [
      { label: "Regular", pricePaise: 28000, servesPeopleMin: 2, servesPeopleMax: 3, servingNote: "Regular portion", sourceServingConfirmed: true },
      { label: "Sharing", pricePaise: 42000, servesPeopleMin: 3, servesPeopleMax: 5, servingNote: "Sharing portion", sourceServingConfirmed: true },
    ],
  }];
  const preview = await previewSpreadsheetImport(profileId, extendedDishes, "MERGE", fake.database);
  assert.equal(preview.canImport, true);
  assert.equal(preview.counts.added, 1);

  await applySpreadsheetImport(profileId, extendedDishes, "MERGE", preview.fingerprint, true, false, fake.database);

  const itemInsert = fake.calls.find(({ sql }) => /INSERT INTO cafe_restaurant_menu_items/.test(sql));
  assert.ok(itemInsert);
  assert.doesNotMatch(itemInsert.sql, /diet_verified_at|serving_verified_at|course_role_verified_at|verified_by_user_id/i);
  assert.equal(itemInsert.values[5], "STARTER");
  assert.deepEqual(itemInsert.values[6], ["Milk", "Wheat"]);
  assert.equal(itemInsert.values[7], "Staff pick");
  assert.equal(itemInsert.values[8], "Chef note");
  assert.equal(itemInsert.values[9], 2);
  assert.equal(itemInsert.values[10], 4);
  assert.equal(itemInsert.values[11], "Six pieces");
  assert.equal(itemInsert.values[12], false);

  const variantInserts = fake.calls.filter(({ sql }) => /INSERT INTO cafe_restaurant_menu_variants/.test(sql));
  assert.equal(variantInserts.length, 2);
  for (const call of variantInserts) {
    assert.doesNotMatch(call.sql, /serving_verified_at|verified_by_user_id/i);
  }
  assert.equal(variantInserts[0].values[4], 2);
  assert.equal(variantInserts[0].values[5], 3);
  assert.equal(variantInserts[0].values[6], "Regular portion");
  assert.equal(variantInserts[1].values[4], 3);
  assert.equal(variantInserts[1].values[5], 5);
  assert.equal(variantInserts[1].values[6], "Sharing portion");
});
