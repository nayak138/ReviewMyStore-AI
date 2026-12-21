import { pool } from "@workspace/db";
import {
  describeIdentityMismatches,
  formatIdentity,
  readDatabaseIdentity,
} from "./cafe-menu-import-identity";

const expected: Record<string, string[]> = {
  cafe_restaurant_surprise_me_settings: [
    "profile_id", "enabled", "custom_preferences_enabled", "quick_requests", "min_party_size",
    "max_party_size", "min_budget_paise", "max_budget_paise", "allowed_diets",
    "meal_styles", "excluded_category_ids", "excluded_item_ids",
    "prioritize_chef_specials", "prefer_category_diversity",
    "tax_inclusive_confirmed", "version", "updated_at",
  ],
  cafe_restaurant_surprise_me_category_metadata: [
    "profile_id", "category_id", "source_fingerprint", "cuisine_tags",
    "course", "updated_by_user_id", "updated_at",
  ],
  cafe_restaurant_surprise_me_item_metadata: [
    "id", "profile_id", "item_id", "variant_id", "source_fingerprint",
    "serves_people", "serving_note", "ingredient_list_complete",
    "verified_ingredients", "verified_allergen_absence", "verified_by_user_id",
    "verified_at", "updated_at",
  ],
  cafe_restaurant_surprise_me_usage_periods: [
    "scope_key", "scope", "profile_id", "period_day", "recommendation_count",
    "reserved_nano_usd", "used_nano_usd", "updated_at",
  ],
  cafe_restaurant_surprise_me_reservations: [
    "id", "profile_id", "period_day", "tenant_scope_key", "platform_scope_key",
    "status", "reserved_nano_usd", "actual_nano_usd", "models_used",
    "input_tokens", "output_tokens", "latency_ms", "failure_code", "created_at",
    "updated_at", "expires_at",
  ],
};
const requiredIndexes = [
  "cafe_surprise_me_category_metadata_profile_category_uidx",
  "cafe_surprise_me_item_metadata_item_variant_uidx",
  "cafe_surprise_me_item_metadata_item_only_uidx",
  "cafe_surprise_me_usage_periods_profile_day_idx",
  "cafe_surprise_me_reservations_profile_day_idx",
  "cafe_surprise_me_reservations_status_created_idx",
  "cafe_surprise_me_reservations_expires_idx",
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
    `SELECT indexname FROM pg_indexes
     WHERE schemaname = 'public' AND indexname = ANY($1::text[])`,
    [requiredIndexes],
  );
  const availableIndexes = new Set(indexes.rows.map(({ indexname }) => indexname));
  for (const index of requiredIndexes) {
    if (!availableIndexes.has(index)) errors.push(`missing index ${index}`);
  }
  if (errors.length) {
    process.stderr.write(`Surprise Me schema verification failed:\n- ${errors.join("\n- ")}\n`);
    process.exitCode = 1;
  } else {
    process.stdout.write(`Surprise Me schema verified in ${formatIdentity(identity)}.\n`);
  }
} finally {
  await pool.end();
}
