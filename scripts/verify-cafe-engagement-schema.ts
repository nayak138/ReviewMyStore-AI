import { pool } from "@workspace/db";
import {
  describeIdentityMismatches,
  formatIdentity,
  readDatabaseIdentity,
} from "./cafe-menu-import-identity";

const expected: Record<string, string[]> = {
  cafe_restaurant_wifi_settings: ["profile_id", "enabled", "ssid", "network_type", "password", "updated_at"],
  cafe_restaurant_game_settings: ["profile_id", "tic_tac_toe_enabled", "memory_match_enabled", "updated_at"],
  cafe_restaurant_review_settings: ["profile_id", "enabled", "campaign_id", "updated_at"],
  cafe_restaurant_review_keywords: ["id", "profile_id", "category", "label", "sort_order", "created_at", "updated_at"],
  cafe_restaurant_offer_settings: ["profile_id", "enabled", "updated_at"],
  cafe_restaurant_offers: ["id", "profile_id", "title", "summary", "terms", "status", "schedule_type", "starts_at", "ends_at", "sort_order", "created_at", "updated_at"],
};
const requiredIndexes = [
  "cafe_restaurant_review_keywords_profile_group_label_uidx",
  "cafe_restaurant_review_keywords_profile_group_order_idx",
  "cafe_restaurant_offers_profile_title_uidx",
  "cafe_restaurant_offers_profile_order_idx",
  "cafe_restaurant_offers_profile_publication_idx",
];

try {
  const identity = await readDatabaseIdentity(pool);
  const errors = describeIdentityMismatches(identity).map((issue) => `identity: ${issue}`);
  const columns = await pool.query<{ table_name: string; column_name: string }>(
    `SELECT table_name, column_name FROM information_schema.columns
     WHERE table_schema = 'public' AND table_name = ANY($1::text[])`,
    [Object.keys(expected)],
  );
  const available = new Set(columns.rows.map(({ table_name, column_name }) => `${table_name}.${column_name}`));
  for (const [table, names] of Object.entries(expected)) {
    for (const column of names) {
      if (!available.has(`${table}.${column}`)) errors.push(`missing column ${table}.${column}`);
    }
  }
  const indexes = await pool.query<{ indexname: string }>(
    `SELECT indexname FROM pg_indexes WHERE schemaname = 'public' AND indexname = ANY($1::text[])`,
    [requiredIndexes],
  );
  const availableIndexes = new Set(indexes.rows.map(({ indexname }) => indexname));
  for (const index of requiredIndexes) {
    if (!availableIndexes.has(index)) errors.push(`missing index ${index}`);
  }
  if (errors.length) {
    process.stderr.write(`Cafe engagement schema verification failed:\n- ${errors.join("\n- ")}\n`);
    process.exitCode = 1;
  } else {
    process.stdout.write(`Cafe engagement schema verified in ${formatIdentity(identity)}.\n`);
  }
} finally {
  await pool.end();
}
