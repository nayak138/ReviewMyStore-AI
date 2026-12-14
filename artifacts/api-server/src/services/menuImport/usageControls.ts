import { pool } from "@workspace/db";
import { getMenuImportLimits } from "./config";

/**
 * Atomic spend reservations for the importer. Each AI call reserves its
 * maximum possible cost before the request is sent. Totals are checked inside
 * one short transaction guarded by a transaction-level advisory lock, so
 * concurrent jobs cannot jointly exceed a cap. Ambiguous failures keep the full
 * reservation (RETAINED) because the provider may still have charged.
 */

export type CapCode =
  | "IMPORT_SPEND_CAP"
  | "RESTAURANT_DAILY_SPEND_CAP"
  | "PLATFORM_DAILY_SPEND_CAP"
  | "BENCHMARK_SPEND_CAP";

export class MenuImportCapError extends Error {
  constructor(
    readonly capCode: CapCode,
    message: string,
  ) {
    super(message);
    this.name = "MenuImportCapError";
  }
}

const LOCK_KEY = 7_203_001;
const COMMITTED = `CASE WHEN status = 'SETTLED' THEN actual_micro_usd
                        WHEN status IN ('RESERVED','RETAINED') THEN reserved_micro_usd
                        ELSE 0 END`;
const DAY_START = `date_trunc('day', now() AT TIME ZONE 'UTC') AT TIME ZONE 'UTC'`;

export type ReserveInput = {
  purpose: "JOB" | "BENCHMARK";
  jobId?: string | null;
  profileId?: string | null;
  pageId?: string | null;
  model: string;
  maxCostMicroUsd: number;
};

export async function reserveSpend(input: ReserveInput): Promise<string> {
  const limits = getMenuImportLimits();
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    await client.query("SELECT pg_advisory_xact_lock($1)", [LOCK_KEY]);
    const cost = input.maxCostMicroUsd;
    if (input.purpose === "BENCHMARK") {
      const { rows } = await client.query<{ total: string }>(
        `SELECT COALESCE(SUM(${COMMITTED}), 0)::text AS total
           FROM cafe_restaurant_menu_import_usage WHERE purpose = 'BENCHMARK'`,
      );
      if (Number(rows[0].total) + cost > limits.maxBenchmarkSpendMicroUsd) {
        throw new MenuImportCapError(
          "BENCHMARK_SPEND_CAP",
          "The live Development benchmark spend cap would be exceeded.",
        );
      }
    } else {
      if (!input.jobId || !input.profileId) {
        throw new Error("Job usage needs a job and a restaurant.");
      }
      const job = await client.query<{ total: string }>(
        `SELECT COALESCE(SUM(${COMMITTED}), 0)::text AS total
           FROM cafe_restaurant_menu_import_usage WHERE job_id = $1`,
        [input.jobId],
      );
      if (Number(job.rows[0].total) + cost > limits.maxSpendPerImportMicroUsd) {
        throw new MenuImportCapError(
          "IMPORT_SPEND_CAP",
          "This import reached its AI spend limit.",
        );
      }
      const restaurant = await client.query<{ total: string }>(
        `SELECT COALESCE(SUM(${COMMITTED}), 0)::text AS total
           FROM cafe_restaurant_menu_import_usage
          WHERE purpose = 'JOB' AND profile_id = $1 AND created_at >= ${DAY_START}`,
        [input.profileId],
      );
      if (
        Number(restaurant.rows[0].total) + cost >
        limits.maxSpendPerRestaurantDayMicroUsd
      ) {
        throw new MenuImportCapError(
          "RESTAURANT_DAILY_SPEND_CAP",
          "This restaurant reached its daily AI import spend limit.",
        );
      }
      const platform = await client.query<{ total: string }>(
        `SELECT COALESCE(SUM(${COMMITTED}), 0)::text AS total
           FROM cafe_restaurant_menu_import_usage
          WHERE purpose = 'JOB' AND created_at >= ${DAY_START}`,
      );
      if (Number(platform.rows[0].total) + cost > limits.maxSpendPlatformDayMicroUsd) {
        throw new MenuImportCapError(
          "PLATFORM_DAILY_SPEND_CAP",
          "The platform-wide daily AI import limit was reached.",
        );
      }
    }
    const inserted = await client.query<{ id: string }>(
      `INSERT INTO cafe_restaurant_menu_import_usage
         (purpose, job_id, profile_id, page_id, model, status, reserved_micro_usd)
       VALUES ($1,$2,$3,$4,$5,'RESERVED',$6) RETURNING id`,
      [
        input.purpose,
        input.jobId ?? null,
        input.profileId ?? null,
        input.pageId ?? null,
        input.model,
        cost,
      ],
    );
    await client.query("COMMIT");
    return inserted.rows[0].id;
  } catch (error) {
    await client.query("ROLLBACK").catch(() => undefined);
    throw error;
  } finally {
    client.release();
  }
}

export type SettleInput = {
  actualMicroUsd: number;
  inputTokens: number;
  outputTokens: number;
  latencyMs: number;
};

/** Replaces the reservation with the provider-reported actual usage. */
export async function settleSpend(reservationId: string, usage: SettleInput) {
  const { rows } = await pool.query<{ job_id: string | null; actual: string }>(
    `UPDATE cafe_restaurant_menu_import_usage
        SET status = 'SETTLED',
            actual_micro_usd = LEAST($2::bigint, reserved_micro_usd),
            input_tokens = $3, output_tokens = $4, latency_ms = $5, settled_at = now()
      WHERE id = $1 AND status = 'RESERVED'
      RETURNING job_id, actual_micro_usd::text AS actual`,
    [reservationId, usage.actualMicroUsd, usage.inputTokens, usage.outputTokens, usage.latencyMs],
  );
  const row = rows[0];
  if (row?.job_id) {
    await pool.query(
      `UPDATE cafe_restaurant_menu_import_jobs
          SET cost_micro_usd = cost_micro_usd + $2::bigint,
              input_tokens = input_tokens + $3, output_tokens = output_tokens + $4,
              updated_at = now()
        WHERE id = $1`,
      [row.job_id, row.actual, usage.inputTokens, usage.outputTokens],
    );
  }
}

/** Ambiguous outcome (timeout, dropped connection): keep the full reservation. */
export async function retainSpend(
  reservationId: string,
  failureCode: string,
  latencyMs: number,
) {
  const { rows } = await pool.query<{ job_id: string | null; reserved: string }>(
    `UPDATE cafe_restaurant_menu_import_usage
        SET status = 'RETAINED', failure_code = $2, latency_ms = $3, settled_at = now()
      WHERE id = $1 AND status = 'RESERVED' RETURNING job_id, reserved_micro_usd::text AS reserved`,
    [reservationId, failureCode, latencyMs],
  );
  const row = rows[0];
  if (row?.job_id) {
    await pool.query(
      `UPDATE cafe_restaurant_menu_import_jobs
          SET cost_micro_usd = cost_micro_usd + $2::bigint, updated_at = now() WHERE id = $1`,
      [row.job_id, row.reserved],
    );
  }
}

/** Only for failures that provably never reached the provider. */
export async function releaseSpend(reservationId: string, failureCode: string) {
  await pool.query(
    `UPDATE cafe_restaurant_menu_import_usage
        SET status = 'RELEASED', failure_code = $2, settled_at = now()
      WHERE id = $1 AND status = 'RESERVED'`,
    [reservationId, failureCode],
  );
}

export async function getJobCommittedSpend(jobId: string): Promise<number> {
  const { rows } = await pool.query<{ total: string }>(
    `SELECT COALESCE(SUM(${COMMITTED}), 0)::text AS total
       FROM cafe_restaurant_menu_import_usage WHERE job_id = $1`,
    [jobId],
  );
  return Number(rows[0].total);
}

export async function getRestaurantDailySpend(profileId: string): Promise<number> {
  const { rows } = await pool.query<{ total: string }>(
    `SELECT COALESCE(SUM(${COMMITTED}), 0)::text AS total
       FROM cafe_restaurant_menu_import_usage
      WHERE purpose = 'JOB' AND profile_id = $1 AND created_at >= ${DAY_START}`,
    [profileId],
  );
  return Number(rows[0].total);
}
