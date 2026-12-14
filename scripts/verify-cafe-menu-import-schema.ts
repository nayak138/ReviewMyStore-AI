import { pool } from "@workspace/db";
import {
  describeIdentityMismatches,
  formatIdentity,
  readDatabaseIdentity,
} from "./cafe-menu-import-identity";

const errors: string[] = [];
const required: Record<string, string[]> = {
  cafe_restaurant_menu_import_jobs: [
    "id", "profile_id", "created_by_user_id", "status", "stage", "total_pages", "total_bytes",
    "completed_pages", "failed_pages", "lease_token", "lease_expires_at", "last_heartbeat_at",
    "resume_count", "resumed_at", "cancel_requested", "import_mode", "import_idempotency_key",
    "draft_fingerprint", "result_summary", "cost_micro_usd", "input_tokens", "output_tokens",
    "models_used", "failure_code", "expires_at", "cleaned_up_at", "cleanup_outcome",
    "started_at", "completed_at", "created_at", "updated_at",
  ],
  cafe_restaurant_menu_import_files: [
    "id", "job_id", "profile_id", "file_name", "declared_mime_type", "detected_kind",
    "declared_size_bytes", "size_bytes", "storage_key", "status", "rejection_code",
    "page_count", "sha256", "position", "created_at", "updated_at",
  ],
  cafe_restaurant_menu_import_pages: [
    "id", "job_id", "profile_id", "file_id", "page_index", "page_number", "status", "route",
    "attempts", "next_attempt_at", "error_code", "content_hash", "duplicate_of_page_id",
    "rendered_key", "width_px", "height_px", "text_layout", "has_usable_text", "model",
    "input_tokens", "output_tokens", "cost_micro_usd", "completed_at", "created_at", "updated_at",
  ],
  cafe_restaurant_menu_import_categories: [
    "id", "job_id", "profile_id", "name", "sort_order", "first_page_id", "excluded",
    "matched_category_id", "created_at", "updated_at",
  ],
  cafe_restaurant_menu_import_items: [
    "id", "job_id", "profile_id", "category_id", "page_id", "name", "description", "diet",
    "allergens", "serving_size", "variants", "raw_price_text", "evidence", "warnings",
    "review_status", "candidates", "match_decision", "matched_item_id", "edited",
    "sort_order", "created_at", "updated_at",
  ],
  cafe_restaurant_menu_import_usage: [
    "id", "purpose", "job_id", "profile_id", "page_id", "model", "status",
    "reserved_micro_usd", "actual_micro_usd", "input_tokens", "output_tokens",
    "latency_ms", "failure_code", "created_at", "settled_at",
  ],
};
const requiredIndexes = [
  "cafe_menu_import_jobs_profile_id_uidx",
  "cafe_menu_import_jobs_one_active_uidx",
  "cafe_menu_import_jobs_idempotency_uidx",
  "cafe_menu_import_files_job_id_uidx",
  "cafe_menu_import_pages_job_id_uidx",
  "cafe_menu_import_pages_file_index_uidx",
  "cafe_menu_import_categories_job_id_uidx",
  "cafe_menu_import_items_job_id_uidx",
  "cafe_menu_import_usage_purpose_created_idx",
];

try {
  const identity = await readDatabaseIdentity(pool);
  errors.push(...describeIdentityMismatches(identity).map((m) => `identity: ${m}`));
  const columns = await pool.query<{ t: string; c: string }>(
    `SELECT table_name t, column_name c FROM information_schema.columns
     WHERE table_schema='public' AND table_name = ANY($1::text[])`,
    [Object.keys(required)],
  );
  const have = new Set(columns.rows.map((r) => `${r.t}.${r.c}`));
  for (const [table, names] of Object.entries(required)) {
    for (const name of names) {
      if (!have.has(`${table}.${name}`)) errors.push(`missing column ${table}.${name}`);
    }
  }
  const indexes = await pool.query<{ indexname: string }>(
    `SELECT indexname FROM pg_indexes WHERE schemaname='public' AND indexname = ANY($1::text[])`,
    [requiredIndexes],
  );
  const haveIdx = new Set(indexes.rows.map((r) => r.indexname));
  for (const name of requiredIndexes) {
    if (!haveIdx.has(name)) errors.push(`missing index ${name}`);
  }
  const partial = await pool.query<{ indexdef: string }>(
    `SELECT indexdef FROM pg_indexes WHERE indexname='cafe_menu_import_jobs_one_active_uidx'`,
  );
  if (partial.rows[0] && !/UNIQUE/i.test(partial.rows[0].indexdef)) {
    errors.push("one-active-job index is not unique");
  }
  if (errors.length) {
    process.stderr.write(`Cafe menu import schema verification failed:\n- ${errors.join("\n- ")}\n`);
    process.exitCode = 1;
  } else {
    process.stdout.write(`Cafe menu import schema verified in ${formatIdentity(identity)}.\n`);
  }
} finally {
  await pool.end();
}
