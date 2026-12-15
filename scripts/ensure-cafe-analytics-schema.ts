import { pool } from "@workspace/db";
import {
  assertVerifiedDevelopmentDatabase,
  formatIdentity,
} from "./cafe-menu-import-identity";

if (process.env.REPLIT_DEPLOYMENT === "1" || process.env.NODE_ENV === "production") {
  throw new Error("Cafe analytics schema bootstrap is Development-only.");
}
if (!process.env.DATABASE_URL) throw new Error("DATABASE_URL must be set.");

try {
  const identity = await assertVerifiedDevelopmentDatabase(pool);
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    await client.query(`
      CREATE TABLE IF NOT EXISTS cafe_restaurant_analytics_settings (
        profile_id text PRIMARY KEY REFERENCES cafe_restaurant_profiles(id) ON DELETE CASCADE,
        enabled boolean NOT NULL DEFAULT false,
        retention_days integer NOT NULL DEFAULT 365
          CHECK (retention_days BETWEEN 1 AND 365),
        enabled_intervals jsonb NOT NULL DEFAULT '[]'::jsonb
          CHECK (jsonb_typeof(enabled_intervals) = 'array'),
        updated_at timestamptz NOT NULL DEFAULT now()
      )
    `);
    await client.query(`
      CREATE TABLE IF NOT EXISTS cafe_restaurant_analytics_daily (
        profile_id text NOT NULL REFERENCES cafe_restaurant_profiles(id) ON DELETE CASCADE,
        local_date text NOT NULL
          CHECK (local_date ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$'),
        event_type text NOT NULL
          CHECK (event_type IN (
            'cafe_open',
            'feature_open',
            'menu_item_view',
            'surprise_result',
            'wifi_copy',
            'game_start',
            'game_complete',
            'review_draft_generated',
            'review_draft_copy',
            'google_review_click',
            'offer_detail_view'
          )),
        dimension_key text NOT NULL DEFAULT ''
          CHECK (dimension_key IN (
            '',
            'menu',
            'surprise_me',
            'wifi',
            'games',
            'google_reviews',
            'offers',
            'tic_tac_toe',
            'memory_match'
          )),
        event_count integer NOT NULL DEFAULT 0 CHECK (event_count >= 0),
        updated_at timestamptz NOT NULL DEFAULT now(),
        CONSTRAINT cafe_restaurant_analytics_daily_pk
          PRIMARY KEY (profile_id, local_date, event_type, dimension_key)
      )
    `);
    await client.query(`
      CREATE INDEX IF NOT EXISTS cafe_restaurant_analytics_daily_profile_date_idx
        ON cafe_restaurant_analytics_daily(profile_id, local_date)
    `);
    await client.query(`
      CREATE INDEX IF NOT EXISTS cafe_restaurant_analytics_daily_local_date_idx
        ON cafe_restaurant_analytics_daily(local_date)
    `);
    await client.query("COMMIT");
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally {
    client.release();
  }
  process.stdout.write(`Cafe analytics schema ready in ${formatIdentity(identity)}.\n`);
} finally {
  await pool.end();
}
