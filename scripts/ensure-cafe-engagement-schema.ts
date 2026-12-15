import { pool } from "@workspace/db";
import {
  assertVerifiedDevelopmentDatabase,
  formatIdentity,
} from "./cafe-menu-import-identity";

if (process.env.REPLIT_DEPLOYMENT === "1" || process.env.NODE_ENV === "production") {
  throw new Error("Cafe engagement schema bootstrap is Development-only.");
}
if (!process.env.DATABASE_URL) throw new Error("DATABASE_URL must be set.");

try {
  const identity = await assertVerifiedDevelopmentDatabase(pool);
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    await client.query(`
      CREATE TABLE IF NOT EXISTS cafe_restaurant_wifi_settings (
        profile_id text PRIMARY KEY REFERENCES cafe_restaurant_profiles(id) ON DELETE CASCADE,
        enabled boolean NOT NULL DEFAULT false,
        ssid text NOT NULL DEFAULT '',
        network_type text NOT NULL DEFAULT 'SECURED'
          CHECK (network_type IN ('OPEN','SECURED')),
        password text,
        updated_at timestamptz NOT NULL DEFAULT now(),
        CHECK (network_type <> 'OPEN' OR password IS NULL),
        CHECK (NOT enabled OR length(btrim(ssid)) > 0)
      )
    `);
    await client.query(`
      CREATE TABLE IF NOT EXISTS cafe_restaurant_game_settings (
        profile_id text PRIMARY KEY REFERENCES cafe_restaurant_profiles(id) ON DELETE CASCADE,
        tic_tac_toe_enabled boolean NOT NULL DEFAULT false,
        memory_match_enabled boolean NOT NULL DEFAULT false,
        updated_at timestamptz NOT NULL DEFAULT now()
      )
    `);
    await client.query(`
      CREATE TABLE IF NOT EXISTS cafe_restaurant_review_settings (
        profile_id text PRIMARY KEY REFERENCES cafe_restaurant_profiles(id) ON DELETE CASCADE,
        enabled boolean NOT NULL DEFAULT false,
        campaign_id text REFERENCES campaigns(id) ON DELETE SET NULL,
        updated_at timestamptz NOT NULL DEFAULT now()
      )
    `);
    await client.query(`
      CREATE TABLE IF NOT EXISTS cafe_restaurant_review_keywords (
        id text PRIMARY KEY DEFAULT gen_random_uuid()::text,
        profile_id text NOT NULL REFERENCES cafe_restaurant_profiles(id) ON DELETE CASCADE,
        category text NOT NULL CHECK (category IN ('PRODUCT_SERVICE','EXPERIENCE')),
        label text NOT NULL CHECK (length(btrim(label)) BETWEEN 1 AND 80),
        sort_order integer NOT NULL DEFAULT 0 CHECK (sort_order >= 0),
        created_at timestamptz NOT NULL DEFAULT now(),
        updated_at timestamptz NOT NULL DEFAULT now()
      )
    `);
    await client.query(`
      CREATE UNIQUE INDEX IF NOT EXISTS cafe_restaurant_review_keywords_profile_group_label_uidx
        ON cafe_restaurant_review_keywords(profile_id, category, lower(label))
    `);
    await client.query(`
      CREATE INDEX IF NOT EXISTS cafe_restaurant_review_keywords_profile_group_order_idx
        ON cafe_restaurant_review_keywords(profile_id, category, sort_order)
    `);
    await client.query(`
      CREATE TABLE IF NOT EXISTS cafe_restaurant_offer_settings (
        profile_id text PRIMARY KEY REFERENCES cafe_restaurant_profiles(id) ON DELETE CASCADE,
        enabled boolean NOT NULL DEFAULT false,
        updated_at timestamptz NOT NULL DEFAULT now()
      )
    `);
    await client.query(`
      CREATE TABLE IF NOT EXISTS cafe_restaurant_offers (
        id text PRIMARY KEY DEFAULT gen_random_uuid()::text,
        profile_id text NOT NULL REFERENCES cafe_restaurant_profiles(id) ON DELETE CASCADE,
        title text NOT NULL CHECK (length(btrim(title)) BETWEEN 1 AND 100),
        summary text NOT NULL CHECK (length(btrim(summary)) BETWEEN 1 AND 500),
        terms text NOT NULL DEFAULT '' CHECK (length(terms) <= 1000),
        status text NOT NULL DEFAULT 'DRAFT' CHECK (status IN ('DRAFT','PUBLISHED','PAUSED')),
        schedule_type text NOT NULL DEFAULT 'IMMEDIATE'
          CHECK (schedule_type IN ('IMMEDIATE','SCHEDULED','ONGOING')),
        starts_at timestamptz,
        ends_at timestamptz,
        sort_order integer NOT NULL DEFAULT 0 CHECK (sort_order >= 0),
        created_at timestamptz NOT NULL DEFAULT now(),
        updated_at timestamptz NOT NULL DEFAULT now(),
        CHECK (ends_at IS NULL OR starts_at IS NULL OR ends_at > starts_at),
        CHECK (
          (schedule_type = 'SCHEDULED' AND starts_at IS NOT NULL)
          OR (schedule_type = 'IMMEDIATE' AND starts_at IS NULL)
          OR (schedule_type = 'ONGOING' AND starts_at IS NULL AND ends_at IS NULL)
        )
      )
    `);
    await client.query(`
      CREATE UNIQUE INDEX IF NOT EXISTS cafe_restaurant_offers_profile_title_uidx
        ON cafe_restaurant_offers(profile_id, lower(title))
    `);
    await client.query(`
      CREATE INDEX IF NOT EXISTS cafe_restaurant_offers_profile_order_idx
        ON cafe_restaurant_offers(profile_id, sort_order)
    `);
    await client.query(`
      CREATE INDEX IF NOT EXISTS cafe_restaurant_offers_profile_publication_idx
        ON cafe_restaurant_offers(profile_id, status, starts_at, ends_at)
    `);
    await client.query("COMMIT");
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally {
    client.release();
  }
  process.stdout.write(`Cafe engagement schema ready in ${formatIdentity(identity)}.\n`);
} finally {
  await pool.end();
}
