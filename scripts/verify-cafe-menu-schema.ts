import { pool } from "@workspace/db";

const errors: string[] = [];

try {
  const identity = await pool.query<{ name: string; oid: string }>(`
    SELECT current_database() AS name,
           (SELECT oid FROM pg_database WHERE datname = current_database())::text AS oid
  `);
  if (identity.rows[0]?.name !== "heliumdb") {
    errors.push(
      `Connected to unexpected database "${identity.rows[0]?.name ?? "unknown"}"; expected Development database "heliumdb".`,
    );
  }

  const tables = [
    "cafe_restaurant_menu_revisions",
    "cafe_restaurant_menu_revision_assets",
    "cafe_restaurant_menu_settings",
    "cafe_restaurant_menu_categories",
    "cafe_restaurant_menu_items",
    "cafe_restaurant_menu_variants",
    "cafe_restaurant_chef_specials",
    "cafe_restaurant_chef_special_items",
  ];
  const presentResult = await pool.query<{ table_name: string }>(
    `SELECT table_name FROM information_schema.tables
     WHERE table_schema = 'public' AND table_name = ANY($1::text[])`,
    [tables],
  );
  const present = new Set(presentResult.rows.map((row) => row.table_name));
  for (const table of tables) {
    if (!present.has(table)) errors.push(`missing table ${table}`);
  }

  const requiredColumns: Record<string, string[]> = {
    cafe_restaurant_menu_revisions: [
      "id", "profile_id", "revision", "snapshot", "published_by_user_id",
      "published_at",
    ],
    cafe_restaurant_menu_revision_assets: [
      "id", "revision_id", "object_path",
    ],
    cafe_restaurant_menu_settings: [
      "profile_id", "time_zone", "published_revision_id", "updated_at",
    ],
    cafe_restaurant_menu_categories: [
      "id", "profile_id", "name", "sort_order", "created_at", "updated_at",
    ],
    cafe_restaurant_menu_items: [
      "id", "profile_id", "category_id", "name", "description", "diet",
      "allergens", "portion_label", "badge", "available", "sort_order",
      "image_object_path", "created_at", "updated_at",
    ],
    cafe_restaurant_menu_variants: [
      "id", "item_id", "label", "price_paise", "sort_order", "created_at",
      "updated_at",
    ],
    cafe_restaurant_chef_specials: [
      "id", "profile_id", "description", "starts_at", "ends_at", "enabled",
      "time_zone", "created_at", "updated_at",
    ],
    cafe_restaurant_chef_special_items: [
      "id", "profile_id", "special_id", "item_id", "special_price_paise",
      "sort_order",
    ],
  };
  const columnsResult = await pool.query<{
    table_name: string;
    column_name: string;
  }>(
    `SELECT table_name, column_name FROM information_schema.columns
     WHERE table_schema = 'public' AND table_name = ANY($1::text[])`,
    [tables],
  );
  const columns = new Set(
    columnsResult.rows.map((row) => `${row.table_name}.${row.column_name}`),
  );
  for (const [table, names] of Object.entries(requiredColumns)) {
    for (const column of names) {
      if (!columns.has(`${table}.${column}`)) {
        errors.push(`missing column ${table}.${column}`);
      }
    }
  }

  const requiredIndexes = [
    "cafe_restaurant_menu_revisions_profile_revision_uidx",
    "cafe_restaurant_menu_revision_assets_object_path_idx",
    "cafe_restaurant_menu_settings_pkey",
    "cafe_restaurant_menu_categories_profile_sort_idx",
    "cafe_restaurant_menu_items_profile_category_sort_idx",
    "cafe_restaurant_menu_variants_item_label_uidx",
    "cafe_restaurant_chef_specials_profile_schedule_idx",
    "cafe_restaurant_chef_special_items_special_item_uidx",
  ];
  const indexesResult = await pool.query<{ indexname: string }>(
    `SELECT indexname FROM pg_indexes
     WHERE schemaname = 'public' AND indexname = ANY($1::text[])`,
    [requiredIndexes],
  );
  const indexes = new Set(indexesResult.rows.map((row) => row.indexname));
  for (const index of requiredIndexes) {
    if (!indexes.has(index)) errors.push(`missing index ${index}`);
  }

  const enumResult = await pool.query<{ labels: string[] }>(`
    SELECT array_agg(e.enumlabel ORDER BY e.enumsortorder)::text[] AS labels
    FROM pg_type t
    JOIN pg_enum e ON t.oid = e.enumtypid
    WHERE t.typname = 'cafe_menu_diet'
  `);
  const expectedLabels = ["VEG", "NON_VEG", "VEGAN", "EGGETARIAN"];
  if (
    JSON.stringify(enumResult.rows[0]?.labels ?? []) !==
    JSON.stringify(expectedLabels)
  ) {
    errors.push("cafe_menu_diet is missing or has unexpected labels");
  }

  if (errors.length) {
    process.stderr.write(
      `Cafe menu schema verification failed in ${identity.rows[0]?.name ?? "unknown"}:\n- ${errors.join("\n- ")}\n`,
    );
    process.exitCode = 1;
  } else {
    process.stdout.write(
      `Cafe menu schema verified in Development database ${identity.rows[0].name} (OID ${identity.rows[0].oid}).\n`,
    );
  }
} finally {
  await pool.end();
}
