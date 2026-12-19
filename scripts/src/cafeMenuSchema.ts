import type { pool as databasePool } from "@workspace/db";

type SchemaExecutor = Pick<typeof databasePool, "query">;

const foreignKeys = [
  {
    table: "cafe_restaurant_menu_items",
    name: "cafe_restaurant_menu_items_profile_category_fk",
    sql: `ALTER TABLE cafe_restaurant_menu_items
      ADD CONSTRAINT cafe_restaurant_menu_items_profile_category_fk
      FOREIGN KEY (profile_id, category_id)
      REFERENCES cafe_restaurant_menu_categories(profile_id, id)
      ON DELETE RESTRICT`,
  },
  {
    table: "cafe_restaurant_chef_special_items",
    name: "cafe_restaurant_chef_special_items_profile_special_fk",
    sql: `ALTER TABLE cafe_restaurant_chef_special_items
      ADD CONSTRAINT cafe_restaurant_chef_special_items_profile_special_fk
      FOREIGN KEY (profile_id, special_id)
      REFERENCES cafe_restaurant_chef_specials(profile_id, id)
      ON DELETE CASCADE`,
  },
  {
    table: "cafe_restaurant_chef_special_items",
    name: "cafe_restaurant_chef_special_items_profile_item_fk",
    sql: `ALTER TABLE cafe_restaurant_chef_special_items
      ADD CONSTRAINT cafe_restaurant_chef_special_items_profile_item_fk
      FOREIGN KEY (profile_id, item_id)
      REFERENCES cafe_restaurant_menu_items(profile_id, id)
      ON DELETE CASCADE`,
  },
] as const;

const schemaStatements = [
  `CREATE TABLE IF NOT EXISTS cafe_restaurant_menu_revisions (
    id text PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
    profile_id text NOT NULL REFERENCES cafe_restaurant_profiles(id) ON DELETE CASCADE,
    revision integer NOT NULL CHECK (revision > 0),
    snapshot jsonb NOT NULL,
    published_by_user_id text REFERENCES users(id) ON DELETE SET NULL,
    published_at timestamptz NOT NULL DEFAULT now()
  )`,
  `CREATE UNIQUE INDEX IF NOT EXISTS cafe_restaurant_menu_revisions_profile_revision_uidx
    ON cafe_restaurant_menu_revisions(profile_id, revision)`,
  `CREATE UNIQUE INDEX IF NOT EXISTS cafe_restaurant_menu_revisions_profile_id_uidx
    ON cafe_restaurant_menu_revisions(profile_id, id)`,
  `CREATE INDEX IF NOT EXISTS cafe_restaurant_menu_revisions_profile_published_idx
    ON cafe_restaurant_menu_revisions(profile_id, published_at)`,
  `CREATE TABLE IF NOT EXISTS cafe_restaurant_menu_revision_assets (
    id text PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
    revision_id text NOT NULL REFERENCES cafe_restaurant_menu_revisions(id) ON DELETE CASCADE,
    object_path text NOT NULL
  )`,
  `CREATE UNIQUE INDEX IF NOT EXISTS cafe_restaurant_menu_revision_assets_revision_path_uidx
    ON cafe_restaurant_menu_revision_assets(revision_id, object_path)`,
  `CREATE INDEX IF NOT EXISTS cafe_restaurant_menu_revision_assets_object_path_idx
    ON cafe_restaurant_menu_revision_assets(object_path)`,
  `CREATE TABLE IF NOT EXISTS cafe_restaurant_menu_settings (
    profile_id text PRIMARY KEY REFERENCES cafe_restaurant_profiles(id) ON DELETE CASCADE,
    time_zone text NOT NULL DEFAULT 'Asia/Kolkata',
    published_revision_id text REFERENCES cafe_restaurant_menu_revisions(id) ON DELETE SET NULL,
    updated_at timestamptz NOT NULL DEFAULT now()
  )`,
  `CREATE TABLE IF NOT EXISTS cafe_restaurant_menu_categories (
    id text PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
    profile_id text NOT NULL REFERENCES cafe_restaurant_profiles(id) ON DELETE CASCADE,
    name text NOT NULL CHECK (length(btrim(name)) BETWEEN 1 AND 80),
    sort_order integer NOT NULL DEFAULT 0,
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now()
  )`,
  `CREATE UNIQUE INDEX IF NOT EXISTS cafe_restaurant_menu_categories_profile_id_uidx
    ON cafe_restaurant_menu_categories(profile_id, id)`,
  `CREATE INDEX IF NOT EXISTS cafe_restaurant_menu_categories_profile_sort_idx
    ON cafe_restaurant_menu_categories(profile_id, sort_order)`,
  `CREATE TABLE IF NOT EXISTS cafe_restaurant_menu_items (
    id text PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
    profile_id text NOT NULL REFERENCES cafe_restaurant_profiles(id) ON DELETE CASCADE,
    category_id text NOT NULL,
    name text NOT NULL CHECK (length(btrim(name)) BETWEEN 1 AND 120),
    description text,
    diet cafe_menu_diet,
    allergens text[] NOT NULL DEFAULT '{}'::text[],
    portion_label text,
    badge text,
    available boolean NOT NULL DEFAULT true,
    sort_order integer NOT NULL DEFAULT 0,
    image_object_path text,
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now()
  )`,
  `CREATE UNIQUE INDEX IF NOT EXISTS cafe_restaurant_menu_items_profile_id_uidx
    ON cafe_restaurant_menu_items(profile_id, id)`,
  `CREATE INDEX IF NOT EXISTS cafe_restaurant_menu_items_profile_category_sort_idx
    ON cafe_restaurant_menu_items(profile_id, category_id, sort_order)`,
  `CREATE INDEX IF NOT EXISTS cafe_restaurant_menu_items_profile_available_idx
    ON cafe_restaurant_menu_items(profile_id, available)`,
  `CREATE TABLE IF NOT EXISTS cafe_restaurant_menu_variants (
    id text PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
    item_id text NOT NULL REFERENCES cafe_restaurant_menu_items(id) ON DELETE CASCADE,
    label text NOT NULL CHECK (length(btrim(label)) BETWEEN 1 AND 80),
    price_paise integer NOT NULL CHECK (price_paise > 0),
    sort_order integer NOT NULL DEFAULT 0,
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now()
  )`,
  `CREATE UNIQUE INDEX IF NOT EXISTS cafe_restaurant_menu_variants_item_label_uidx
    ON cafe_restaurant_menu_variants(item_id, label)`,
  `CREATE INDEX IF NOT EXISTS cafe_restaurant_menu_variants_item_sort_idx
    ON cafe_restaurant_menu_variants(item_id, sort_order)`,
  `CREATE TABLE IF NOT EXISTS cafe_restaurant_chef_specials (
    id text PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
    profile_id text NOT NULL REFERENCES cafe_restaurant_profiles(id) ON DELETE CASCADE,
    description text,
    time_zone text NOT NULL DEFAULT 'Asia/Kolkata',
    starts_at timestamptz NOT NULL,
    ends_at timestamptz NOT NULL,
    enabled boolean NOT NULL DEFAULT true,
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now(),
    CONSTRAINT cafe_restaurant_chef_specials_schedule_check CHECK (starts_at < ends_at)
  )`,
  `CREATE UNIQUE INDEX IF NOT EXISTS cafe_restaurant_chef_specials_profile_id_uidx
    ON cafe_restaurant_chef_specials(profile_id, id)`,
  `CREATE INDEX IF NOT EXISTS cafe_restaurant_chef_specials_profile_schedule_idx
    ON cafe_restaurant_chef_specials(profile_id, starts_at, ends_at)`,
  `CREATE TABLE IF NOT EXISTS cafe_restaurant_chef_special_items (
    id text PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
    profile_id text NOT NULL REFERENCES cafe_restaurant_profiles(id) ON DELETE CASCADE,
    special_id text NOT NULL,
    item_id text NOT NULL,
    special_price_paise integer CHECK (special_price_paise IS NULL OR special_price_paise > 0),
    sort_order integer NOT NULL DEFAULT 0
  )`,
  `CREATE UNIQUE INDEX IF NOT EXISTS cafe_restaurant_chef_special_items_special_item_uidx
    ON cafe_restaurant_chef_special_items(special_id, item_id)`,
  `CREATE INDEX IF NOT EXISTS cafe_restaurant_chef_special_items_special_sort_idx
    ON cafe_restaurant_chef_special_items(special_id, sort_order)`,
] as const;

export async function ensureCafeMenuSchema(
  executor: SchemaExecutor,
): Promise<void> {
  await executor.query(`
    DO $$
    BEGIN
      CREATE TYPE cafe_menu_diet AS ENUM ('VEG', 'NON_VEG', 'VEGAN', 'EGGETARIAN');
    EXCEPTION WHEN duplicate_object THEN NULL;
    END $$
  `);
  for (const label of ["VEG", "NON_VEG", "VEGAN", "EGGETARIAN"]) {
    await executor.query(
      `ALTER TYPE cafe_menu_diet ADD VALUE IF NOT EXISTS '${label}'`,
    );
  }

  for (const statement of schemaStatements) {
    await executor.query(statement);
  }

  // Drizzle's schema export can emit these FKs before the referenced composite
  // unique indexes. Keep all three dependent constraints after index creation,
  // and make the additive bootstrap safe to repeat on an existing schema.
  for (const constraint of foreignKeys) {
    await executor.query(`
      DO $$
      BEGIN
        IF NOT EXISTS (
          SELECT 1
          FROM pg_constraint
          WHERE conname = '${constraint.name}'
            AND conrelid = 'public.${constraint.table}'::regclass
        ) THEN
          ${constraint.sql};
        END IF;
      END $$
    `);
  }
}
