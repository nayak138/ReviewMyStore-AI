import { createHash, randomUUID } from "node:crypto";
import { pool } from "@workspace/db";
import { logger } from "../../lib/logger";
import {
  getMenuImportAiClient,
  MenuAiCallError,
  type MenuAiResponse,
} from "./aiClient";
import { cleanupMenuImportJob } from "./cleanup";
import { getMenuImportLimits, MENU_IMPORT_TEXT_ROUTE_MIN_CHARS } from "./config";
import {
  DocumentToolError,
  extractPdfPageText,
  measureSharpness,
  MIN_PAGE_SHARPNESS,
  normalizePhoto,
  renderPdfPage,
  withTempDir,
  writeTempFile,
  type TextLine,
} from "./documentTools";
import {
  assertPlausible,
  assertRequestedPagesPresent,
  ExtractionValidationError,
  normalizePage,
  parseExtractionResponse,
} from "./extraction";
import { normalizeName } from "./itemRules";
import {
  costMicroUsdFromUsage,
  estimateMaxCostMicroUsd,
  getMenuImportModelConfig,
  type MenuImportModel,
} from "./modelConfig";
import {
  buildMenuExtractionUserPrompt,
  MENU_EXTRACTION_SYSTEM_PROMPT,
  type PromptPage,
} from "./prompts";
import {
  EXTRACTION_OUTPUT_CEILING,
  extractionOutputBudget,
  extractionTimeoutMs,
} from "./outputBudget";
import { isMenuImportSchemaReady } from "./readiness";
import { stageDuplicatesAndMatches } from "./staging";
import { getMenuImportStorage } from "./storage";
import {
  MenuImportCapError,
  releaseSpend,
  reserveSpend,
  retainSpend,
  settleSpend,
} from "./usageControls";

const CLAIM_LOCK_KEY = 7_203_002;
const TICK_MS = 3_000;
const BACKOFF_BASE_MS = 5_000;

type PageRow = {
  id: string;
  file_id: string;
  page_index: number;
  page_number: number;
  status: string;
  route: string | null;
  attempts: number;
  rendered_key: string | null;
  text_layout: string | null;
  error_code: string | null;
  content_hash: string | null;
};

type Prepared = {
  row: PageRow;
  route: "TEXT" | "VISION";
  text: { text: string; lines: TextLine[] } | null;
  imageDataUrl: string | null;
  /** Vision pages whose image is too soft to trust small print. */
  lowQuality?: boolean;
};

type JobContext = {
  jobId: string;
  profileId: string;
  token: string;
  cancel: boolean;
  lost: boolean;
  sourceCache: { fileId: string; data: Buffer } | null;
};

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/* ----------------------------- claiming -------------------------------- */

type Claimed = { id: string; profileId: string; token: string };

export async function claimNextMenuImportJob(): Promise<Claimed | null> {
  const limits = getMenuImportLimits();
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    await client.query("SELECT pg_advisory_xact_lock($1)", [CLAIM_LOCK_KEY]);
    const live = await client.query<{ n: string }>(
      `SELECT count(*)::text AS n FROM cafe_restaurant_menu_import_jobs
        WHERE status = 'PROCESSING' AND lease_expires_at > now()`,
    );
    if (Number(live.rows[0].n) >= limits.maxConcurrentJobsPlatform) {
      await client.query("ROLLBACK");
      return null;
    }
    const next = await client.query<{ id: string; profile_id: string; status: string }>(
      `SELECT id, profile_id, status FROM cafe_restaurant_menu_import_jobs
        WHERE status = 'QUEUED' OR (status = 'PROCESSING' AND lease_expires_at <= now())
        ORDER BY created_at LIMIT 1 FOR UPDATE SKIP LOCKED`,
    );
    const job = next.rows[0];
    if (!job) {
      await client.query("ROLLBACK");
      return null;
    }
    const token = randomUUID();
    const resuming = job.status === "PROCESSING";
    await client.query(
      `UPDATE cafe_restaurant_menu_import_jobs
          SET status = 'PROCESSING', stage = 'EXTRACT', lease_token = $2,
              lease_expires_at = now() + ($3 || ' seconds')::interval, last_heartbeat_at = now(),
              resume_count = resume_count + $4, resumed_at = CASE WHEN $4 = 1 THEN now() ELSE resumed_at END,
              updated_at = now()
        WHERE id = $1`,
      [job.id, token, String(limits.leaseSeconds), resuming ? 1 : 0],
    );
    if (resuming) {
      // Pages interrupted mid-attempt go back to the queue; the attempt stays counted.
      await client.query(
        `UPDATE cafe_restaurant_menu_import_pages SET status = 'PENDING', updated_at = now()
          WHERE job_id = $1 AND status = 'PROCESSING'`,
        [job.id],
      );
    }
    await client.query("COMMIT");
    return { id: job.id, profileId: job.profile_id, token };
  } catch (error) {
    await client.query("ROLLBACK").catch(() => undefined);
    throw error;
  } finally {
    client.release();
  }
}

async function heartbeat(ctx: JobContext): Promise<void> {
  const limits = getMenuImportLimits();
  const { rows } = await pool.query<{ cancel_requested: boolean }>(
    `UPDATE cafe_restaurant_menu_import_jobs
        SET lease_expires_at = now() + ($3 || ' seconds')::interval, last_heartbeat_at = now()
      WHERE id = $1 AND lease_token = $2 AND status = 'PROCESSING'
      RETURNING cancel_requested`,
    [ctx.jobId, ctx.token, String(limits.leaseSeconds)],
  );
  if (!rows[0]) ctx.lost = true;
  else if (rows[0].cancel_requested) ctx.cancel = true;
}

/* ------------------------------ run loop ------------------------------- */

export async function runClaimedMenuImportJob(claimed: Claimed): Promise<void> {
  const ctx: JobContext = {
    jobId: claimed.id,
    profileId: claimed.profileId,
    token: claimed.token,
    cancel: false,
    lost: false,
    sourceCache: null,
  };
  const limits = getMenuImportLimits();
  const timer = setInterval(
    () => void heartbeat(ctx).catch((e) => logger.warn({ err: e }, "Import heartbeat failed")),
    Math.max(1000, (limits.leaseSeconds * 1000) / 3),
  );
  try {
    await heartbeat(ctx);
    while (!ctx.lost) {
      if (ctx.cancel) {
        await finishCancel(ctx);
        return;
      }
      const batch = await nextBatch(ctx.jobId);
      if (batch.length === 0) {
        const wait = await nextRetryDelayMs(ctx.jobId);
        if (wait !== null) {
          await sleep(Math.min(wait, 5000));
          await heartbeat(ctx);
          continue;
        }
        await completeExtraction(ctx);
        return;
      }
      await processBatch(ctx, batch);
      await heartbeat(ctx);
    }
  } catch (error) {
    logger.error({ err: error, jobId: claimed.id, operation: "menu_import_job" }, "Menu import job crashed; it will resume");
    // Leave the lease to expire so another tick resumes the job truthfully as Paused → Resumed.
  } finally {
    clearInterval(timer);
  }
}

async function finishCancel(ctx: JobContext) {
  const { rowCount } = await pool.query(
    `UPDATE cafe_restaurant_menu_import_jobs
        SET status = 'CANCELLED', stage = 'DONE', lease_token = NULL, lease_expires_at = NULL,
            completed_at = now(), updated_at = now()
      WHERE id = $1 AND lease_token = $2`,
    [ctx.jobId, ctx.token],
  );
  if (rowCount) await cleanupMenuImportJob(ctx.jobId, "CANCELLED");
}

async function nextBatch(jobId: string): Promise<PageRow[]> {
  const { rows } = await pool.query<PageRow>(
    `SELECT id, file_id, page_index, page_number, status, route, attempts, rendered_key,
            text_layout, error_code, content_hash
       FROM cafe_restaurant_menu_import_pages
      WHERE job_id = $1
        AND (status = 'PENDING'
             OR (status = 'FAILED_RECOVERABLE' AND next_attempt_at IS NOT NULL AND next_attempt_at <= now()))
      ORDER BY page_number LIMIT $2`,
    [jobId, getMenuImportLimits().batchMaxPages],
  );
  if (rows.length === 0) return rows;
  // Retried pages are isolated so one bad page cannot fail its neighbours again.
  if (rows[0].attempts > 0) return [rows[0]];
  const limit = getMenuImportLimits().batchMaxPages;
  const batch: PageRow[] = [];
  for (const row of rows) {
    if (row.attempts > 0 || batch.length >= limit) break;
    batch.push(row);
  }
  return batch;
}

async function nextRetryDelayMs(jobId: string): Promise<number | null> {
  const { rows } = await pool.query<{ ms: string | null }>(
    `SELECT (EXTRACT(EPOCH FROM (min(next_attempt_at) - now())) * 1000)::text AS ms
       FROM cafe_restaurant_menu_import_pages
      WHERE job_id = $1 AND status = 'FAILED_RECOVERABLE' AND next_attempt_at IS NOT NULL
        AND attempts < $2`,
    [jobId, getMenuImportLimits().maxAttemptsPerPage],
  );
  const ms = rows[0]?.ms;
  return ms === null || ms === undefined ? null : Math.max(0, Number(ms));
}

/* ------------------------- page preparation ---------------------------- */

async function loadSource(ctx: JobContext, fileId: string): Promise<{ data: Buffer; kind: string }> {
  const { rows } = await pool.query<{ storage_key: string | null; detected_kind: string }>(
    `SELECT storage_key, detected_kind FROM cafe_restaurant_menu_import_files WHERE id = $1`,
    [fileId],
  );
  const row = rows[0];
  if (!row?.storage_key) throw new DocumentToolError("TOOL_FAILED", "The uploaded file is no longer available.");
  if (ctx.sourceCache?.fileId === fileId) return { data: ctx.sourceCache.data, kind: row.detected_kind };
  const data = await getMenuImportStorage().get(row.storage_key);
  if (!data) throw new DocumentToolError("TOOL_FAILED", "The uploaded file is no longer available.");
  ctx.sourceCache = { fileId, data };
  return { data, kind: row.detected_kind };
}

async function preparePage(ctx: JobContext, row: PageRow): Promise<Prepared> {
  const prepared = await preparePageInner(ctx, row);
  if (prepared.route === "VISION" && prepared.imageDataUrl) {
    const bytes = Buffer.from(prepared.imageDataUrl.split(",")[1] ?? "", "base64");
    prepared.lowQuality = (await measureSharpness(bytes)) < MIN_PAGE_SHARPNESS;
  }
  return prepared;
}

async function preparePageInner(ctx: JobContext, row: PageRow): Promise<Prepared> {
  const storage = getMenuImportStorage();
  if (row.route === "TEXT" && row.text_layout) {
    return { row, route: "TEXT", text: JSON.parse(row.text_layout), imageDataUrl: null };
  }
  if (row.route === "VISION" && row.rendered_key) {
    const data = await storage.get(row.rendered_key);
    if (data) {
      return { row, route: "VISION", text: null, imageDataUrl: `data:image/jpeg;base64,${data.toString("base64")}` };
    }
  }
  const source = await loadSource(ctx, row.file_id);
  let route = "VISION" as "TEXT" | "VISION";
  let textLayout: { text: string; lines: TextLine[] } | null = null;
  let rendered: { data: Buffer; width: number; height: number } | null = null;
  if (source.kind === "PDF") {
    await withTempDir(async (dir) => {
      const path = await writeTempFile(dir, "source.pdf", source.data);
      const page = await extractPdfPageText(path, row.page_index + 1);
      if (page.usable && page.text.replace(/\s/g, "").length >= MENU_IMPORT_TEXT_ROUTE_MIN_CHARS) {
        route = "TEXT";
        textLayout = { text: page.text, lines: page.lines };
        // The page is read from its text; this private render exists only so a
        // manager can check dishes against the page in review. It is never sent
        // to the AI, and a failed render must not fail the page.
        try {
          rendered = await renderPdfPage(path, row.page_index + 1);
        } catch (error) {
          logger.warn(
            { err: error, jobId: ctx.jobId, operation: "menu_import_page_preview" },
            "Could not render a text page for the review viewer",
          );
        }
      } else {
        rendered = await renderPdfPage(path, row.page_index + 1);
      }
    });
  } else {
    rendered = await normalizePhoto(source.data);
  }
  let renderedKey: string | null = null;
  let hash: string;
  let imageDataUrl: string | null = null;
  if (route === "TEXT" && textLayout) {
    hash = createHash("sha256")
      .update(normalizeName((textLayout as { text: string }).text))
      .digest("hex");
    const preview = rendered as unknown as { data: Buffer; width: number; height: number } | null;
    if (preview) {
      try {
        renderedKey = storage.newKey(ctx.profileId, ctx.jobId);
        await storage.put(renderedKey, preview.data, "image/jpeg");
        await pool.query(
          `UPDATE cafe_restaurant_menu_import_pages SET width_px = $2, height_px = $3 WHERE id = $1`,
          [row.id, preview.width, preview.height],
        );
      } catch (error) {
        renderedKey = null;
        logger.warn(
          { err: error, jobId: ctx.jobId, operation: "menu_import_page_preview" },
          "Could not store a text page preview for the review viewer",
        );
      }
    }
  } else {
    const image = rendered as unknown as { data: Buffer; width: number; height: number };
    renderedKey = storage.newKey(ctx.profileId, ctx.jobId);
    await storage.put(renderedKey, image.data, "image/jpeg");
    hash = createHash("sha256").update(image.data).digest("hex");
    imageDataUrl = `data:image/jpeg;base64,${image.data.toString("base64")}`;
    await pool.query(
      `UPDATE cafe_restaurant_menu_import_pages SET width_px = $2, height_px = $3 WHERE id = $1`,
      [row.id, image.width, image.height],
    );
  }
  await pool.query(
    `UPDATE cafe_restaurant_menu_import_pages
        SET route = $2, rendered_key = $3, text_layout = $4, has_usable_text = $5,
            content_hash = $6, updated_at = now()
      WHERE id = $1`,
    [row.id, route, renderedKey, textLayout ? JSON.stringify(textLayout) : null, route === "TEXT", hash],
  );
  return { row: { ...row, content_hash: hash }, route, text: textLayout, imageDataUrl };
}

/* ----------------------------- batch step ------------------------------ */

function pickModel(pages: PageRow[]): MenuImportModel {
  const config = getMenuImportModelConfig();
  if (!config) throw new Error("Import model is not configured.");
  const worst = Math.max(...pages.map((p) => p.attempts));
  const extractionFailure = pages.some((p) => p.error_code?.startsWith("EXTRACTION_"));
  if (config.fallback && (worst >= 2 || (worst === 1 && extractionFailure))) {
    return config.fallback;
  }
  return config.primary;
}

function backoffMs(attempts: number) {
  return BACKOFF_BASE_MS * 3 ** Math.max(0, attempts - 1);
}

async function markPagesFailed(
  ids: string[],
  code: string,
  mode: "RETRY_LATER" | "TERMINAL" | "HOLD",
) {
  const max = getMenuImportLimits().maxAttemptsPerPage;
  if (mode === "TERMINAL") {
    await pool.query(
      `UPDATE cafe_restaurant_menu_import_pages
          SET status = 'FAILED_TERMINAL', error_code = $2, next_attempt_at = NULL, updated_at = now()
        WHERE id = ANY($1::text[]) AND status <> 'COMPLETED'`,
      [ids, code],
    );
  } else if (mode === "HOLD") {
    await pool.query(
      `UPDATE cafe_restaurant_menu_import_pages
          SET status = 'FAILED_RECOVERABLE', error_code = $2, next_attempt_at = NULL, updated_at = now()
        WHERE id = ANY($1::text[]) AND status <> 'COMPLETED'`,
      [ids, code],
    );
  } else {
    await pool.query(
      `UPDATE cafe_restaurant_menu_import_pages
          SET status = CASE WHEN attempts >= $3 THEN 'FAILED_TERMINAL' ELSE 'FAILED_RECOVERABLE' END,
              error_code = $2,
              next_attempt_at = CASE WHEN attempts >= $3 THEN NULL
                                     ELSE now() + (($4::int * power(3, GREATEST(attempts - 1, 0))::int) || ' milliseconds')::interval END,
              updated_at = now()
        WHERE id = ANY($1::text[]) AND status <> 'COMPLETED'`,
      [ids, code, max, BACKOFF_BASE_MS],
    );
  }
}

async function holdRemainingForCap(jobId: string, cap: MenuImportCapError) {
  const perImport = cap.capCode === "IMPORT_SPEND_CAP";
  await pool.query(
    `UPDATE cafe_restaurant_menu_import_pages
        SET status = $3, error_code = $2, next_attempt_at = NULL, updated_at = now()
      WHERE job_id = $1 AND status IN ('PENDING','FAILED_RECOVERABLE','PROCESSING')`,
    [jobId, cap.capCode, perImport ? "FAILED_TERMINAL" : "FAILED_RECOVERABLE"],
  );
  await pool.query(
    `UPDATE cafe_restaurant_menu_import_jobs SET failure_code = $2, updated_at = now() WHERE id = $1`,
    [jobId, cap.capCode],
  );
}

export async function processBatch(ctx: JobContext, rows: PageRow[]) {
  const ids = rows.map((r) => r.id);
  // 1. Prepare pages (text extraction / rendering) before spending anything.
  const prepared: Prepared[] = [];
  for (const row of rows) {
    try {
      prepared.push(await preparePage(ctx, row));
    } catch (error) {
      const terminal = error instanceof DocumentToolError &&
        ["PDF_MALFORMED", "PDF_ENCRYPTED", "IMAGE_INVALID", "IMAGE_TOO_LARGE"].includes(error.code);
      await pool.query(
        `UPDATE cafe_restaurant_menu_import_pages SET attempts = attempts + 1 WHERE id = $1`,
        [row.id],
      );
      await markPagesFailed([row.id], error instanceof DocumentToolError ? error.code : "PREPARE_FAILED", terminal ? "TERMINAL" : "RETRY_LATER");
    }
  }
  // 2. Repeated pages are never sent to the AI twice.
  const toRun: Prepared[] = [];
  for (const page of prepared) {
    const { rows: dup } = await pool.query<{ id: string }>(
      `SELECT id FROM cafe_restaurant_menu_import_pages
        WHERE job_id = $1 AND content_hash = $2 AND page_number < $3 AND duplicate_of_page_id IS NULL
        ORDER BY page_number LIMIT 1`,
      [ctx.jobId, page.row.content_hash, page.row.page_number],
    );
    if (dup[0]) {
      await pool.query(
        `UPDATE cafe_restaurant_menu_import_pages
            SET status = 'COMPLETED', duplicate_of_page_id = $2, completed_at = now(), updated_at = now()
          WHERE id = $1 AND status <> 'COMPLETED'`,
        [page.row.id, dup[0].id],
      );
    } else {
      toRun.push(page);
    }
  }
  await refreshJobCounts(ctx.jobId);
  if (toRun.length === 0) return;

  const model = pickModel(toRun.map((p) => p.row));
  const pageIds = toRun.map((p) => p.row.id);
  const textChars = toRun.reduce((n, p) => n + (p.text?.text.length ?? 0), 0);
  const images = toRun.filter((p) => p.imageDataUrl).length;
  const maxInput = Math.ceil(textChars / 2) + images * 2200 + 2500;
  const afterTruncation = toRun.some((p) => p.row.error_code === "OUTPUT_TRUNCATED");
  const maxOutput = extractionOutputBudget({
    pageCount: toRun.length,
    primary: model.id === getMenuImportModelConfig()?.primary.id,
    afterTruncation,
  });
  const maxCost = estimateMaxCostMicroUsd(model, maxInput, maxOutput, images);

  // 3. Reserve the worst-case spend atomically before the request is sent.
  let reservationId: string;
  try {
    reservationId = await reserveSpend({
      purpose: "JOB",
      jobId: ctx.jobId,
      profileId: ctx.profileId,
      pageId: toRun[0].row.id,
      model: model.id,
      maxCostMicroUsd: maxCost,
    });
  } catch (error) {
    if (error instanceof MenuImportCapError) {
      await holdRemainingForCap(ctx.jobId, error);
      return;
    }
    throw error;
  }
  await pool.query(
    `UPDATE cafe_restaurant_menu_import_pages
        SET status = 'PROCESSING', attempts = attempts + 1, model = $2, updated_at = now()
      WHERE id = ANY($1::text[])`,
    [pageIds, model.id],
  );

  // 4. Call the model.
  const carried = await carriedCategory(ctx.jobId, toRun[0].row.page_number);
  const known = await knownCategoryNames(ctx.jobId);
  const promptPages: PromptPage[] = toRun.map((p) => ({
    pageNumber: p.row.page_number,
    text: p.text?.text,
  }));
  let response: MenuAiResponse;
  const started = Date.now();
  try {
    response = await getMenuImportAiClient().complete({
      model,
      system: MENU_EXTRACTION_SYSTEM_PROMPT,
      user: buildMenuExtractionUserPrompt({ pages: promptPages, carriedCategory: carried, knownCategories: known }),
      images: toRun.filter((p) => p.imageDataUrl).map((p) => p.imageDataUrl as string),
      maxOutputTokens: maxOutput,
      timeoutMs: extractionTimeoutMs(maxOutput),
    });
  } catch (error) {
    const call = error instanceof MenuAiCallError ? error : null;
    if (call && !call.ambiguousCharge) await releaseSpend(reservationId, call.code);
    else await retainSpend(reservationId, call?.code ?? "AI_UNKNOWN_ERROR", Date.now() - started);
    logger.warn(
      { jobId: ctx.jobId, model: model.id, code: call?.code, pages: toRun.length, operation: "menu_import_ai" },
      "Menu import AI call failed",
    );
    await markPagesFailed(pageIds, call?.code ?? "AI_UNKNOWN_ERROR", call?.kind === "TERMINAL" ? "TERMINAL" : "RETRY_LATER");
    await refreshJobCounts(ctx.jobId);
    return;
  }
  const cost =
    response.costUsd !== null
      ? Math.ceil(response.costUsd * 1_000_000)
      : costMicroUsdFromUsage(model, response.inputTokens, response.outputTokens, images);
  await settleSpend(reservationId, {
    actualMicroUsd: cost,
    inputTokens: response.inputTokens,
    outputTokens: response.outputTokens,
    latencyMs: response.latencyMs,
  });
  logger.info(
    {
      jobId: ctx.jobId, model: model.id, pages: toRun.length,
      inputTokens: response.inputTokens, outputTokens: response.outputTokens,
      costMicroUsd: cost, latencyMs: response.latencyMs, operation: "menu_import_ai",
    },
    "Menu import AI call finished",
  );

  // A reply cut short at the output limit is incomplete JSON. Dense pages are
  // retried one at a time with the largest budget; a single page that still
  // does not fit cannot be read in one piece.
  if (response.truncated) {
    const tooDense = toRun.length === 1 && maxOutput >= EXTRACTION_OUTPUT_CEILING;
    await markPagesFailed(pageIds, tooDense ? "PAGE_TOO_DENSE" : "OUTPUT_TRUNCATED", tooDense ? "TERMINAL" : "RETRY_LATER");
    await refreshJobCounts(ctx.jobId);
    return;
  }

  // 5. Validate, ground, and store.
  let parsed;
  try {
    const content = response.content.trim().replace(/^```(?:json)?\s*|\s*```$/g, "");
    parsed = parseExtractionResponse(content);
    assertRequestedPagesPresent(parsed, toRun.map((p) => p.row.page_number));
    for (const page of toRun) {
      const raw = parsed.find((p) => p.pageNumber === page.row.page_number)!;
      assertPlausible(raw, page.text);
    }
  } catch (error) {
    if (!(error instanceof ExtractionValidationError)) throw error;
    await markPagesFailed(pageIds, `EXTRACTION_${error.code}`, "RETRY_LATER");
    await refreshJobCounts(ctx.jobId);
    return;
  }
  await persistBatch(ctx, toRun, parsed, model, response, cost, carried);
}

async function carriedCategory(jobId: string, firstPageNumber: number): Promise<string | null> {
  const { rows } = await pool.query<{ name: string }>(
    `SELECT c.name FROM cafe_restaurant_menu_import_items i
       JOIN cafe_restaurant_menu_import_categories c ON c.id = i.category_id AND c.job_id = i.job_id
       JOIN cafe_restaurant_menu_import_pages p ON p.id = i.page_id
      WHERE i.job_id = $1 AND p.page_number < $2
      ORDER BY p.page_number DESC, i.sort_order DESC LIMIT 1`,
    [jobId, firstPageNumber],
  );
  return rows[0]?.name ?? null;
}

async function knownCategoryNames(jobId: string): Promise<string[]> {
  const { rows } = await pool.query<{ name: string }>(
    `SELECT name FROM cafe_restaurant_menu_import_categories WHERE job_id = $1 ORDER BY sort_order`,
    [jobId],
  );
  return rows.map((r) => r.name);
}

async function persistBatch(
  ctx: JobContext,
  pages: Prepared[],
  parsed: ReturnType<typeof parseExtractionResponse>,
  model: MenuImportModel,
  response: MenuAiResponse,
  cost: number,
  carriedStart: string | null,
) {
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    const lease = await client.query(
      `SELECT 1 FROM cafe_restaurant_menu_import_jobs
        WHERE id = $1 AND lease_token = $2 AND status = 'PROCESSING' FOR UPDATE`,
      [ctx.jobId, ctx.token],
    );
    if (!lease.rows[0]) {
      ctx.lost = true;
      await client.query("ROLLBACK");
      return;
    }
    const cats = await client.query<{ id: string; name: string; sort_order: number }>(
      `SELECT id, name, sort_order FROM cafe_restaurant_menu_import_categories WHERE job_id = $1`,
      [ctx.jobId],
    );
    const catByKey = new Map(cats.rows.map((c) => [normalizeName(c.name), c.id]));
    let nextCatSort = cats.rows.reduce((m, c) => Math.max(m, c.sort_order + 1), 0);
    const share = (n: number) => Math.floor(n / pages.length);
    let carried = carriedStart;
    for (const page of pages) {
      const raw = parsed.find((p) => p.pageNumber === page.row.page_number)!;
      const done = await client.query(
        `SELECT status FROM cafe_restaurant_menu_import_pages WHERE id = $1 FOR UPDATE`,
        [page.row.id],
      );
      if (done.rows[0]?.status === "COMPLETED") continue; // completed pages are immutable
      const drafts = normalizePage(raw, page.text, carried, page.lowQuality === true);
      const lastCat = [...raw.categories].reverse().find((c) => c.name.trim());
      if (lastCat) carried = lastCat.name.trim();
      const perCatSort = new Map<string, number>();
      for (const draft of drafts) {
        const key = normalizeName(draft.categoryName);
        let categoryId = catByKey.get(key);
        if (!categoryId) {
          const inserted = await client.query<{ id: string }>(
            `INSERT INTO cafe_restaurant_menu_import_categories
               (job_id, profile_id, name, sort_order, first_page_id)
             VALUES ($1,$2,$3,$4,$5) RETURNING id`,
            [ctx.jobId, ctx.profileId, draft.categoryName, nextCatSort++, page.row.id],
          );
          categoryId = inserted.rows[0].id;
          catByKey.set(key, categoryId);
        }
        if (!perCatSort.has(categoryId)) {
          const max = await client.query<{ n: number }>(
            `SELECT COALESCE(max(sort_order) + 1, 0) AS n FROM cafe_restaurant_menu_import_items
              WHERE job_id = $1 AND category_id = $2`,
            [ctx.jobId, categoryId],
          );
          perCatSort.set(categoryId, Number(max.rows[0].n));
        }
        const sortOrder = perCatSort.get(categoryId)!;
        perCatSort.set(categoryId, sortOrder + 1);
        await client.query(
          `INSERT INTO cafe_restaurant_menu_import_items
             (job_id, profile_id, category_id, page_id, name, description, diet, allergens, serving_size,
              variants, raw_price_text, evidence, warnings, sort_order)
           VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10::jsonb,$11,$12::jsonb,$13,$14)`,
          [
            ctx.jobId, ctx.profileId, categoryId, page.row.id, draft.name, draft.description,
            draft.diet, draft.allergens, draft.servingSize, JSON.stringify(draft.variants),
            draft.rawPriceText, JSON.stringify(draft.evidence), draft.warnings, sortOrder,
          ],
        );
      }
      await client.query(
        `UPDATE cafe_restaurant_menu_import_pages
            SET status = 'COMPLETED', error_code = NULL, next_attempt_at = NULL, model = $2,
                input_tokens = $3, output_tokens = $4, cost_micro_usd = $5,
                completed_at = now(), updated_at = now()
          WHERE id = $1`,
        [page.row.id, model.id, share(response.inputTokens), share(response.outputTokens), share(cost)],
      );
    }
    await client.query(
      `UPDATE cafe_restaurant_menu_import_jobs
          SET models_used = (SELECT array_agg(DISTINCT m) FROM unnest(models_used || $2::text) m),
              updated_at = now()
        WHERE id = $1`,
      [ctx.jobId, model.id],
    );
    await client.query("COMMIT");
  } catch (error) {
    await client.query("ROLLBACK").catch(() => undefined);
    throw error;
  } finally {
    client.release();
  }
  await refreshJobCounts(ctx.jobId);
}

async function refreshJobCounts(jobId: string) {
  await pool.query(
    `UPDATE cafe_restaurant_menu_import_jobs j
        SET completed_pages = s.completed, failed_pages = s.failed, updated_at = now()
       FROM (SELECT count(*) FILTER (WHERE status = 'COMPLETED')::int AS completed,
                    count(*) FILTER (WHERE status IN ('FAILED_RECOVERABLE','FAILED_TERMINAL'))::int AS failed
               FROM cafe_restaurant_menu_import_pages WHERE job_id = $1) s
      WHERE j.id = $1`,
    [jobId],
  );
}

/* ----------------------------- completion ------------------------------ */

async function completeExtraction(ctx: JobContext) {
  const max = getMenuImportLimits().maxAttemptsPerPage;
  await pool.query(
    `UPDATE cafe_restaurant_menu_import_pages
        SET status = 'FAILED_TERMINAL', next_attempt_at = NULL, updated_at = now()
      WHERE job_id = $1 AND status = 'FAILED_RECOVERABLE' AND attempts >= $2`,
    [ctx.jobId, max],
  );
  await refreshJobCounts(ctx.jobId);
  const { rows } = await pool.query<{ completed: string; retryable: string; lastError: string | null }>(
    `SELECT count(*) FILTER (WHERE status = 'COMPLETED')::text AS completed,
            count(*) FILTER (WHERE status = 'FAILED_RECOVERABLE')::text AS retryable,
            (array_agg(error_code ORDER BY page_number DESC) FILTER (WHERE error_code IS NOT NULL))[1] AS "lastError"
       FROM cafe_restaurant_menu_import_pages WHERE job_id = $1`,
    [ctx.jobId],
  );
  const completed = Number(rows[0].completed);
  const retryable = Number(rows[0].retryable);
  if (retryable > 0) {
    await pool.query(
      `UPDATE cafe_restaurant_menu_import_jobs
          SET status = 'NEEDS_ATTENTION', stage = 'EXTRACT', lease_token = NULL, lease_expires_at = NULL,
              failure_code = COALESCE(failure_code, $3), updated_at = now()
        WHERE id = $1 AND lease_token = $2`,
      [ctx.jobId, ctx.token, rows[0].lastError ?? "PAGES_FAILED"],
    );
    return;
  }
  if (completed === 0) {
    const { rowCount } = await pool.query(
      `UPDATE cafe_restaurant_menu_import_jobs
          SET status = 'FAILED', stage = 'DONE', lease_token = NULL, lease_expires_at = NULL,
              failure_code = COALESCE(failure_code, $3), completed_at = now(), updated_at = now()
        WHERE id = $1 AND lease_token = $2`,
      [ctx.jobId, ctx.token, rows[0].lastError ?? "NO_PAGES_READ"],
    );
    if (rowCount) await cleanupMenuImportJob(ctx.jobId, "FAILED");
    return;
  }
  await finalizeJobForReview(ctx.jobId, ctx.token);
}

/** Stages duplicate and existing-menu matches, then opens the review step. */
export async function finalizeJobForReview(jobId: string, token?: string) {
  const { rows } = await pool.query<{ profile_id: string }>(
    `SELECT profile_id FROM cafe_restaurant_menu_import_jobs WHERE id = $1`,
    [jobId],
  );
  if (!rows[0]) return;
  await stageDuplicatesAndMatches(jobId, rows[0].profile_id);
  await refreshJobCounts(jobId);
  await pool.query(
    `UPDATE cafe_restaurant_menu_import_jobs
        SET status = 'READY_FOR_REVIEW', stage = 'REVIEW', lease_token = NULL, lease_expires_at = NULL,
            updated_at = now()
      WHERE id = $1 AND status IN ('PROCESSING','NEEDS_ATTENTION')
        AND ($2::text IS NULL OR lease_token = $2)`,
    [jobId, token ?? null],
  );
}

/* ------------------------------ scheduler ------------------------------ */

const running = new Set<Promise<void>>();
let ticking = false;
let stopped = false;

async function tick() {
  if (ticking || stopped) return;
  ticking = true;
  try {
    // Production may lag the schema; stay idle (and quiet) until the tables exist.
    if (!(await isMenuImportSchemaReady())) return;
    for (let i = 0; i < 10 && !stopped; i++) {
      const claimed = await claimNextMenuImportJob();
      if (!claimed) break;
      const job = runClaimedMenuImportJob(claimed).finally(() => running.delete(job));
      running.add(job);
    }
  } catch (error) {
    logger.error({ err: error, operation: "menu_import_tick" }, "Menu import scheduler tick failed");
  } finally {
    ticking = false;
  }
}

export function startMenuImportWorker(): { stop: () => Promise<void> } {
  stopped = false;
  const timer = setInterval(() => void tick(), TICK_MS);
  timer.unref();
  void tick();
  return {
    stop: async () => {
      stopped = true;
      clearInterval(timer);
      // Leases lapse on their own, so interrupted jobs resume elsewhere.
      await Promise.race([Promise.allSettled([...running]), sleep(2000)]);
    },
  };
}

/** Test hook: process everything claimable right now, in this process. */
export async function runMenuImportWorkerOnceForTests(): Promise<void> {
  for (let i = 0; i < 20; i++) {
    const claimed = await claimNextMenuImportJob();
    if (!claimed) return;
    await runClaimedMenuImportJob(claimed);
  }
}
