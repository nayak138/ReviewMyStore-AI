import { pool } from "@workspace/db";
import { logger } from "../../lib/logger";
import { getMenuImportStorage } from "./storage";

export type CleanupReason =
  | "IMPORTED"
  | "CANCELLED"
  | "FAILED"
  | "EXPIRED";

/**
 * Deletes everything private and temporary for a finished job: source files,
 * rendered pages, extracted page text and staged review rows. Only the job row,
 * usage ledger and scrubbed page/file rows remain as lightweight history.
 */
export async function cleanupMenuImportJob(
  jobId: string,
  reason: CleanupReason,
): Promise<{ deleted: number; failed: number }> {
  const storage = getMenuImportStorage();
  const keys = await pool.query<{ key: string }>(
    `SELECT storage_key AS key FROM cafe_restaurant_menu_import_files
      WHERE job_id = $1 AND storage_key IS NOT NULL
     UNION
     SELECT rendered_key FROM cafe_restaurant_menu_import_pages
      WHERE job_id = $1 AND rendered_key IS NOT NULL`,
    [jobId],
  );
  let deleted = 0;
  let failed = 0;
  for (const { key } of keys.rows) {
    try {
      await storage.delete(key);
      deleted += 1;
      await pool.query(
        `UPDATE cafe_restaurant_menu_import_files SET storage_key = NULL WHERE job_id = $1 AND storage_key = $2`,
        [jobId, key],
      );
      await pool.query(
        `UPDATE cafe_restaurant_menu_import_pages SET rendered_key = NULL WHERE job_id = $1 AND rendered_key = $2`,
        [jobId, key],
      );
    } catch (error) {
      failed += 1;
      logger.warn(
        { err: error, jobId, operation: "menu_import_cleanup" },
        "Could not delete an import temporary file; it will be retried",
      );
    }
  }
  await pool.query(
    `UPDATE cafe_restaurant_menu_import_pages SET text_layout = NULL WHERE job_id = $1`,
    [jobId],
  );
  await pool.query(`DELETE FROM cafe_restaurant_menu_import_items WHERE job_id = $1`, [jobId]);
  await pool.query(`DELETE FROM cafe_restaurant_menu_import_categories WHERE job_id = $1`, [jobId]);
  await pool.query(
    `UPDATE cafe_restaurant_menu_import_jobs
        SET cleaned_up_at = CASE WHEN $2::int = 0 THEN now() ELSE NULL END,
            cleanup_outcome = $3, updated_at = now()
      WHERE id = $1`,
    [jobId, failed, failed === 0 ? `${reason}_CLEANED` : `${reason}_CLEANUP_PARTIAL`],
  );
  return { deleted, failed };
}

/** Moves unfinished jobs past their retention window to EXPIRED and cleans them. */
export async function expireOverdueMenuImportJobs(): Promise<number> {
  const { rows } = await pool.query<{ id: string }>(
    `UPDATE cafe_restaurant_menu_import_jobs
        SET status = 'EXPIRED', stage = 'DONE', lease_token = NULL, lease_expires_at = NULL,
            failure_code = 'EXPIRED', completed_at = now(), updated_at = now()
      WHERE expires_at < now()
        AND status IN ('DRAFT','QUEUED','PROCESSING','NEEDS_ATTENTION','READY_FOR_REVIEW')
      RETURNING id`,
  );
  for (const row of rows) await cleanupMenuImportJob(row.id, "EXPIRED");
  return rows.length;
}

/** Retries cleanup for finished jobs whose temporary files could not be deleted. */
export async function retryPendingMenuImportCleanups(): Promise<number> {
  const { rows } = await pool.query<{ id: string; status: string }>(
    `SELECT id, status FROM cafe_restaurant_menu_import_jobs
      WHERE status IN ('COMPLETED','CANCELLED','FAILED','EXPIRED')
        AND cleaned_up_at IS NULL
      ORDER BY updated_at LIMIT 20`,
  );
  for (const row of rows) {
    await cleanupMenuImportJob(
      row.id,
      row.status === "COMPLETED"
        ? "IMPORTED"
        : (row.status as "CANCELLED" | "FAILED" | "EXPIRED"),
    );
  }
  return rows.length;
}
