import { pool } from "@workspace/db";

if (
  process.env.REPLIT_DEPLOYMENT === "1" ||
  process.env.NODE_ENV === "production"
) {
  throw new Error(
    "Cafe menu schema bootstrap is development-only and cannot run in a deployed or production environment.",
  );
}

const databaseUrl = process.env.DATABASE_URL ?? "";
if (!databaseUrl) throw new Error("DATABASE_URL must be set.");
const hostname = new URL(databaseUrl).hostname.toLowerCase();
if (hostname.includes("neon.tech")) {
  throw new Error("Refusing to apply the Cafe menu schema to a Neon host.");
}

try {
  const identity = await pool.query<{ name: string; oid: string }>(`
    SELECT current_database() AS name,
           (SELECT oid FROM pg_database WHERE datname = current_database())::text AS oid
  `);
  if (identity.rows[0]?.name !== "heliumdb") {
    throw new Error(
      `Refusing unexpected database "${identity.rows[0]?.name ?? "unknown"}"; expected Development database "heliumdb".`,
    );
  }

  await pool.query(`
    DO $$
    BEGIN
      CREATE TYPE cafe_menu_diet AS ENUM ('VEG', 'NON_VEG', 'VEGAN', 'EGGETARIAN');
    EXCEPTION WHEN duplicate_object THEN NULL;
    END $$
  `);
  for (const label of ["VEG", "NON_VEG", "VEGAN", "EGGETARIAN"]) {
    await pool.query(
      `ALTER TYPE cafe_menu_diet ADD VALUE IF NOT EXISTS '${label}'`,
    );
  }

  await pool.query(`
    CREATE TABLE IF NOT EXISTS cafe_restaurant_menu_revisions (
      id text PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
      profile_id text NOT NULL REFERENCES cafe_restaurant_profiles(id) ON DELETE CASCADE,
      revision integer NOT NULL CHECK (revision > 0),
      snapshot jsonb NOT NULL,
      published_by_user_id text REFERENCES users(id) ON DELETE SET NULL,
      published_at timestamptz NOT NULL DEFAULT now()
    )
  `);
  await pool.query(`
    CREATE UNIQUE INDEX IF NOT EXISTS cafe_restaurant_menu_revisions_profile_revision_uidx
      ON cafe_restaurant_menu_revisions(profile_id, revision)
  `);
  await pool.query(`
    CREATE UNIQUE INDEX IF NOT EXISTS cafe_restaurant_menu_revisions_profile_id_uidx
      ON cafe_restaurant_menu_revisions(profile_id, id)
  `);
  await pool.query(`
    CREATE INDEX IF NOT EXISTS cafe_restaurant_menu_revisions_profile_published_idx
      ON cafe_restaurant_menu_revisions(profile_id, published_at)
  `);
  await pool.query(`
    CREATE TABLE IF NOT EXISTS cafe_restaurant_menu_revision_assets (
      id text PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
      revision_id text NOT NULL REFERENCES cafe_restaurant_menu_revisions(id) ON DELETE CASCADE,
      object_path text NOT NULL
    )
  `);
  await pool.query(`
    CREATE UNIQUE INDEX IF NOT EXISTS cafe_restaurant_menu_revision_assets_revision_path_uidx
      ON cafe_restaurant_menu_revision_assets(revision_id, object_path)
  `);
  await pool.query(`
    CREATE INDEX IF NOT EXISTS cafe_restaurant_menu_revision_assets_object_path_idx
      ON cafe_restaurant_menu_revision_assets(object_path)
  `);

  await pool.query(`
    CREATE TABLE IF NOT EXISTS cafe_restaurant_menu_settings (
      profile_id text PRIMARY KEY REFERENCES cafe_restaurant_profiles(id) ON DELETE CASCADE,
      time_zone text NOT NULL DEFAULT 'Asia/Kolkata',
      published_revision_id text REFERENCES cafe_restaurant_menu_revisions(id) ON DELETE SET NULL,
      updated_at timestamptz NOT NULL DEFAULT now()
    )
  `);
  await pool.query(`
    CREATE TABLE IF NOT EXISTS cafe_restaurant_menu_categories (
      id text PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
      profile_id text NOT NULL REFERENCES cafe_restaurant_profiles(id) ON DELETE CASCADE,
      name text NOT NULL CHECK (length(btrim(name)) BETWEEN 1 AND 80),
      sort_order integer NOT NULL DEFAULT 0,
      created_at timestamptz NOT NULL DEFAULT now(),
      updated_at timestamptz NOT NULL DEFAULT now()
    )
  `);
  await pool.query(`
    CREATE UNIQUE INDEX IF NOT EXISTS cafe_restaurant_menu_categories_profile_id_uidx
      ON cafe_restaurant_menu_categories(profile_id, id)
  `);
  await pool.query(`
    CREATE INDEX IF NOT EXISTS cafe_restaurant_menu_categories_profile_sort_idx
      ON cafe_restaurant_menu_categories(profile_id, sort_order)
  `);

  await pool.query(`
    CREATE TABLE IF NOT EXISTS cafe_restaurant_menu_items (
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
      updated_at timestamptz NOT NULL DEFAULT now(),
      CONSTRAINT cafe_restaurant_menu_items_profile_category_fk
        FOREIGN KEY (profile_id, category_id)
        REFERENCES cafe_restaurant_menu_categories(profile_id, id)
        ON DELETE RESTRICT
    )
  `);
  await pool.query(`
    CREATE UNIQUE INDEX IF NOT EXISTS cafe_restaurant_menu_items_profile_id_uidx
      ON cafe_restaurant_menu_items(profile_id, id)
  `);
  await pool.query(`
    CREATE INDEX IF NOT EXISTS cafe_restaurant_menu_items_profile_category_sort_idx
      ON cafe_restaurant_menu_items(profile_id, category_id, sort_order)
  `);
  await pool.query(`
    CREATE INDEX IF NOT EXISTS cafe_restaurant_menu_items_profile_available_idx
      ON cafe_restaurant_menu_items(profile_id, available)
  `);

  await pool.query(`
    CREATE TABLE IF NOT EXISTS cafe_restaurant_menu_variants (
      id text PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
      item_id text NOT NULL REFERENCES cafe_restaurant_menu_items(id) ON DELETE CASCADE,
      label text NOT NULL CHECK (length(btrim(label)) BETWEEN 1 AND 80),
      price_paise integer NOT NULL CHECK (price_paise > 0),
      sort_order integer NOT NULL DEFAULT 0,
      created_at timestamptz NOT NULL DEFAULT now(),
      updated_at timestamptz NOT NULL DEFAULT now()
    )
  `);
  await pool.query(`
    CREATE UNIQUE INDEX IF NOT EXISTS cafe_restaurant_menu_variants_item_label_uidx
      ON cafe_restaurant_menu_variants(item_id, label)
  `);
  await pool.query(`
    CREATE INDEX IF NOT EXISTS cafe_restaurant_menu_variants_item_sort_idx
      ON cafe_restaurant_menu_variants(item_id, sort_order)
  `);

  await pool.query(`
    CREATE TABLE IF NOT EXISTS cafe_restaurant_chef_specials (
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
    )
  `);
  await pool.query(`
    CREATE UNIQUE INDEX IF NOT EXISTS cafe_restaurant_chef_specials_profile_id_uidx
      ON cafe_restaurant_chef_specials(profile_id, id)
  `);
  await pool.query(`
    CREATE INDEX IF NOT EXISTS cafe_restaurant_chef_specials_profile_schedule_idx
      ON cafe_restaurant_chef_specials(profile_id, starts_at, ends_at)
  `);
  await pool.query(`
    CREATE TABLE IF NOT EXISTS cafe_restaurant_chef_special_items (
      id text PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
      profile_id text NOT NULL REFERENCES cafe_restaurant_profiles(id) ON DELETE CASCADE,
      special_id text NOT NULL,
      item_id text NOT NULL,
      special_price_paise integer CHECK (special_price_paise IS NULL OR special_price_paise > 0),
      sort_order integer NOT NULL DEFAULT 0,
      CONSTRAINT cafe_restaurant_chef_special_items_profile_special_fk
        FOREIGN KEY (profile_id, special_id)
        REFERENCES cafe_restaurant_chef_specials(profile_id, id)
        ON DELETE CASCADE,
      CONSTRAINT cafe_restaurant_chef_special_items_profile_item_fk
        FOREIGN KEY (profile_id, item_id)
        REFERENCES cafe_restaurant_menu_items(profile_id, id)
        ON DELETE CASCADE
    )
  `);
  await pool.query(`
    CREATE UNIQUE INDEX IF NOT EXISTS cafe_restaurant_chef_special_items_special_item_uidx
      ON cafe_restaurant_chef_special_items(special_id, item_id)
  `);
  await pool.query(`
    CREATE INDEX IF NOT EXISTS cafe_restaurant_chef_special_items_special_sort_idx
      ON cafe_restaurant_chef_special_items(special_id, sort_order)
  `);

  process.stdout.write(
    `Cafe menu schema is ready in Development database ${identity.rows[0].name} (OID ${identity.rows[0].oid}).\n`,
  );
} finally {
  await pool.end();
}
