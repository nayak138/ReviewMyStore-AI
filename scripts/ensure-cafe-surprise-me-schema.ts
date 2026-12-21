import { pool } from "@workspace/db";
import {
  assertVerifiedDevelopmentDatabase,
  formatIdentity,
} from "./cafe-menu-import-identity";

if (
  process.env.REPLIT_DEPLOYMENT === "1" ||
  process.env.NODE_ENV === "production"
) {
  throw new Error(
    "Surprise Me schema bootstrap is Development-only and cannot run in production.",
  );
}
const databaseUrl = process.env.DATABASE_URL ?? "";
if (!databaseUrl) throw new Error("DATABASE_URL must be set.");
if (new URL(databaseUrl).hostname.toLowerCase().includes("neon.tech")) {
  throw new Error("Refusing to apply the Surprise Me schema to a Neon host.");
}

try {
  const identity = await assertVerifiedDevelopmentDatabase(pool);
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    await client.query(`
      CREATE TABLE IF NOT EXISTS cafe_restaurant_surprise_me_settings (
        profile_id text PRIMARY KEY REFERENCES cafe_restaurant_profiles(id) ON DELETE CASCADE,
        enabled boolean NOT NULL DEFAULT false,
        custom_preferences_enabled boolean NOT NULL DEFAULT true,
        quick_requests text[] NOT NULL DEFAULT ARRAY['No rice','Two mocktails','Light / less spicy','Dessert for everyone','More starters, fewer mains','No mushrooms','Prefer North Indian']::text[],
        min_party_size integer NOT NULL DEFAULT 1,
        max_party_size integer NOT NULL DEFAULT 12,
        min_budget_paise integer NOT NULL DEFAULT 10000,
        max_budget_paise integer NOT NULL DEFAULT 1000000,
        allowed_diets text[] NOT NULL DEFAULT ARRAY['VEG','NON_VEG','BOTH']::text[],
        meal_styles text[] NOT NULL DEFAULT ARRAY['FULL_MEAL','SNACKS','BEVERAGES','ANYTHING']::text[],
        excluded_category_ids text[] NOT NULL DEFAULT '{}'::text[],
        excluded_item_ids text[] NOT NULL DEFAULT '{}'::text[],
        prioritize_chef_specials boolean NOT NULL DEFAULT true,
        prefer_category_diversity boolean NOT NULL DEFAULT true,
        tax_inclusive_confirmed boolean NOT NULL DEFAULT false,
        version integer NOT NULL DEFAULT 1,
        updated_at timestamptz NOT NULL DEFAULT now(),
        CONSTRAINT cafe_surprise_me_settings_party_bounds_check
          CHECK (min_party_size >= 1 AND max_party_size <= 12 AND min_party_size <= max_party_size),
        CONSTRAINT cafe_surprise_me_settings_budget_bounds_check
          CHECK (min_budget_paise > 0 AND max_budget_paise >= min_budget_paise)
      )
    `);
    await client.query(`
      ALTER TABLE cafe_restaurant_surprise_me_settings
      ADD COLUMN IF NOT EXISTS quick_requests text[] NOT NULL
      DEFAULT ARRAY['No rice','Two mocktails','Light / less spicy','Dessert for everyone','More starters, fewer mains','No mushrooms','Prefer North Indian']::text[]
    `);

    await client.query(`
      CREATE TABLE IF NOT EXISTS cafe_restaurant_surprise_me_category_metadata (
        profile_id text NOT NULL,
        category_id text NOT NULL,
        source_fingerprint text NOT NULL,
        cuisine_tags text[] NOT NULL DEFAULT '{}'::text[],
        course text,
        updated_by_user_id text REFERENCES users(id) ON DELETE SET NULL,
        updated_at timestamptz NOT NULL DEFAULT now(),
        CONSTRAINT cafe_surprise_me_category_metadata_profile_fk
          FOREIGN KEY (profile_id) REFERENCES cafe_restaurant_profiles(id) ON DELETE CASCADE,
        CONSTRAINT cafe_surprise_me_category_metadata_category_fk
          FOREIGN KEY (profile_id, category_id)
          REFERENCES cafe_restaurant_menu_categories(profile_id, id) ON DELETE CASCADE
      )
    `);
    await client.query(`
      CREATE UNIQUE INDEX IF NOT EXISTS cafe_surprise_me_category_metadata_profile_category_uidx
        ON cafe_restaurant_surprise_me_category_metadata(profile_id, category_id)
    `);

    await client.query(`
      CREATE TABLE IF NOT EXISTS cafe_restaurant_surprise_me_item_metadata (
        id text PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
        profile_id text NOT NULL,
        item_id text NOT NULL,
        variant_id text REFERENCES cafe_restaurant_menu_variants(id) ON DELETE CASCADE,
        source_fingerprint text NOT NULL,
        serves_people integer,
        serving_note text,
        ingredient_list_complete boolean NOT NULL DEFAULT false,
        verified_ingredients text[] NOT NULL DEFAULT '{}'::text[],
        verified_allergen_absence text[] NOT NULL DEFAULT '{}'::text[],
        verified_by_user_id text REFERENCES users(id) ON DELETE SET NULL,
        verified_at timestamptz,
        updated_at timestamptz NOT NULL DEFAULT now(),
        CONSTRAINT cafe_surprise_me_item_metadata_profile_item_fk
          FOREIGN KEY (profile_id, item_id)
          REFERENCES cafe_restaurant_menu_items(profile_id, id) ON DELETE CASCADE,
        CONSTRAINT cafe_surprise_me_item_metadata_serves_check
          CHECK (serves_people IS NULL OR serves_people BETWEEN 1 AND 50)
      )
    `);
    await client.query(`
      CREATE UNIQUE INDEX IF NOT EXISTS cafe_surprise_me_item_metadata_item_variant_uidx
        ON cafe_restaurant_surprise_me_item_metadata(profile_id, item_id, variant_id)
    `);
    await client.query(`
      CREATE UNIQUE INDEX IF NOT EXISTS cafe_surprise_me_item_metadata_item_only_uidx
        ON cafe_restaurant_surprise_me_item_metadata(profile_id, item_id)
        WHERE variant_id IS NULL
    `);
    await client.query(`
      CREATE INDEX IF NOT EXISTS cafe_surprise_me_item_metadata_profile_item_idx
        ON cafe_restaurant_surprise_me_item_metadata(profile_id, item_id)
    `);

    await client.query(`
      CREATE TABLE IF NOT EXISTS cafe_restaurant_surprise_me_usage_periods (
        scope_key text PRIMARY KEY,
        scope text NOT NULL,
        profile_id text,
        period_day date NOT NULL,
        recommendation_count integer NOT NULL DEFAULT 0,
        reserved_nano_usd bigint NOT NULL DEFAULT 0,
        used_nano_usd bigint NOT NULL DEFAULT 0,
        updated_at timestamptz NOT NULL DEFAULT now(),
        CONSTRAINT cafe_surprise_me_usage_periods_scope_check
          CHECK ((scope = 'TENANT' AND profile_id IS NOT NULL) OR (scope = 'PLATFORM' AND profile_id IS NULL)),
        CONSTRAINT cafe_surprise_me_usage_periods_nonnegative_check
          CHECK (recommendation_count >= 0 AND reserved_nano_usd >= 0 AND used_nano_usd >= 0)
      )
    `);
    await client.query(`
      CREATE INDEX IF NOT EXISTS cafe_surprise_me_usage_periods_profile_day_idx
        ON cafe_restaurant_surprise_me_usage_periods(profile_id, period_day)
    `);

    await client.query(`
      CREATE TABLE IF NOT EXISTS cafe_restaurant_surprise_me_reservations (
        id text PRIMARY KEY,
        profile_id text NOT NULL,
        period_day date NOT NULL,
        tenant_scope_key text NOT NULL,
        platform_scope_key text NOT NULL,
        status text NOT NULL DEFAULT 'PENDING',
        reserved_nano_usd bigint NOT NULL,
        actual_nano_usd bigint,
        models_used text[] NOT NULL DEFAULT '{}'::text[],
        input_tokens integer NOT NULL DEFAULT 0,
        output_tokens integer NOT NULL DEFAULT 0,
        latency_ms integer,
        failure_code text,
        created_at timestamptz NOT NULL DEFAULT now(),
        updated_at timestamptz NOT NULL DEFAULT now(),
        expires_at timestamptz NOT NULL,
        CONSTRAINT cafe_surprise_me_reservations_status_check
          CHECK (status IN ('PENDING','SUCCEEDED','FAILED','UNCERTAIN')),
        CONSTRAINT cafe_surprise_me_reservations_amount_check
          CHECK (reserved_nano_usd >= 0 AND (actual_nano_usd IS NULL OR actual_nano_usd >= 0))
      )
    `);
    await client.query(`
      CREATE INDEX IF NOT EXISTS cafe_surprise_me_reservations_profile_day_idx
        ON cafe_restaurant_surprise_me_reservations(profile_id, period_day)
    `);
    await client.query(`
      CREATE INDEX IF NOT EXISTS cafe_surprise_me_reservations_status_created_idx
        ON cafe_restaurant_surprise_me_reservations(status, created_at)
    `);
    await client.query(`
      CREATE INDEX IF NOT EXISTS cafe_surprise_me_reservations_expires_idx
        ON cafe_restaurant_surprise_me_reservations(expires_at)
    `);
    await client.query("COMMIT");
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally {
    client.release();
  }
  process.stdout.write(
    `Surprise Me schema is ready in verified Development database ${formatIdentity(identity)}.\n`,
  );
} finally {
  await pool.end();
}
