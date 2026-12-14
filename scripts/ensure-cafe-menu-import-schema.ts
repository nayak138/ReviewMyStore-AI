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
    "Cafe menu import schema bootstrap is development-only and cannot run in a deployed or production environment.",
  );
}
const databaseUrl = process.env.DATABASE_URL ?? "";
if (!databaseUrl) throw new Error("DATABASE_URL must be set.");
if (new URL(databaseUrl).hostname.toLowerCase().includes("neon.tech")) {
  throw new Error("Refusing to apply the Cafe menu import schema to a Neon host.");
}

const ACTIVE =
  "'DRAFT','QUEUED','PROCESSING','NEEDS_ATTENTION','READY_FOR_REVIEW'";

try {
  const identity = await assertVerifiedDevelopmentDatabase(pool);
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    await client.query(`
      CREATE TABLE IF NOT EXISTS cafe_restaurant_menu_import_jobs (
        id text PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
        profile_id text NOT NULL REFERENCES cafe_restaurant_profiles(id) ON DELETE CASCADE,
        created_by_user_id text REFERENCES users(id) ON DELETE SET NULL,
        status text NOT NULL DEFAULT 'DRAFT',
        stage text NOT NULL DEFAULT 'UPLOAD',
        total_pages integer NOT NULL DEFAULT 0,
        total_bytes bigint NOT NULL DEFAULT 0,
        completed_pages integer NOT NULL DEFAULT 0,
        failed_pages integer NOT NULL DEFAULT 0,
        lease_token text,
        lease_expires_at timestamptz,
        last_heartbeat_at timestamptz,
        resume_count integer NOT NULL DEFAULT 0,
        resumed_at timestamptz,
        cancel_requested boolean NOT NULL DEFAULT false,
        import_mode text,
        import_idempotency_key text,
        draft_fingerprint text,
        result_summary jsonb,
        cost_micro_usd bigint NOT NULL DEFAULT 0,
        input_tokens integer NOT NULL DEFAULT 0,
        output_tokens integer NOT NULL DEFAULT 0,
        models_used text[] NOT NULL DEFAULT '{}'::text[],
        failure_code text,
        expires_at timestamptz NOT NULL,
        cleaned_up_at timestamptz,
        cleanup_outcome text,
        started_at timestamptz,
        completed_at timestamptz,
        created_at timestamptz NOT NULL DEFAULT now(),
        updated_at timestamptz NOT NULL DEFAULT now(),
        CONSTRAINT cafe_menu_import_jobs_status_check CHECK (status IN ('DRAFT','QUEUED','PROCESSING','NEEDS_ATTENTION','READY_FOR_REVIEW','COMPLETED','CANCELLED','FAILED','EXPIRED'))
      )`);
    await client.query(`CREATE UNIQUE INDEX IF NOT EXISTS cafe_menu_import_jobs_profile_id_uidx ON cafe_restaurant_menu_import_jobs(profile_id, id)`);
    await client.query(`CREATE UNIQUE INDEX IF NOT EXISTS cafe_menu_import_jobs_one_active_uidx ON cafe_restaurant_menu_import_jobs(profile_id) WHERE status IN (${ACTIVE})`);
    await client.query(`CREATE UNIQUE INDEX IF NOT EXISTS cafe_menu_import_jobs_idempotency_uidx ON cafe_restaurant_menu_import_jobs(profile_id, import_idempotency_key) WHERE import_idempotency_key IS NOT NULL`);
    await client.query(`CREATE INDEX IF NOT EXISTS cafe_menu_import_jobs_profile_created_idx ON cafe_restaurant_menu_import_jobs(profile_id, created_at)`);
    await client.query(`CREATE INDEX IF NOT EXISTS cafe_menu_import_jobs_status_lease_idx ON cafe_restaurant_menu_import_jobs(status, lease_expires_at)`);
    await client.query(`CREATE INDEX IF NOT EXISTS cafe_menu_import_jobs_expires_idx ON cafe_restaurant_menu_import_jobs(expires_at)`);

    await client.query(`
      CREATE TABLE IF NOT EXISTS cafe_restaurant_menu_import_files (
        id text PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
        job_id text NOT NULL,
        profile_id text NOT NULL,
        file_name text NOT NULL,
        declared_mime_type text NOT NULL,
        detected_kind text,
        declared_size_bytes bigint NOT NULL,
        size_bytes bigint,
        storage_key text,
        status text NOT NULL DEFAULT 'PENDING',
        rejection_code text,
        page_count integer NOT NULL DEFAULT 0,
        sha256 text,
        position integer NOT NULL DEFAULT 0,
        created_at timestamptz NOT NULL DEFAULT now(),
        updated_at timestamptz NOT NULL DEFAULT now(),
        CONSTRAINT cafe_menu_import_files_status_check CHECK (status IN ('PENDING','READY','REJECTED')),
        CONSTRAINT cafe_menu_import_files_job_fk FOREIGN KEY (profile_id, job_id) REFERENCES cafe_restaurant_menu_import_jobs(profile_id, id) ON DELETE CASCADE
      )`);
    await client.query(`CREATE UNIQUE INDEX IF NOT EXISTS cafe_menu_import_files_job_id_uidx ON cafe_restaurant_menu_import_files(job_id, id)`);
    await client.query(`CREATE INDEX IF NOT EXISTS cafe_menu_import_files_job_position_idx ON cafe_restaurant_menu_import_files(job_id, position)`);

    await client.query(`
      CREATE TABLE IF NOT EXISTS cafe_restaurant_menu_import_pages (
        id text PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
        job_id text NOT NULL,
        profile_id text NOT NULL,
        file_id text NOT NULL,
        page_index integer NOT NULL,
        page_number integer NOT NULL DEFAULT 0,
        status text NOT NULL DEFAULT 'PENDING',
        route text,
        attempts integer NOT NULL DEFAULT 0,
        next_attempt_at timestamptz,
        error_code text,
        content_hash text,
        duplicate_of_page_id text,
        rendered_key text,
        width_px integer,
        height_px integer,
        text_layout text,
        has_usable_text boolean NOT NULL DEFAULT false,
        model text,
        input_tokens integer NOT NULL DEFAULT 0,
        output_tokens integer NOT NULL DEFAULT 0,
        cost_micro_usd bigint NOT NULL DEFAULT 0,
        completed_at timestamptz,
        created_at timestamptz NOT NULL DEFAULT now(),
        updated_at timestamptz NOT NULL DEFAULT now(),
        CONSTRAINT cafe_menu_import_pages_status_check CHECK (status IN ('PENDING','PROCESSING','COMPLETED','FAILED_RECOVERABLE','FAILED_TERMINAL')),
        CONSTRAINT cafe_menu_import_pages_job_fk FOREIGN KEY (profile_id, job_id) REFERENCES cafe_restaurant_menu_import_jobs(profile_id, id) ON DELETE CASCADE,
        CONSTRAINT cafe_menu_import_pages_file_fk FOREIGN KEY (job_id, file_id) REFERENCES cafe_restaurant_menu_import_files(job_id, id) ON DELETE CASCADE
      )`);
    await client.query(`CREATE UNIQUE INDEX IF NOT EXISTS cafe_menu_import_pages_job_id_uidx ON cafe_restaurant_menu_import_pages(job_id, id)`);
    await client.query(`CREATE UNIQUE INDEX IF NOT EXISTS cafe_menu_import_pages_file_index_uidx ON cafe_restaurant_menu_import_pages(file_id, page_index)`);
    await client.query(`CREATE INDEX IF NOT EXISTS cafe_menu_import_pages_job_status_idx ON cafe_restaurant_menu_import_pages(job_id, status, page_number)`);

    await client.query(`
      CREATE TABLE IF NOT EXISTS cafe_restaurant_menu_import_categories (
        id text PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
        job_id text NOT NULL,
        profile_id text NOT NULL,
        name text NOT NULL,
        sort_order integer NOT NULL DEFAULT 0,
        first_page_id text,
        excluded boolean NOT NULL DEFAULT false,
        matched_category_id text,
        created_at timestamptz NOT NULL DEFAULT now(),
        updated_at timestamptz NOT NULL DEFAULT now(),
        CONSTRAINT cafe_menu_import_categories_job_fk FOREIGN KEY (profile_id, job_id) REFERENCES cafe_restaurant_menu_import_jobs(profile_id, id) ON DELETE CASCADE
      )`);
    await client.query(`CREATE UNIQUE INDEX IF NOT EXISTS cafe_menu_import_categories_job_id_uidx ON cafe_restaurant_menu_import_categories(job_id, id)`);
    await client.query(`CREATE INDEX IF NOT EXISTS cafe_menu_import_categories_job_sort_idx ON cafe_restaurant_menu_import_categories(job_id, sort_order)`);

    await client.query(`
      CREATE TABLE IF NOT EXISTS cafe_restaurant_menu_import_items (
        id text PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
        job_id text NOT NULL,
        profile_id text NOT NULL,
        category_id text NOT NULL,
        page_id text,
        name text NOT NULL,
        description text,
        diet text,
        allergens text[] NOT NULL DEFAULT '{}'::text[],
        serving_size text,
        variants jsonb NOT NULL DEFAULT '[]'::jsonb,
        raw_price_text text,
        evidence jsonb,
        warnings text[] NOT NULL DEFAULT '{}'::text[],
        review_status text NOT NULL DEFAULT 'PENDING',
        candidates jsonb NOT NULL DEFAULT '[]'::jsonb,
        match_decision text,
        matched_item_id text,
        edited boolean NOT NULL DEFAULT false,
        sort_order integer NOT NULL DEFAULT 0,
        created_at timestamptz NOT NULL DEFAULT now(),
        updated_at timestamptz NOT NULL DEFAULT now(),
        CONSTRAINT cafe_menu_import_items_review_status_check CHECK (review_status IN ('PENDING','CONFIRMED','EXCLUDED')),
        CONSTRAINT cafe_menu_import_items_job_fk FOREIGN KEY (profile_id, job_id) REFERENCES cafe_restaurant_menu_import_jobs(profile_id, id) ON DELETE CASCADE,
        CONSTRAINT cafe_menu_import_items_category_fk FOREIGN KEY (job_id, category_id) REFERENCES cafe_restaurant_menu_import_categories(job_id, id) ON DELETE CASCADE
      )`);
    await client.query(`CREATE UNIQUE INDEX IF NOT EXISTS cafe_menu_import_items_job_id_uidx ON cafe_restaurant_menu_import_items(job_id, id)`);
    await client.query(`CREATE INDEX IF NOT EXISTS cafe_menu_import_items_job_category_sort_idx ON cafe_restaurant_menu_import_items(job_id, category_id, sort_order)`);
    await client.query(`CREATE INDEX IF NOT EXISTS cafe_menu_import_items_job_page_idx ON cafe_restaurant_menu_import_items(job_id, page_id)`);

    await client.query(`
      CREATE TABLE IF NOT EXISTS cafe_restaurant_menu_import_usage (
        id text PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
        purpose text NOT NULL DEFAULT 'JOB',
        job_id text REFERENCES cafe_restaurant_menu_import_jobs(id) ON DELETE SET NULL,
        profile_id text REFERENCES cafe_restaurant_profiles(id) ON DELETE SET NULL,
        page_id text,
        model text NOT NULL,
        status text NOT NULL DEFAULT 'RESERVED',
        reserved_micro_usd bigint NOT NULL,
        actual_micro_usd bigint NOT NULL DEFAULT 0,
        input_tokens integer NOT NULL DEFAULT 0,
        output_tokens integer NOT NULL DEFAULT 0,
        latency_ms integer,
        failure_code text,
        created_at timestamptz NOT NULL DEFAULT now(),
        settled_at timestamptz,
        CONSTRAINT cafe_menu_import_usage_status_check CHECK (status IN ('RESERVED','SETTLED','RETAINED','RELEASED')),
        CONSTRAINT cafe_menu_import_usage_purpose_check CHECK (purpose IN ('JOB','BENCHMARK'))
      )`);
    await client.query(`CREATE INDEX IF NOT EXISTS cafe_menu_import_usage_job_idx ON cafe_restaurant_menu_import_usage(job_id, status)`);
    await client.query(`CREATE INDEX IF NOT EXISTS cafe_menu_import_usage_profile_day_idx ON cafe_restaurant_menu_import_usage(profile_id, created_at)`);
    await client.query(`CREATE INDEX IF NOT EXISTS cafe_menu_import_usage_purpose_created_idx ON cafe_restaurant_menu_import_usage(purpose, created_at)`);
    await client.query("COMMIT");
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally {
    client.release();
  }
  process.stdout.write(
    `Cafe menu import schema is ready in verified Development database ${formatIdentity(identity)}.\n`,
  );
} finally {
  await pool.end();
}
