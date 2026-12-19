import type { pool as databasePool } from "@workspace/db";

type SchemaExecutor = Pick<typeof databasePool, "query">;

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

const requiredColumns: Record<string, string[]> = {
  cafe_restaurant_menu_revisions: [
    "id",
    "profile_id",
    "revision",
    "snapshot",
    "published_by_user_id",
    "published_at",
  ],
  cafe_restaurant_menu_revision_assets: ["id", "revision_id", "object_path"],
  cafe_restaurant_menu_settings: [
    "profile_id",
    "time_zone",
    "published_revision_id",
    "updated_at",
  ],
  cafe_restaurant_menu_categories: [
    "id",
    "profile_id",
    "name",
    "sort_order",
    "created_at",
    "updated_at",
  ],
  cafe_restaurant_menu_items: [
    "id",
    "profile_id",
    "category_id",
    "name",
    "description",
    "diet",
    "allergens",
    "portion_label",
    "badge",
    "available",
    "sort_order",
    "image_object_path",
    "created_at",
    "updated_at",
  ],
  cafe_restaurant_menu_variants: [
    "id",
    "item_id",
    "label",
    "price_paise",
    "sort_order",
    "created_at",
    "updated_at",
  ],
  cafe_restaurant_chef_specials: [
    "id",
    "profile_id",
    "description",
    "starts_at",
    "ends_at",
    "enabled",
    "time_zone",
    "created_at",
    "updated_at",
  ],
  cafe_restaurant_chef_special_items: [
    "id",
    "profile_id",
    "special_id",
    "item_id",
    "special_price_paise",
    "sort_order",
  ],
};

const requiredIndexes = [
  "cafe_restaurant_menu_revisions_profile_revision_uidx",
  "cafe_restaurant_menu_revisions_profile_id_uidx",
  "cafe_restaurant_menu_revision_assets_revision_path_uidx",
  "cafe_restaurant_menu_revision_assets_object_path_idx",
  "cafe_restaurant_menu_settings_pkey",
  "cafe_restaurant_menu_categories_profile_id_uidx",
  "cafe_restaurant_menu_categories_profile_sort_idx",
  "cafe_restaurant_menu_items_profile_id_uidx",
  "cafe_restaurant_menu_items_profile_category_sort_idx",
  "cafe_restaurant_menu_items_profile_available_idx",
  "cafe_restaurant_menu_variants_item_label_uidx",
  "cafe_restaurant_menu_variants_item_sort_idx",
  "cafe_restaurant_chef_specials_profile_id_uidx",
  "cafe_restaurant_chef_specials_profile_schedule_idx",
  "cafe_restaurant_chef_special_items_special_item_uidx",
  "cafe_restaurant_chef_special_items_special_sort_idx",
];

const requiredUniqueIndexDefinitions: Record<string, string> = {
  cafe_restaurant_menu_categories_profile_id_uidx:
    "create unique index cafe_restaurant_menu_categories_profile_id_uidx on public.cafe_restaurant_menu_categories using btree (profile_id, id)",
  cafe_restaurant_menu_items_profile_id_uidx:
    "create unique index cafe_restaurant_menu_items_profile_id_uidx on public.cafe_restaurant_menu_items using btree (profile_id, id)",
  cafe_restaurant_chef_specials_profile_id_uidx:
    "create unique index cafe_restaurant_chef_specials_profile_id_uidx on public.cafe_restaurant_chef_specials using btree (profile_id, id)",
};

const requiredForeignKeys: Record<string, string> = {
  cafe_restaurant_menu_items_profile_category_fk:
    "foreign key (profile_id, category_id) references cafe_restaurant_menu_categories(profile_id, id) on delete restrict",
  cafe_restaurant_chef_special_items_profile_special_fk:
    "foreign key (profile_id, special_id) references cafe_restaurant_chef_specials(profile_id, id) on delete cascade",
  cafe_restaurant_chef_special_items_profile_item_fk:
    "foreign key (profile_id, item_id) references cafe_restaurant_menu_items(profile_id, id) on delete cascade",
};

export async function verifyCafeMenuSchema(
  executor: SchemaExecutor,
): Promise<void> {
  const errors: string[] = [];
  const presentResult = await executor.query<{ table_name: string }>(
    `SELECT table_name FROM information_schema.tables
     WHERE table_schema = 'public' AND table_name = ANY($1::text[])`,
    [tables],
  );
  const present = new Set(presentResult.rows.map((row) => row.table_name));
  for (const table of tables) {
    if (!present.has(table)) errors.push(`missing table ${table}`);
  }

  const columnsResult = await executor.query<{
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

  const indexesResult = await executor.query<{
    indexname: string;
    indexdef: string;
  }>(
    `SELECT indexname, indexdef FROM pg_indexes
     WHERE schemaname = 'public' AND indexname = ANY($1::text[])`,
    [requiredIndexes],
  );
  const indexes = new Map(
    indexesResult.rows.map((row) => [
      row.indexname,
      row.indexdef
        .toLowerCase()
        .replaceAll('"', "")
        .replace(/\s+/g, " ")
        .trim(),
    ]),
  );
  for (const index of requiredIndexes) {
    if (!indexes.has(index)) errors.push(`missing index ${index}`);
  }
  for (const [index, expectedDefinition] of Object.entries(
    requiredUniqueIndexDefinitions,
  )) {
    if (indexes.get(index) !== expectedDefinition) {
      errors.push(`unique index ${index} has an unexpected definition`);
    }
  }

  const constraintsResult = await executor.query<{
    conname: string;
    convalidated: boolean;
    definition: string;
  }>(
    `SELECT conname, convalidated, pg_get_constraintdef(oid, true) AS definition
     FROM pg_constraint
     WHERE connamespace = 'public'::regnamespace
       AND contype = 'f'
       AND conname = ANY($1::text[])`,
    [Object.keys(requiredForeignKeys)],
  );
  const constraints = new Map(
    constraintsResult.rows.map((row) => [
      row.conname,
      row.definition
        .toLowerCase()
        .replaceAll('"', "")
        .replace(/\s+/g, " ")
        .trim(),
    ]),
  );
  for (const [name, expectedDefinition] of Object.entries(
    requiredForeignKeys,
  )) {
    const actualDefinition = constraints.get(name);
    if (!actualDefinition) {
      errors.push(`missing foreign key ${name}`);
      continue;
    }
    if (
      !constraintsResult.rows.find((row) => row.conname === name)?.convalidated
    ) {
      errors.push(`foreign key ${name} is not validated`);
    }
    if (actualDefinition !== expectedDefinition) {
      errors.push(`foreign key ${name} has an unexpected definition`);
    }
  }

  const enumResult = await executor.query<{ labels: string[] }>(`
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
    throw new Error(
      `Cafe menu schema verification failed:\n- ${errors.join("\n- ")}`,
    );
  }
}
