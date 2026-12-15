import type { CafeMenuImportVariant } from "@workspace/db";
import { pool } from "@workspace/db";
import { MenuImportError } from "./errors";
import {
  BLOCKING_WARNINGS,
  computeItemWarnings,
  DIETS,
  IMPORT_LIMITS,
  isBlocking,
  normalizeName,
  PRESERVED_PAGE_WARNINGS,
  WARNING_LABELS,
} from "./itemRules";
import { loadJob } from "./jobService";
import { parseInrPrice } from "./priceParser";
import { getMenuImportStorage } from "./storage";

type Row = Record<string, unknown>;

function warningDto(code: string) {
  return { code, label: WARNING_LABELS[code] ?? code, blocking: BLOCKING_WARNINGS.has(code) };
}

type SourceBox = { x: number; y: number; w: number; h: number };

/** Only well-formed, in-page boxes are exposed to the viewer. */
function sourceBoxOf(evidence: unknown): SourceBox | null {
  const box = (evidence as { box?: Partial<SourceBox> | null } | null)?.box;
  if (!box) return null;
  const values = [box.x, box.y, box.w, box.h];
  if (!values.every((v) => typeof v === "number" && Number.isFinite(v) && v >= 0 && v <= 1)) return null;
  if (!(box.w! > 0 && box.h! > 0)) return null;
  return { x: box.x!, y: box.y!, w: box.w!, h: box.h! };
}

export function itemDto(row: Row) {
  const warnings = (row.warnings as string[]) ?? [];
  return {
    id: row.id as string,
    categoryId: row.category_id as string,
    name: row.name as string,
    description: (row.description as string | null) ?? null,
    diet: (row.diet as string | null) ?? null,
    allergens: (row.allergens as string[]) ?? [],
    servingSize: (row.serving_size as string | null) ?? null,
    variants: (row.variants as CafeMenuImportVariant[]) ?? [],
    warnings: warnings.map(warningDto),
    blocked: isBlocking(warnings),
    reviewStatus: row.review_status as string,
    candidates: (row.candidates as Array<{ kind: string; id: string; name: string }>) ?? [],
    matchDecision: (row.match_decision as string | null) ?? null,
    matchedItemId: (row.matched_item_id as string | null) ?? null,
    edited: row.edited as boolean,
    pageNumber: row.page_number === null || row.page_number === undefined ? null : Number(row.page_number),
    sourceText: ((row.evidence as { text?: string } | null)?.text ?? null) as string | null,
    sourceBox: sourceBoxOf(row.evidence),
    sortOrder: Number(row.sort_order),
  };
}

export async function getReview(profileId: string, jobId: string) {
  const job = await loadJob(profileId, jobId);
  if (job.status !== "READY_FOR_REVIEW") {
    throw new MenuImportError("NOT_IN_REVIEW", "This import is not ready for review.", 409);
  }
  const cats = await pool.query(
    `SELECT c.id, c.name, c.sort_order, c.excluded, c.matched_category_id, e.name AS matched_name
       FROM cafe_restaurant_menu_import_categories c
       LEFT JOIN cafe_restaurant_menu_categories e ON e.id = c.matched_category_id AND e.profile_id = c.profile_id
      WHERE c.job_id = $1 ORDER BY c.sort_order`,
    [jobId],
  );
  const items = await pool.query(
    `SELECT i.*, p.page_number FROM cafe_restaurant_menu_import_items i
       LEFT JOIN cafe_restaurant_menu_import_pages p ON p.id = i.page_id
      WHERE i.job_id = $1 ORDER BY i.category_id, i.sort_order`,
    [jobId],
  );
  const existing = await pool.query(
    `SELECT id, name FROM cafe_restaurant_menu_categories WHERE profile_id = $1 ORDER BY sort_order`,
    [profileId],
  );
  const byCategory = new Map<string, ReturnType<typeof itemDto>[]>();
  for (const row of items.rows) {
    const dto = itemDto(row);
    byCategory.set(dto.categoryId, [...(byCategory.get(dto.categoryId) ?? []), dto]);
  }
  const categories = cats.rows.map((c) => ({
    id: c.id as string,
    name: c.name as string,
    sortOrder: Number(c.sort_order),
    excluded: c.excluded as boolean,
    matchedCategoryId: (c.matched_category_id as string | null) ?? null,
    matchedCategoryName: (c.matched_name as string | null) ?? null,
    items: byCategory.get(c.id as string) ?? [],
  }));
  const pages = await pool.query(
    `SELECT p.page_number, p.status, p.route, p.width_px, p.height_px,
            (p.rendered_key IS NOT NULL) AS has_image, f.file_name
       FROM cafe_restaurant_menu_import_pages p
       JOIN cafe_restaurant_menu_import_files f ON f.id = p.file_id
      WHERE p.job_id = $1 ORDER BY p.page_number`,
    [jobId],
  );
  const all = categories.flatMap((c) => c.items.map((i) => ({ ...i, categoryExcluded: c.excluded })));
  const active = all.filter((i) => !i.categoryExcluded && i.reviewStatus !== "EXCLUDED");
  return {
    job: { id: jobId, failedPages: job.failedPages, totalPages: job.totalPages },
    categories,
    existingCategories: existing.rows.map((r) => ({ id: r.id as string, name: r.name as string })),
    summary: {
      totalItems: all.length,
      includedItems: active.length,
      blockedItems: active.filter((i) => i.blocked).length,
      confirmedItems: active.filter((i) => i.reviewStatus === "CONFIRMED").length,
      unconfirmedItems: active.filter((i) => i.reviewStatus !== "CONFIRMED").length,
    },
    pages: pages.rows.map((p) => ({
      pageNumber: Number(p.page_number),
      fileName: p.file_name as string,
      status: p.status as string,
      kind: p.route === "TEXT" || p.route === "VISION" ? (p.route as "TEXT" | "VISION") : null,
      hasImage: p.has_image === true,
      widthPx: p.width_px === null ? null : Number(p.width_px),
      heightPx: p.height_px === null ? null : Number(p.height_px),
    })),
  };
}

const SOURCE_VIEW_STATUSES = new Set(["QUEUED", "PROCESSING", "NEEDS_ATTENTION", "READY_FOR_REVIEW"]);

/**
 * Returns one whole source page for the review viewer. The job is looked up by
 * restaurant, so another restaurant's job id is "not found". Finished,
 * cancelled and expired imports have no pages left to show.
 */
export async function getSourcePageImage(profileId: string, jobId: string, pageNumber: number): Promise<Buffer> {
  const job = await loadJob(profileId, jobId);
  const gone = new MenuImportError("SOURCE_PAGE_UNAVAILABLE", "This page is not available to view.", 404);
  if (!SOURCE_VIEW_STATUSES.has(job.status)) throw gone;
  const { rows } = await pool.query<{ rendered_key: string | null }>(
    `SELECT p.rendered_key FROM cafe_restaurant_menu_import_pages p
       JOIN cafe_restaurant_menu_import_jobs j ON j.id = p.job_id
      WHERE p.job_id = $1 AND j.profile_id = $2 AND p.page_number = $3`,
    [jobId, profileId, pageNumber],
  );
  const key = rows[0]?.rendered_key;
  // Keys are always <profile>/<job>/<uuid>; refuse anything that is not this job's.
  if (!key || !key.startsWith(`${profileId}/${jobId}/`)) throw gone;
  const data = await getMenuImportStorage().get(key);
  if (!data) throw gone;
  return data;
}

export type ItemPatch = {
  name?: string;
  description?: string | null;
  diet?: string | null;
  allergens?: string[];
  servingSize?: string | null;
  categoryId?: string;
  variants?: Array<{ label: string; pricePaise?: number | null; priceText?: string | null }>;
  reviewStatus?: "PENDING" | "CONFIRMED" | "EXCLUDED";
  matchDecision?: "ADD_NEW" | "UPDATE_EXISTING" | null;
  matchedItemId?: string | null;
};

async function assertEditable(profileId: string, jobId: string) {
  const job = await loadJob(profileId, jobId);
  if (job.status !== "READY_FOR_REVIEW") {
    throw new MenuImportError("NOT_IN_REVIEW", "This import is not open for editing.", 409);
  }
}

export async function updateStagedItem(
  profileId: string,
  jobId: string,
  itemId: string,
  patch: ItemPatch,
) {
  await assertEditable(profileId, jobId);
  const { rows } = await pool.query(
    `SELECT * FROM cafe_restaurant_menu_import_items WHERE id = $1 AND job_id = $2 AND profile_id = $3`,
    [itemId, jobId, profileId],
  );
  const current = rows[0];
  if (!current) throw new MenuImportError("NOT_FOUND", "Dish not found.", 404);

  const name = patch.name !== undefined ? patch.name.trim() : (current.name as string);
  const description =
    patch.description !== undefined ? patch.description?.trim() || null : (current.description as string | null);
  const diet = patch.diet !== undefined ? patch.diet : (current.diet as string | null);
  if (diet !== null && !(DIETS as readonly string[]).includes(diet)) {
    throw new MenuImportError("INVALID_INPUT", "Choose a valid diet type.");
  }
  const allergens =
    patch.allergens !== undefined
      ? [...new Set(patch.allergens.map((a) => a.trim()).filter(Boolean))]
      : (current.allergens as string[]);
  const servingSize =
    patch.servingSize !== undefined ? patch.servingSize?.trim() || null : (current.serving_size as string | null);

  let variants = current.variants as CafeMenuImportVariant[];
  const variantsEdited = patch.variants !== undefined;
  if (patch.variants) {
    variants = patch.variants.map((v) => {
      if (typeof v.pricePaise === "number") {
        return {
          label: v.label.trim(),
          priceText: v.priceText?.trim() || null,
          pricePaise: Number.isInteger(v.pricePaise) && v.pricePaise > 0 ? v.pricePaise : null,
        };
      }
      const parsed = parseInrPrice(v.priceText);
      return {
        label: v.label.trim(),
        priceText: v.priceText?.trim() || null,
        pricePaise: parsed.ok ? parsed.pricePaise : null,
      };
    });
  }
  let categoryId = current.category_id as string;
  if (patch.categoryId && patch.categoryId !== categoryId) {
    const cat = await pool.query(
      `SELECT 1 FROM cafe_restaurant_menu_import_categories WHERE id = $1 AND job_id = $2`,
      [patch.categoryId, jobId],
    );
    if (!cat.rows[0]) throw new MenuImportError("INVALID_INPUT", "Category not found in this import.");
    categoryId = patch.categoryId;
  }

  let matchDecision = current.match_decision as string | null;
  let matchedItemId = current.matched_item_id as string | null;
  if (patch.matchDecision !== undefined) {
    matchDecision = patch.matchDecision;
    if (patch.matchDecision === "ADD_NEW") matchedItemId = null;
    if (patch.matchDecision === "UPDATE_EXISTING") {
      const target = patch.matchedItemId ?? matchedItemId;
      if (!target) throw new MenuImportError("INVALID_INPUT", "Choose which existing dish to update.");
      const exists = await pool.query(
        `SELECT 1 FROM cafe_restaurant_menu_items WHERE id = $1 AND profile_id = $2`,
        [target, profileId],
      );
      if (!exists.rows[0]) throw new MenuImportError("INVALID_INPUT", "That existing dish was not found.");
      matchedItemId = target;
    }
    if (patch.matchDecision === null) matchedItemId = null;
  }

  const candidates = (current.candidates as unknown[]) ?? [];
  const currentWarnings = (current.warnings as string[]) ?? [];
  const hadPriceReview = currentWarnings.includes("PRICE_REVIEW_REQUIRED");
  const keptExtras = currentWarnings.filter((w) =>
    (PRESERVED_PAGE_WARNINGS as readonly string[]).includes(w) &&
    !(variantsEdited && (
      w === "PRICE_NOT_IN_SOURCE" || w === "PAGE_LOW_QUALITY" ||
      w === "PRICE_ROWS_MISALIGNED" || w === "PRICE_REVIEW_REQUIRED" || w === "PRICE_REVIEWED"
    )),
  );
  if (variantsEdited && hadPriceReview) {
    keptExtras.push("PRICE_REVIEWED");
  } else if (patch.reviewStatus === "CONFIRMED" && hadPriceReview && !variantsEdited) {
    const idx = keptExtras.indexOf("PRICE_REVIEW_REQUIRED");
    if (idx >= 0) keptExtras.splice(idx, 1, "PRICE_REVIEWED");
  }
  const warnings = computeItemWarnings(
    { name, description, diet, allergens, servingSize, variants },
    { unresolvedCandidates: candidates.length > 0 && matchDecision === null, extra: keptExtras },
  );
  const edited = Boolean(current.edited) || patch.name !== undefined || patch.description !== undefined ||
    patch.diet !== undefined || patch.allergens !== undefined || patch.servingSize !== undefined ||
    patch.variants !== undefined || patch.categoryId !== undefined;

  let reviewStatus = patch.reviewStatus ?? (current.review_status as string);
  // An edit that leaves a confirmed dish flagged takes the confirmation away,
  // so a flagged dish is never left marked as approved.
  if (patch.reviewStatus === undefined && reviewStatus === "CONFIRMED" && isBlocking(warnings)) {
    reviewStatus = "PENDING";
  }
  if (reviewStatus === "CONFIRMED" && isBlocking(warnings)) {
    throw new MenuImportError("ITEM_BLOCKED", "Fix the highlighted problem before confirming this dish.", 422);
  }
  const updated = await pool.query(
    `UPDATE cafe_restaurant_menu_import_items
        SET name = $3, description = $4, diet = $5, allergens = $6, serving_size = $7,
            variants = $8::jsonb, category_id = $9, warnings = $10, review_status = $11,
            match_decision = $12, matched_item_id = $13, edited = $14, updated_at = now()
      WHERE id = $1 AND job_id = $2 RETURNING *`,
    [
      itemId, jobId, name, description, diet, allergens, servingSize, JSON.stringify(variants),
      categoryId, warnings, reviewStatus, matchDecision, matchedItemId, edited,
    ],
  );
  const page = await pool.query(
    `SELECT page_number FROM cafe_restaurant_menu_import_pages WHERE id = $1`,
    [updated.rows[0].page_id],
  );
  return itemDto({ ...updated.rows[0], page_number: page.rows[0]?.page_number ?? null });
}

export async function updateStagedCategory(
  profileId: string,
  jobId: string,
  categoryId: string,
  patch: { name?: string; excluded?: boolean; matchedCategoryId?: string | null; move?: "UP" | "DOWN" },
) {
  await assertEditable(profileId, jobId);
  const { rows } = await pool.query(
    `SELECT * FROM cafe_restaurant_menu_import_categories WHERE id = $1 AND job_id = $2`,
    [categoryId, jobId],
  );
  const current = rows[0];
  if (!current) throw new MenuImportError("NOT_FOUND", "Category not found.", 404);
  let name = current.name as string;
  if (patch.name !== undefined) {
    name = patch.name.trim();
    if (!name || name.length > IMPORT_LIMITS.categoryName) {
      throw new MenuImportError("INVALID_INPUT", `Category names must be 1–${IMPORT_LIMITS.categoryName} characters.`);
    }
  }
  let matched = current.matched_category_id as string | null;
  if (patch.matchedCategoryId !== undefined) {
    if (patch.matchedCategoryId !== null) {
      const exists = await pool.query(
        `SELECT 1 FROM cafe_restaurant_menu_categories WHERE id = $1 AND profile_id = $2`,
        [patch.matchedCategoryId, profileId],
      );
      if (!exists.rows[0]) throw new MenuImportError("INVALID_INPUT", "That category was not found.");
    }
    matched = patch.matchedCategoryId;
  } else if (patch.name !== undefined) {
    const byName = await pool.query<{ id: string; name: string }>(
      `SELECT id, name FROM cafe_restaurant_menu_categories WHERE profile_id = $1`,
      [profileId],
    );
    matched = byName.rows.find((c) => normalizeName(c.name) === normalizeName(name))?.id ?? null;
  }
  await pool.query(
    `UPDATE cafe_restaurant_menu_import_categories
        SET name = $3, excluded = $4, matched_category_id = $5, updated_at = now()
      WHERE id = $1 AND job_id = $2`,
    [categoryId, jobId, name, patch.excluded ?? (current.excluded as boolean), matched],
  );
  if (patch.move) {
    // Swap places with the neighbouring section; a no-op at either end.
    const client = await pool.connect();
    try {
      await client.query("BEGIN");
      const ordered = await client.query<{ id: string; sort_order: number }>(
        `SELECT id, sort_order FROM cafe_restaurant_menu_import_categories
          WHERE job_id = $1 ORDER BY sort_order, id FOR UPDATE`,
        [jobId],
      );
      const index = ordered.rows.findIndex((c) => c.id === categoryId);
      const other = ordered.rows[index + (patch.move === "UP" ? -1 : 1)];
      if (index >= 0 && other) {
        const ids = ordered.rows.map((c) => c.id);
        ids[index] = other.id;
        ids[index + (patch.move === "UP" ? -1 : 1)] = categoryId;
        for (let i = 0; i < ids.length; i++) {
          await client.query(
            `UPDATE cafe_restaurant_menu_import_categories SET sort_order = $2, updated_at = now() WHERE id = $1`,
            [ids[i], i],
          );
        }
      }
      await client.query("COMMIT");
    } catch (error) {
      await client.query("ROLLBACK").catch(() => undefined);
      throw error;
    } finally {
      client.release();
    }
  }
  return { id: categoryId, name, excluded: patch.excluded ?? (current.excluded as boolean), matchedCategoryId: matched };
}

/**
 * Confirms, excludes or restores a chosen set of dishes. Flagged dishes are
 * never confirmed in bulk: they are skipped and reported back.
 */
export async function bulkSetReviewStatus(
  profileId: string,
  jobId: string,
  itemIds: string[],
  status: "PENDING" | "CONFIRMED" | "EXCLUDED",
) {
  await assertEditable(profileId, jobId);
  const ids = [...new Set(itemIds)];
  const result = await pool.query(
    `UPDATE cafe_restaurant_menu_import_items
        SET review_status = $4, updated_at = now()
      WHERE job_id = $1 AND profile_id = $2 AND id = ANY($3::text[])
        AND ($4 <> 'CONFIRMED' OR NOT (warnings && $5::text[]))`,
    [jobId, profileId, ids, status, [...BLOCKING_WARNINGS]],
  );
  const updated = result.rowCount ?? 0;
  return { updated, skipped: ids.length - updated };
}

/** Bulk status change used by "Confirm all clear dishes" / "Exclude" in the wizard. */
export async function setReviewStatusForClearItems(
  profileId: string,
  jobId: string,
  status: "CONFIRMED" | "PENDING",
) {
  await assertEditable(profileId, jobId);
  const result = await pool.query(
    `UPDATE cafe_restaurant_menu_import_items
        SET review_status = $3, updated_at = now()
      WHERE job_id = $1 AND profile_id = $2 AND review_status <> 'EXCLUDED'
        AND NOT (warnings && $4::text[])`,
    [jobId, profileId, status, [...BLOCKING_WARNINGS]],
  );
  return { updated: result.rowCount ?? 0 };
}
