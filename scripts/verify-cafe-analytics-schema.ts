import { pool } from "@workspace/db";
import {
  describeIdentityMismatches,
  formatIdentity,
  readDatabaseIdentity,
} from "./cafe-menu-import-identity";

const expected: Record<string, string[]> = {
  cafe_restaurant_analytics_settings: [
    "profile_id",
    "enabled",
    "retention_days",
    "enabled_intervals",
    "updated_at",
  ],
  cafe_restaurant_analytics_daily: [
    "profile_id",
    "local_date",
    "event_type",
    "dimension_key",
    "event_count",
    "updated_at",
  ],
};

const requiredIndexes = [
  "cafe_restaurant_analytics_daily_pk",
  "cafe_restaurant_analytics_daily_profile_date_idx",
  "cafe_restaurant_analytics_daily_local_date_idx",
];

try {
  const identity = await readDatabaseIdentity(pool);
  const errors = describeIdentityMismatches(identity).map((issue) => `identity: ${issue}`);
  const columns = await pool.query<{ table_name: string; column_name: string }>(
    `SELECT table_name, column_name FROM information_schema.columns
     WHERE table_schema = 'public' AND table_name = ANY($1::text[])`,
    [Object.keys(expected)],
  );
  const available = new Set(
    columns.rows.map(({ table_name, column_name }) => `${table_name}.${column_name}`),
  );
  for (const [table, names] of Object.entries(expected)) {
    for (const column of names) {
      if (!available.has(`${table}.${column}`)) {
        errors.push(`missing column ${table}.${column}`);
      }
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
    process.stderr.write(`Cafe analytics schema verification failed:\n- ${errors.join("\n- ")}\n`);
    process.exitCode = 1;
  } else {
    process.stdout.write(`Cafe analytics schema verified in ${formatIdentity(identity)}.\n`);
  }
} finally {
  await pool.end();
}
