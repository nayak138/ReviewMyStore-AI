import { createHash, randomUUID } from "node:crypto";
import { pool } from "@workspace/db";
import { CAFE_MENU_IMPORT_ACTIVE_STATUSES } from "@workspace/db";
import { logger } from "../../lib/logger";
import {
  describeMenuImportLimits,
  getMenuImportLimits,
  MENU_IMPORT_MAX_FILE_NAME_LENGTH,
} from "./config";
import { cleanupMenuImportJob } from "./cleanup";
import {
  DECLARED_TYPE_FOR_KIND,
  detectFileKind,
  DocumentToolError,
  inspectPdf,
  normalizePhoto,
  withTempDir,
  writeTempFile,
} from "./documentTools";
import { MenuImportError } from "./errors";
import { getMenuImportModelConfig } from "./modelConfig";
import { getMenuImportStorage } from "./storage";

const ALLOWED_MIME = new Set([
  "application/pdf",
  "image/jpeg",
  "image/png",
  "image/webp",
]);

type Row = Record<string, unknown>;

export type DisplayState =
  | "DRAFT"
  | "WAITING"
  | "PROCESSING"
  | "PAUSED"
  | "RESUMED"
  | "NEEDS_ATTENTION"
  | "READY_FOR_REVIEW"
  | "COMPLETED"
  | "CANCELLED"
  | "FAILED"
  | "EXPIRED";

const RESUMED_BANNER_MS = 2 * 60 * 1000;

/**
 * Truthful, derived job state. "Paused" means the worker's lease lapsed (for
 * example the server scaled down); the job resumes by itself on the next tick.
 */
export function deriveDisplayState(job: {
  status: string;
  leaseExpiresAt: Date | null;
  resumeCount: number;
  resumedAt: Date | null;
  startedAt: Date | null;
}): DisplayState {
  const now = Date.now();
  switch (job.status) {
    case "QUEUED":
      return job.startedAt && job.resumeCount > 0 ? "PAUSED" : "WAITING";
    case "PROCESSING": {
      const live = job.leaseExpiresAt && job.leaseExpiresAt.getTime() > now;
      if (!live) return "PAUSED";
      if (job.resumeCount > 0 && job.resumedAt && now - job.resumedAt.getTime() < RESUMED_BANNER_MS) {
        return "RESUMED";
      }
      return "PROCESSING";
    }
    default:
      return job.status as DisplayState;
  }
}

function mapJob(row: Row) {
  const job = {
    id: row.id as string,
    profileId: row.profile_id as string,
    status: row.status as string,
    stage: row.stage as string,
    totalPages: Number(row.total_pages),
    completedPages: Number(row.completed_pages),
    failedPages: Number(row.failed_pages),
    totalBytes: Number(row.total_bytes),
    resumeCount: Number(row.resume_count),
    cancelRequested: row.cancel_requested as boolean,
    importMode: (row.import_mode as string | null) ?? null,
    failureCode: (row.failure_code as string | null) ?? null,
    resultSummary: (row.result_summary as Record<string, unknown> | null) ?? null,
    expiresAt: row.expires_at as Date,
    createdAt: row.created_at as Date,
    updatedAt: row.updated_at as Date,
    completedAt: (row.completed_at as Date | null) ?? null,
    leaseExpiresAt: (row.lease_expires_at as Date | null) ?? null,
    resumedAt: (row.resumed_at as Date | null) ?? null,
    startedAt: (row.started_at as Date | null) ?? null,
  };
  return job;
}

export type MappedJob = ReturnType<typeof mapJob>;

const MS_PER_DAY = 24 * 60 * 60 * 1000;

function jobDto(job: MappedJob) {
  const limits = getMenuImportLimits();
  const msLeft = job.expiresAt.getTime() - Date.now();
  const active = (CAFE_MENU_IMPORT_ACTIVE_STATUSES as readonly string[]).includes(job.status);
  return {
    id: job.id,
    status: job.status,
    displayState: deriveDisplayState(job),
    stage: job.stage,
    totalPages: job.totalPages,
    completedPages: job.completedPages,
    failedPages: job.failedPages,
    totalBytes: job.totalBytes,
    cancelRequested: job.cancelRequested,
    importMode: job.importMode,
    failureCode: job.failureCode,
    resultSummary: job.resultSummary,
    expiresAt: job.expiresAt.toISOString(),
    expiryWarning: active && msLeft < limits.expiryWarningDays * MS_PER_DAY,
    createdAt: job.createdAt.toISOString(),
    updatedAt: job.updatedAt.toISOString(),
    completedAt: job.completedAt?.toISOString() ?? null,
  };
}

export type JobDto = ReturnType<typeof jobDto>;

export async function loadJob(profileId: string, jobId: string): Promise<MappedJob> {
  const { rows } = await pool.query(
    `SELECT * FROM cafe_restaurant_menu_import_jobs WHERE id = $1 AND profile_id = $2`,
    [jobId, profileId],
  );
  if (!rows[0]) throw new MenuImportError("NOT_FOUND", "Import not found.", 404);
  return mapJob(rows[0]);
}

async function listFiles(jobId: string) {
  const { rows } = await pool.query(
    `SELECT id, file_name, declared_mime_type, detected_kind, size_bytes, declared_size_bytes,
            status, rejection_code, page_count
       FROM cafe_restaurant_menu_import_files WHERE job_id = $1 ORDER BY position`,
    [jobId],
  );
  return rows.map((r) => ({
    id: r.id as string,
    fileName: r.file_name as string,
    mimeType: r.declared_mime_type as string,
    sizeBytes: Number(r.size_bytes ?? r.declared_size_bytes),
    status: r.status as string,
    rejectionCode: (r.rejection_code as string | null) ?? null,
    pageCount: Number(r.page_count),
  }));
}

async function listPageProblems(jobId: string) {
  const { rows } = await pool.query(
    `SELECT id, page_number, status, error_code, attempts
       FROM cafe_restaurant_menu_import_pages
      WHERE job_id = $1 AND status IN ('FAILED_RECOVERABLE','FAILED_TERMINAL')
      ORDER BY page_number`,
    [jobId],
  );
  const max = getMenuImportLimits().maxAttemptsPerPage;
  return rows.map((r) => ({
    pageNumber: Number(r.page_number),
    status: r.status as string,
    errorCode: (r.error_code as string | null) ?? null,
    canRetry: r.status === "FAILED_RECOVERABLE" && Number(r.attempts) < max,
  }));
}

type StageState = "PENDING" | "ACTIVE" | "DONE" | "ATTENTION";

/**
 * Real progress read from saved rows: how many pages were checked and read,
 * and how many categories, dishes and warnings are staged so far. Nothing here
 * is estimated or animated.
 */
async function progressSnapshot(job: MappedJob) {
  // One statement, so the page counts and the staged counts come from the
  // same database snapshot and can never disagree with each other on screen.
  const snapshot = await pool.query<{
    total: number; analysed: number; completed: number; failed: number;
    categories: number; dishes: number; warnings: number;
  }>(
    `SELECT p.total, p.analysed, p.completed, p.failed, c.categories, i.dishes, i.warnings
       FROM (SELECT count(*)::int AS total,
                    count(*) FILTER (WHERE route IS NOT NULL)::int AS analysed,
                    count(*) FILTER (WHERE status = 'COMPLETED')::int AS completed,
                    count(*) FILTER (WHERE status IN ('FAILED_RECOVERABLE','FAILED_TERMINAL'))::int AS failed
               FROM cafe_restaurant_menu_import_pages WHERE job_id = $1) p,
            (SELECT count(*)::int AS categories
               FROM cafe_restaurant_menu_import_categories WHERE job_id = $1) c,
            (SELECT count(*)::int AS dishes,
                    count(*) FILTER (WHERE cardinality(warnings) > 0)::int AS warnings
               FROM cafe_restaurant_menu_import_items WHERE job_id = $1) i`,
    [job.id],
  );
  const { total, analysed, completed, failed, categories, dishes, warnings } = snapshot.rows[0];
  const finished = job.status === "READY_FOR_REVIEW" || job.status === "COMPLETED";
  const running = job.status === "PROCESSING" || job.status === "QUEUED";
  const settled = total > 0 && completed + failed >= total;
  const attention = job.status === "NEEDS_ATTENTION" || (!finished && failed > 0 && settled);
  const state = (done: boolean, active: boolean): StageState => (done ? "DONE" : active ? "ACTIVE" : "PENDING");
  const stages: Array<{ key: string; label: string; state: StageState; donePages: number | null; totalPages: number | null }> = [
    {
      key: "DOCUMENT_ANALYSIS",
      label: "Document analysis",
      // Only a worker that is actually running counts as active; a queued import is still waiting.
      state: state(finished || (total > 0 && analysed >= total), job.status === "PROCESSING"),
      donePages: finished ? total : analysed,
      totalPages: total,
    },
    {
      key: "AI_EXTRACTION",
      label: "AI extraction",
      state: attention ? "ATTENTION" : state(finished || settled, running && analysed > 0),
      donePages: completed,
      totalPages: total,
    },
    {
      // Every page's result is checked (structure, prices, source match) as it is saved.
      key: "VALIDATION",
      label: "Validation",
      state: state(finished || (settled && !attention), !finished && completed > 0),
      donePages: completed,
      totalPages: total,
    },
    {
      key: "PREPARING_REVIEW",
      label: "Preparing review",
      state: state(finished, job.status === "PROCESSING" && settled && failed < total),
      donePages: null,
      totalPages: null,
    },
  ];
  return {
    counters: { categories, dishes, warnings },
    stages,
    // While pages are being read, the page totals shown beside the counters come from the same snapshot.
    ...(total > 0 ? { completedPages: completed, failedPages: failed } : {}),
  };
}

export async function getJobDetail(profileId: string, jobId: string) {
  const job = await loadJob(profileId, jobId);
  return {
    ...jobDto(job),
    files: await listFiles(jobId),
    pageProblems: await listPageProblems(jobId),
    ...(await progressSnapshot(job)),
  };
}

export async function getImportOverview(profileId: string) {
  const limits = getMenuImportLimits();
  const models = getMenuImportModelConfig();
  const active = await pool.query(
    `SELECT * FROM cafe_restaurant_menu_import_jobs
      WHERE profile_id = $1 AND status = ANY($2::text[]) LIMIT 1`,
    [profileId, [...CAFE_MENU_IMPORT_ACTIVE_STATUSES]],
  );
  const history = await pool.query(
    `SELECT * FROM cafe_restaurant_menu_import_jobs
      WHERE profile_id = $1 AND status NOT IN ('DRAFT','QUEUED','PROCESSING','NEEDS_ATTENTION','READY_FOR_REVIEW')
      ORDER BY created_at DESC LIMIT 10`,
    [profileId],
  );
  const today = await pool.query<{ n: string }>(
    `SELECT count(*)::text AS n FROM cafe_restaurant_menu_import_jobs
      WHERE profile_id = $1 AND created_at >= date_trunc('day', now() AT TIME ZONE 'UTC') AT TIME ZONE 'UTC'`,
    [profileId],
  );
  const jobsToday = Number(today.rows[0].n);
  return {
    available: models !== null,
    unavailableReason: models === null ? "MODEL_NOT_CONFIGURED" : null,
    limits: describeMenuImportLimits(limits),
    jobsToday,
    jobsRemainingToday: Math.max(0, limits.maxJobsPerRestaurantPerDay - jobsToday),
    activeJob: active.rows[0] ? jobDto(mapJob(active.rows[0])) : null,
    history: history.rows.map((r) => jobDto(mapJob(r))),
  };
}

export type CreateJobFileInput = {
  fileName: string;
  mimeType: string;
  sizeBytes: number;
};

function cleanFileName(name: string): string {
  const cleaned = name.replace(/[\u0000-\u001f\u007f/\\]/g, "_").trim();
  return (cleaned || "menu").slice(0, MENU_IMPORT_MAX_FILE_NAME_LENGTH);
}

export async function createImportJob(
  profileId: string,
  userId: string,
  files: CreateJobFileInput[],
) {
  const limits = getMenuImportLimits();
  if (!getMenuImportModelConfig()) {
    throw new MenuImportError(
      "IMPORT_NOT_AVAILABLE",
      "Import with AI is not available yet.",
      503,
    );
  }
  if (files.length < 1 || files.length > limits.maxPagesPerImport) {
    throw new MenuImportError(
      "INVALID_FILES",
      `Choose between 1 and ${limits.maxPagesPerImport} files.`,
    );
  }
  let total = 0;
  for (const file of files) {
    if (!ALLOWED_MIME.has(file.mimeType)) {
      throw new MenuImportError(
        "UNSUPPORTED_TYPE",
        `${cleanFileName(file.fileName)} is not a PDF, JPG, PNG or WebP file.`,
      );
    }
    if (!Number.isSafeInteger(file.sizeBytes) || file.sizeBytes < 1) {
      throw new MenuImportError("INVALID_FILES", "A file is empty.");
    }
    total += file.sizeBytes;
  }
  if (total > limits.maxBytesPerImport) {
    throw new MenuImportError(
      "SIZE_LIMIT",
      `The files together are larger than ${Math.round(limits.maxBytesPerImport / 1024 / 1024)} MB.`,
    );
  }
  const storage = getMenuImportStorage();
  const jobId = randomUUID();
  const client = await pool.connect();
  const planned: Array<{ id: string; key: string; input: CreateJobFileInput }> = [];
  try {
    await client.query("BEGIN");
    await client.query("SELECT pg_advisory_xact_lock(hashtext($1))", [`menu-import:${profileId}`]);
    const active = await client.query(
      `SELECT id FROM cafe_restaurant_menu_import_jobs
        WHERE profile_id = $1 AND status = ANY($2::text[]) LIMIT 1`,
      [profileId, [...CAFE_MENU_IMPORT_ACTIVE_STATUSES]],
    );
    if (active.rows[0]) {
      throw new MenuImportError(
        "ACTIVE_IMPORT_EXISTS",
        "This restaurant already has an import in progress.",
        409,
        { activeJobId: active.rows[0].id },
      );
    }
    const today = await client.query<{ n: string }>(
      `SELECT count(*)::text AS n FROM cafe_restaurant_menu_import_jobs
        WHERE profile_id = $1 AND created_at >= date_trunc('day', now() AT TIME ZONE 'UTC') AT TIME ZONE 'UTC'`,
      [profileId],
    );
    if (Number(today.rows[0].n) >= limits.maxJobsPerRestaurantPerDay) {
      throw new MenuImportError(
        "DAILY_JOB_LIMIT",
        `This restaurant has used its ${limits.maxJobsPerRestaurantPerDay} imports for today. Try again tomorrow (UTC).`,
        429,
      );
    }
    await client.query(
      `INSERT INTO cafe_restaurant_menu_import_jobs
         (id, profile_id, created_by_user_id, status, stage, total_bytes, expires_at)
       VALUES ($1,$2,$3,'DRAFT','UPLOAD',$4, now() + ($5 || ' days')::interval)`,
      [jobId, profileId, userId, total, String(limits.retentionDays)],
    );
    let position = 0;
    for (const input of files) {
      const id = randomUUID();
      const key = storage.newKey(profileId, jobId);
      planned.push({ id, key, input });
      await client.query(
        `INSERT INTO cafe_restaurant_menu_import_files
           (id, job_id, profile_id, file_name, declared_mime_type, declared_size_bytes, storage_key, position)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8)`,
        [id, jobId, profileId, cleanFileName(input.fileName), input.mimeType, input.sizeBytes, key, position++],
      );
    }
    await client.query("COMMIT");
  } catch (error) {
    await client.query("ROLLBACK").catch(() => undefined);
    throw error;
  } finally {
    client.release();
  }
  const uploads = [];
  for (const file of planned) {
    uploads.push({
      fileId: file.id,
      uploadUrl: await storage.signUploadUrl(file.key),
    });
  }
  return { job: await getJobDetail(profileId, jobId), uploads };
}

export async function refreshUploadUrls(profileId: string, jobId: string) {
  const job = await loadJob(profileId, jobId);
  if (job.status !== "DRAFT") {
    throw new MenuImportError("NOT_DRAFT", "Files can only be uploaded before the import starts.", 409);
  }
  const { rows } = await pool.query(
    `SELECT id, storage_key FROM cafe_restaurant_menu_import_files
      WHERE job_id = $1 AND status = 'PENDING' AND storage_key IS NOT NULL ORDER BY position`,
    [jobId],
  );
  const storage = getMenuImportStorage();
  const uploads = [];
  for (const row of rows) {
    uploads.push({
      fileId: row.id as string,
      uploadUrl: await storage.signUploadUrl(row.storage_key as string),
    });
  }
  return { uploads };
}

type FileRow = {
  id: string;
  file_name: string;
  declared_mime_type: string;
  declared_size_bytes: string;
  storage_key: string | null;
  position: number;
};

/**
 * Validates every uploaded file (real content type, page count, encryption,
 * malformed data, pixel limits, duplicates) and queues the import.
 */
export async function startImportJob(profileId: string, jobId: string) {
  const limits = getMenuImportLimits();
  const job = await loadJob(profileId, jobId);
  if (job.status !== "DRAFT") {
    throw new MenuImportError("NOT_DRAFT", "This import has already started.", 409);
  }
  const storage = getMenuImportStorage();
  const { rows: fileRows } = await pool.query<FileRow>(
    `SELECT id, file_name, declared_mime_type, declared_size_bytes::text, storage_key, position
       FROM cafe_restaurant_menu_import_files WHERE job_id = $1 ORDER BY position`,
    [jobId],
  );
  const accepted: Array<{ id: string; kind: string; size: number; sha: string; pages: number }> = [];
  const seenHashes = new Set<string>();
  let totalBytes = 0;

  const reject = async (fileId: string, code: string, key: string | null) => {
    if (key) await storage.delete(key).catch(() => undefined);
    await pool.query(
      `UPDATE cafe_restaurant_menu_import_files
          SET status = 'REJECTED', rejection_code = $2, storage_key = NULL, updated_at = now()
        WHERE id = $1`,
      [fileId, code],
    );
  };

  for (const file of fileRows) {
    const key = file.storage_key;
    if (!key) {
      await reject(file.id, "MISSING_UPLOAD", null);
      continue;
    }
    const size = await storage.size(key);
    if (size === null || size === 0) {
      await reject(file.id, "MISSING_UPLOAD", key);
      continue;
    }
    if (size > Number(file.declared_size_bytes)) {
      await reject(file.id, "SIZE_MISMATCH", key);
      continue;
    }
    totalBytes += size;
    if (totalBytes > limits.maxBytesPerImport) {
      await reject(file.id, "SIZE_LIMIT", key);
      continue;
    }
    const data = await storage.get(key);
    if (!data) {
      await reject(file.id, "MISSING_UPLOAD", key);
      continue;
    }
    const kind = detectFileKind(data);
    if (!kind) {
      await reject(file.id, "UNSUPPORTED_TYPE", key);
      continue;
    }
    if (!DECLARED_TYPE_FOR_KIND[kind].includes(file.declared_mime_type)) {
      await reject(file.id, "TYPE_MISMATCH", key);
      continue;
    }
    const sha = createHash("sha256").update(data).digest("hex");
    if (seenHashes.has(sha)) {
      await reject(file.id, "DUPLICATE_FILE", key);
      continue;
    }
    try {
      let pages = 1;
      if (kind === "PDF") {
        pages = await withTempDir(async (dir) => {
          const path = await writeTempFile(dir, "source.pdf", data);
          return (await inspectPdf(path)).pages;
        });
      } else {
        await normalizePhoto(data);
      }
      seenHashes.add(sha);
      accepted.push({ id: file.id, kind, size, sha, pages });
    } catch (error) {
      const code =
        error instanceof DocumentToolError ? error.code : "FILE_UNREADABLE";
      if (!(error instanceof DocumentToolError)) {
        logger.warn({ err: error, operation: "menu_import_validate" }, "Unexpected import validation failure");
      }
      await reject(file.id, code, key);
    }
  }

  if (accepted.length === 0) {
    throw new MenuImportError(
      "NO_USABLE_FILES",
      "None of the files could be used. Check the reasons and try again.",
      422,
      { files: await listFiles(jobId) },
    );
  }
  const totalPages = accepted.reduce((sum, f) => sum + f.pages, 0);
  if (totalPages > limits.maxPagesPerImport) {
    throw new MenuImportError(
      "PAGE_LIMIT",
      `These files have ${totalPages} pages. The limit is ${limits.maxPagesPerImport} pages per import.`,
      422,
      { totalPages, files: await listFiles(jobId) },
    );
  }

  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    const locked = await client.query(
      `SELECT status FROM cafe_restaurant_menu_import_jobs WHERE id = $1 FOR UPDATE`,
      [jobId],
    );
    if (locked.rows[0]?.status !== "DRAFT") {
      throw new MenuImportError("NOT_DRAFT", "This import has already started.", 409);
    }
    let pageNumber = 1;
    for (const file of accepted) {
      await client.query(
        `UPDATE cafe_restaurant_menu_import_files
            SET status = 'READY', detected_kind = $2, size_bytes = $3, sha256 = $4,
                page_count = $5, updated_at = now()
          WHERE id = $1`,
        [file.id, file.kind, file.size, file.sha, file.pages],
      );
      for (let index = 0; index < file.pages; index++) {
        await client.query(
          `INSERT INTO cafe_restaurant_menu_import_pages
             (job_id, profile_id, file_id, page_index, page_number)
           VALUES ($1,$2,$3,$4,$5)`,
          [jobId, profileId, file.id, index, pageNumber++],
        );
      }
    }
    await client.query(
      `UPDATE cafe_restaurant_menu_import_jobs
          SET status = 'QUEUED', stage = 'EXTRACT', total_pages = $2, total_bytes = $3,
              started_at = now(), updated_at = now()
        WHERE id = $1`,
      [jobId, totalPages, accepted.reduce((s, f) => s + f.size, 0)],
    );
    await client.query("COMMIT");
  } catch (error) {
    await client.query("ROLLBACK").catch(() => undefined);
    throw error;
  } finally {
    client.release();
  }
  return getJobDetail(profileId, jobId);
}

/** Cancels now when no worker is running it, otherwise asks the worker to stop. */
export async function cancelImportJob(profileId: string, jobId: string) {
  const job = await loadJob(profileId, jobId);
  if (!(CAFE_MENU_IMPORT_ACTIVE_STATUSES as readonly string[]).includes(job.status)) {
    return getJobDetail(profileId, jobId);
  }
  const { rows } = await pool.query(
    `UPDATE cafe_restaurant_menu_import_jobs
        SET cancel_requested = true,
            status = CASE WHEN status = 'PROCESSING' AND lease_expires_at > now() THEN status ELSE 'CANCELLED' END,
            stage = CASE WHEN status = 'PROCESSING' AND lease_expires_at > now() THEN stage ELSE 'DONE' END,
            completed_at = CASE WHEN status = 'PROCESSING' AND lease_expires_at > now() THEN completed_at ELSE now() END,
            lease_token = CASE WHEN status = 'PROCESSING' AND lease_expires_at > now() THEN lease_token ELSE NULL END,
            updated_at = now()
      WHERE id = $1 AND profile_id = $2 AND status = ANY($3::text[])
      RETURNING status`,
    [jobId, profileId, [...CAFE_MENU_IMPORT_ACTIVE_STATUSES]],
  );
  if (rows[0]?.status === "CANCELLED") await cleanupMenuImportJob(jobId, "CANCELLED");
  return getJobDetail(profileId, jobId);
}

/** Re-queues only failed pages that still have attempts left. */
export async function retryFailedPages(profileId: string, jobId: string) {
  const job = await loadJob(profileId, jobId);
  if (job.status !== "NEEDS_ATTENTION") {
    throw new MenuImportError("NOT_RETRYABLE", "There are no failed pages to retry.", 409);
  }
  const max = getMenuImportLimits().maxAttemptsPerPage;
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    const reset = await client.query(
      `UPDATE cafe_restaurant_menu_import_pages
          SET status = 'PENDING', next_attempt_at = NULL, updated_at = now()
        WHERE job_id = $1 AND status = 'FAILED_RECOVERABLE' AND attempts < $2`,
      [jobId, max],
    );
    if (reset.rowCount === 0) {
      throw new MenuImportError("NOT_RETRYABLE", "No page can be retried again.", 409);
    }
    await client.query(
      `UPDATE cafe_restaurant_menu_import_jobs
          SET status = 'QUEUED', stage = 'EXTRACT', failure_code = NULL,
              failed_pages = (SELECT count(*) FROM cafe_restaurant_menu_import_pages
                               WHERE job_id = $1 AND status IN ('FAILED_RECOVERABLE','FAILED_TERMINAL')),
              updated_at = now()
        WHERE id = $1`,
      [jobId],
    );
    await client.query("COMMIT");
  } catch (error) {
    await client.query("ROLLBACK").catch(() => undefined);
    throw error;
  } finally {
    client.release();
  }
  return getJobDetail(profileId, jobId);
}

/** Lets the manager review what was read, leaving unread pages out. */
export async function continueWithReadPages(profileId: string, jobId: string) {
  const job = await loadJob(profileId, jobId);
  if (job.status !== "NEEDS_ATTENTION") {
    throw new MenuImportError("NOT_ALLOWED", "This import is not waiting for a decision.", 409);
  }
  if (job.completedPages < 1) {
    throw new MenuImportError("NOTHING_READ", "No page was read yet, so there is nothing to review.", 409);
  }
  const { finalizeJobForReview } = await import("./worker");
  await finalizeJobForReview(jobId);
  return getJobDetail(profileId, jobId);
}

export { jobDto };
