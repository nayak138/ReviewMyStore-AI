import { createHash } from "node:crypto";
import { pool } from "@workspace/db";
import type { CafeMenuImportVariant } from "@workspace/db";
import { logger } from "../../lib/logger";
import { ObjectNotFoundError, ObjectStorageService } from "../../lib/objectStorage";
import { cleanupMenuImportJob } from "./cleanup";
import { MenuImportError } from "./errors";
import { IMPORT_LIMITS, isBlocking } from "./itemRules";
import { loadJob } from "./jobService";

export type ImportMode = "MERGE" | "REPLACE" | "SELECTED_ONLY";

type Queryable = {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  query<R extends Record<string, any> = any>(
    text: string,
    values?: unknown[],
  ): Promise<{ rows: R[]; rowCount: number | null }>;
};

type StagedCat = {
  id: string; name: string; sort_order: number; excluded: boolean; matched_category_id: string | null;
};
type StagedItem = {
  id: string; category_id: string; name: string; description: string | null; diet: string | null;
  allergens: string[]; serving_size: string | null; variants: CafeMenuImportVariant[];
  warnings: string[]; review_status: string; match_decision: string | null;
  matched_item_id: string | null; sort_order: number;
};
type ExistingItem = {
  id: string; category_id: string; name: string; image_object_path: string | null;
};

export type ImportPlan = {
  mode: ImportMode;
  included: StagedItem[];
  excludedCount: number;
  blocked: Array<{ id: string; name: string }>;
  /** Dishes this mode would import that no manager has confirmed. Always blocks. */
  unconfirmed: number;
  add: StagedItem[];
  update: Array<{ staged: StagedItem; existing: ExistingItem }>;
  categoriesToCreate: StagedCat[];
  remove: ExistingItem[];
  categoriesToRemove: Array<{ id: string; name: string }>;
  chefSpecial: { itemLinksRemoved: number; specialsRemoved: number; affectedItemNames: string[] };
  problems: string[];
  fingerprint: string;
};

async function computeFingerprint(q: Queryable, profileId: string): Promise<string> {
  const hash = createHash("sha256");
  const parts = await Promise.all([
    q.query(`SELECT id, name, sort_order, updated_at FROM cafe_restaurant_menu_categories WHERE profile_id = $1 ORDER BY id`, [profileId]),
    q.query(
      `SELECT id, category_id, name, description, diet::text, allergens, portion_label, badge, available,
              sort_order, image_object_path, updated_at
         FROM cafe_restaurant_menu_items WHERE profile_id = $1 ORDER BY id`,
      [profileId],
    ),
    q.query(
      `SELECT v.id, v.item_id, v.label, v.price_paise, v.sort_order, v.updated_at
         FROM cafe_restaurant_menu_variants v
         JOIN cafe_restaurant_menu_items i ON i.id = v.item_id WHERE i.profile_id = $1 ORDER BY v.id`,
      [profileId],
    ),
    q.query(
      `SELECT id, special_id, item_id, special_price_paise, sort_order
         FROM cafe_restaurant_chef_special_items WHERE profile_id = $1 ORDER BY id`,
      [profileId],
    ),
  ]);
  for (const result of parts) hash.update(JSON.stringify(result.rows)).update("|");
  return hash.digest("hex");
}

export async function buildImportPlan(
  q: Queryable,
  profileId: string,
  jobId: string,
  mode: ImportMode,
): Promise<ImportPlan> {
  const cats = (await q.query<StagedCat>(
    `SELECT id, name, sort_order, excluded, matched_category_id
       FROM cafe_restaurant_menu_import_categories WHERE job_id = $1 ORDER BY sort_order`,
    [jobId],
  )).rows;
  const staged = (await q.query<StagedItem>(
    `SELECT id, category_id, name, description, diet, allergens, serving_size, variants, warnings,
            review_status, match_decision, matched_item_id, sort_order
       FROM cafe_restaurant_menu_import_items WHERE job_id = $1 ORDER BY category_id, sort_order`,
    [jobId],
  )).rows;
  const existingCats = (await q.query<{ id: string; name: string }>(
    `SELECT id, name FROM cafe_restaurant_menu_categories WHERE profile_id = $1`,
    [profileId],
  )).rows;
  const existingItems = (await q.query<ExistingItem>(
    `SELECT id, category_id, name, image_object_path FROM cafe_restaurant_menu_items WHERE profile_id = $1`,
    [profileId],
  )).rows;
  const existingById = new Map(existingItems.map((i) => [i.id, i]));
  const existingCatIds = new Set(existingCats.map((c) => c.id));
  const catById = new Map(cats.map((c) => [c.id, c]));

  const problems: string[] = [];
  const included = staged.filter((item) => {
    const cat = catById.get(item.category_id);
    if (!cat || cat.excluded || item.review_status === "EXCLUDED") return false;
    if (mode === "SELECTED_ONLY") return item.review_status === "CONFIRMED";
    return true;
  });
  const blocked = included.filter((i) => isBlocking(i.warnings)).map((i) => ({ id: i.id, name: i.name }));
  if (blocked.length) {
    problems.push(`${blocked.length} dish${blocked.length === 1 ? " needs" : "es need"} a fix or must be excluded first.`);
  }
  // Every imported dish needs an explicit human confirmation, in every mode.
  // "Only the dishes I confirmed" leaves the rest out; the other modes refuse
  // to run until each remaining dish is confirmed or excluded.
  const unconfirmed = included.filter((i) => i.review_status !== "CONFIRMED").length;
  if (unconfirmed > 0) {
    problems.push(
      `${unconfirmed} dish${unconfirmed === 1 ? " is" : "es are"} not confirmed yet. Confirm or exclude ${unconfirmed === 1 ? "it" : "each one"}, or choose "Only the dishes I confirmed".`,
    );
  }
  if (included.length === 0) {
    problems.push(
      mode === "SELECTED_ONLY" ? "No dishes are confirmed yet. Confirm the dishes you want to import." : "There are no dishes to import.",
    );
  }

  const add: StagedItem[] = [];
  const update: ImportPlan["update"] = [];
  const touched = new Set<string>();
  for (const item of included) {
    const target =
      item.match_decision === "UPDATE_EXISTING" && item.matched_item_id
        ? existingById.get(item.matched_item_id)
        : undefined;
    if (target && !touched.has(target.id)) {
      touched.add(target.id);
      update.push({ staged: item, existing: target });
    } else {
      add.push(item);
    }
  }
  const usedCategories = new Map<string, StagedCat>();
  for (const item of included) usedCategories.set(item.category_id, catById.get(item.category_id)!);
  // New sections are created in the order shown in review, not in id order.
  const categoriesToCreate = [...usedCategories.values()]
    .filter((c) => !(c.matched_category_id && existingCatIds.has(c.matched_category_id)))
    .sort((x, y) => x.sort_order - y.sort_order);
  for (const cat of categoriesToCreate) {
    if (!cat.name.trim() || cat.name.trim().length > IMPORT_LIMITS.categoryName) {
      problems.push(`Category "${cat.name.slice(0, 40)}" needs a name of 1–${IMPORT_LIMITS.categoryName} characters.`);
    }
  }

  let remove: ExistingItem[] = [];
  let categoriesToRemove: ImportPlan["categoriesToRemove"] = [];
  const chefSpecial = { itemLinksRemoved: 0, specialsRemoved: 0, affectedItemNames: [] as string[] };
  if (mode === "REPLACE") {
    remove = existingItems.filter((i) => !touched.has(i.id));
    const removeIds = new Set(remove.map((i) => i.id));
    const keptCategoryIds = new Set<string>([
      ...update.map((u) => u.existing.category_id),
      ...[...usedCategories.values()].map((c) => c.matched_category_id).filter((id): id is string => !!id),
    ]);
    categoriesToRemove = existingCats.filter((c) => !keptCategoryIds.has(c.id));
    if (removeIds.size) {
      const links = (await q.query<{ id: string; special_id: string; item_id: string }>(
        `SELECT id, special_id, item_id FROM cafe_restaurant_chef_special_items WHERE profile_id = $1`,
        [profileId],
      )).rows;
      const bySpecial = new Map<string, string[]>();
      for (const link of links) bySpecial.set(link.special_id, [...(bySpecial.get(link.special_id) ?? []), link.item_id]);
      for (const [, itemIds] of bySpecial) {
        const gone = itemIds.filter((id) => removeIds.has(id));
        if (!gone.length) continue;
        chefSpecial.itemLinksRemoved += gone.length;
        if (gone.length === itemIds.length) chefSpecial.specialsRemoved += 1;
        for (const id of gone) chefSpecial.affectedItemNames.push(existingById.get(id)?.name ?? "");
      }
    }
  }

  // Merged price options may never exceed what Marathon 2 allows per dish.
  if (update.length) {
    const variantRows = (await q.query<{ item_id: string; label: string }>(
      `SELECT item_id, label FROM cafe_restaurant_menu_variants WHERE item_id = ANY($1::text[])`,
      [update.map((u) => u.existing.id)],
    )).rows;
    for (const { staged: s, existing } of update) {
      const labels = new Set(variantRows.filter((v) => v.item_id === existing.id).map((v) => v.label.toLowerCase()));
      for (const v of s.variants) labels.add(v.label.trim().toLowerCase());
      if (labels.size > IMPORT_LIMITS.variants) {
        problems.push(`"${existing.name}" would have more than ${IMPORT_LIMITS.variants} price options.`);
      }
    }
  }

  return {
    mode,
    included,
    excludedCount: staged.length - included.length,
    blocked,
    unconfirmed,
    add,
    update,
    categoriesToCreate,
    remove,
    categoriesToRemove,
    chefSpecial,
    problems,
    fingerprint: await computeFingerprint(q, profileId),
  };
}

export function planPreviewDto(plan: ImportPlan) {
  return {
    mode: plan.mode,
    fingerprint: plan.fingerprint,
    canImport: plan.problems.length === 0,
    problems: plan.problems,
    blockedItems: plan.blocked,
    unconfirmedItems: plan.unconfirmed,
    counts: {
      added: plan.add.length,
      matchedUpdated: plan.update.length,
      excluded: plan.excludedCount,
      removed: plan.remove.length,
      categoriesAdded: plan.categoriesToCreate.length,
      categoriesRemoved: plan.categoriesToRemove.length,
    },
    addedNames: plan.add.slice(0, 200).map((i) => i.name),
    updatedNames: plan.update.slice(0, 200).map((u) => u.existing.name),
    removedNames: plan.remove.slice(0, 200).map((i) => i.name),
    chefSpecialImpact: plan.chefSpecial,
    keepsPhotosAndAvailability: true,
    publishNote: "Importing changes your draft menu only. Publish it separately when you are ready.",
  };
}

export async function previewImport(profileId: string, jobId: string, mode: ImportMode) {
  const job = await loadJob(profileId, jobId);
  if (job.status !== "READY_FOR_REVIEW") {
    throw new MenuImportError("NOT_IN_REVIEW", "This import is not ready to be imported.", 409);
  }
  const plan = await buildImportPlan(pool, profileId, jobId, mode);
  return planPreviewDto(plan);
}

const LOCKED_TABLES = [
  "cafe_restaurant_chef_special_items",
  "cafe_restaurant_chef_specials",
  "cafe_restaurant_menu_categories",
  "cafe_restaurant_menu_items",
  "cafe_restaurant_menu_variants",
];

export type ImportRequest = {
  mode: ImportMode;
  idempotencyKey: string;
  fingerprint: string;
  confirmReplace: boolean;
};

const objectStorage = new ObjectStorageService();
const IMAGE_PATH_PREFIX = "/objects/uploads/";

/** Deletes a removed dish's photo only when no draft item or published revision still uses it. */
async function deleteUnreferencedImage(path: string | null) {
  if (!path?.startsWith(IMAGE_PATH_PREFIX)) return;
  const refs = await pool.query(
    `SELECT 1 FROM cafe_restaurant_menu_items WHERE image_object_path = $1
      UNION ALL SELECT 1 FROM cafe_restaurant_menu_revision_assets WHERE object_path = $1 LIMIT 1`,
    [path],
  );
  if (refs.rows[0]) return;
  try {
    const file = await objectStorage.getObjectEntityFile(path);
    await file.delete({ ignoreNotFound: true });
  } catch (error) {
    if (!(error instanceof ObjectNotFoundError)) throw error;
  }
  await pool.query(`DELETE FROM object_uploads WHERE object_path = $1`, [path]).catch(() => undefined);
}

async function applyPlan(client: Queryable, profileId: string, jobId: string, plan: ImportPlan) {
  // Categories: matched ones are reused, others appended after the current last one.
  const next = await client.query<{ n: number }>(
    `SELECT COALESCE(max(sort_order) + 1, 0) AS n FROM cafe_restaurant_menu_categories WHERE profile_id = $1`,
    [profileId],
  );
  let catSort = Number(next.rows[0].n);
  const targetCategory = new Map<string, string>();
  const allCats = (await client.query<StagedCat>(
    `SELECT id, name, sort_order, excluded, matched_category_id
       FROM cafe_restaurant_menu_import_categories WHERE job_id = $1`,
    [jobId],
  )).rows;
  for (const cat of allCats) {
    if (cat.matched_category_id) targetCategory.set(cat.id, cat.matched_category_id);
  }
  for (const cat of plan.categoriesToCreate) {
    const inserted = await client.query<{ id: string }>(
      `INSERT INTO cafe_restaurant_menu_categories (profile_id, name, sort_order)
       VALUES ($1,$2,$3) RETURNING id`,
      [profileId, cat.name.trim(), catSort++],
    );
    targetCategory.set(cat.id, inserted.rows[0].id);
  }

  for (const { staged, existing } of plan.update) {
    await client.query(
      `UPDATE cafe_restaurant_menu_items
          SET description = COALESCE($3, description),
              diet = COALESCE($4::cafe_menu_diet, diet),
              diet_verified_by_user_id = CASE
                WHEN $4::cafe_menu_diet IS NOT NULL AND $4::cafe_menu_diet IS DISTINCT FROM diet THEN NULL
                ELSE diet_verified_by_user_id
              END,
              diet_verified_at = CASE
                WHEN $4::cafe_menu_diet IS NOT NULL AND $4::cafe_menu_diet IS DISTINCT FROM diet THEN NULL
                ELSE diet_verified_at
              END,
              allergens = CASE WHEN cardinality($5::text[]) > 0
                               THEN ARRAY(SELECT DISTINCT unnest(allergens || $5::text[])) ELSE allergens END,
              portion_label = COALESCE($6, portion_label),
              updated_at = now()
        WHERE id = $1 AND profile_id = $2`,
      [existing.id, profileId, staged.description, staged.diet, staged.allergens, staged.serving_size],
    );
    const current = (await client.query<{ id: string; label: string; sort_order: number }>(
      `SELECT id, label, sort_order FROM cafe_restaurant_menu_variants WHERE item_id = $1`,
      [existing.id],
    )).rows;
    let sort = current.reduce((m, v) => Math.max(m, v.sort_order + 1), 0);
    for (const variant of staged.variants) {
      const label = variant.label.trim();
      const match = current.find((v) => v.label.toLowerCase() === label.toLowerCase());
      if (match) {
        await client.query(
          `UPDATE cafe_restaurant_menu_variants SET price_paise = $2, updated_at = now() WHERE id = $1`,
          [match.id, variant.pricePaise],
        );
      } else {
        await client.query(
          `INSERT INTO cafe_restaurant_menu_variants (item_id, label, price_paise, sort_order)
           VALUES ($1,$2,$3,$4)`,
          [existing.id, label, variant.pricePaise, sort++],
        );
      }
    }
  }

  const sortByCategory = new Map<string, number>();
  for (const item of plan.add) {
    const categoryId = targetCategory.get(item.category_id);
    if (!categoryId) throw new Error("Import category could not be resolved.");
    if (!sortByCategory.has(categoryId)) {
      const max = await client.query<{ n: number }>(
        `SELECT COALESCE(max(sort_order) + 1, 0) AS n FROM cafe_restaurant_menu_items
          WHERE profile_id = $1 AND category_id = $2`,
        [profileId, categoryId],
      );
      sortByCategory.set(categoryId, Number(max.rows[0].n));
    }
    const sortOrder = sortByCategory.get(categoryId)!;
    sortByCategory.set(categoryId, sortOrder + 1);
    const inserted = await client.query<{ id: string }>(
      `INSERT INTO cafe_restaurant_menu_items
         (profile_id, category_id, name, description, diet, allergens, portion_label, available, sort_order)
       VALUES ($1,$2,$3,$4,$5::cafe_menu_diet,$6,$7,true,$8) RETURNING id`,
      [profileId, categoryId, item.name.trim(), item.description, item.diet, item.allergens, item.serving_size, sortOrder],
    );
    let vSort = 0;
    for (const variant of item.variants) {
      await client.query(
        `INSERT INTO cafe_restaurant_menu_variants (item_id, label, price_paise, sort_order)
         VALUES ($1,$2,$3,$4)`,
        [inserted.rows[0].id, variant.label.trim(), variant.pricePaise, vSort++],
      );
    }
  }

  if (plan.mode === "REPLACE" && plan.remove.length) {
    const removeIds = plan.remove.map((i) => i.id);
    // Mirror Marathon 2's rule: a Chef's Special left without dishes is removed too.
    const links = (await client.query<{ special_id: string; item_id: string }>(
      `SELECT special_id, item_id FROM cafe_restaurant_chef_special_items WHERE profile_id = $1`,
      [profileId],
    )).rows;
    const bySpecial = new Map<string, string[]>();
    for (const link of links) bySpecial.set(link.special_id, [...(bySpecial.get(link.special_id) ?? []), link.item_id]);
    for (const [specialId, itemIds] of bySpecial) {
      const remaining = itemIds.filter((id) => !removeIds.includes(id));
      if (remaining.length === 0) {
        await client.query(`DELETE FROM cafe_restaurant_chef_specials WHERE id = $1 AND profile_id = $2`, [specialId, profileId]);
      } else if (remaining.length !== itemIds.length) {
        await client.query(
          `DELETE FROM cafe_restaurant_chef_special_items WHERE special_id = $1 AND item_id = ANY($2::text[])`,
          [specialId, removeIds],
        );
      }
    }
    await client.query(
      `DELETE FROM cafe_restaurant_menu_items WHERE profile_id = $1 AND id = ANY($2::text[])`,
      [profileId, removeIds],
    );
    if (plan.categoriesToRemove.length) {
      await client.query(
        `DELETE FROM cafe_restaurant_menu_categories c
          WHERE c.profile_id = $1 AND c.id = ANY($2::text[])
            AND NOT EXISTS (SELECT 1 FROM cafe_restaurant_menu_items i WHERE i.category_id = c.id)`,
        [profileId, plan.categoriesToRemove.map((c) => c.id)],
      );
    }
  }
}

function summaryOf(plan: ImportPlan) {
  return {
    mode: plan.mode,
    added: plan.add.length,
    matchedUpdated: plan.update.length,
    excluded: plan.excludedCount,
    removed: plan.remove.length,
    categoriesAdded: plan.categoriesToCreate.length,
    categoriesRemoved: plan.categoriesToRemove.length,
    chefSpecialItemLinksRemoved: plan.chefSpecial.itemLinksRemoved,
    chefSpecialsRemoved: plan.chefSpecial.specialsRemoved,
  };
}

/**
 * Applies the reviewed import in one short transaction. Share-row-exclusive
 * locks on the menu tables (always in the same order) stop Marathon 2 edits
 * from interleaving, and the draft fingerprint is re-checked under the locks.
 */
export async function commitImport(profileId: string, jobId: string, request: ImportRequest) {
  if (request.mode === "REPLACE" && !request.confirmReplace) {
    throw new MenuImportError("REPLACE_NOT_CONFIRMED", "Confirm that you want to replace the current draft menu.", 400);
  }
  const job = await loadJob(profileId, jobId);
  if (job.status === "COMPLETED") {
    const same = await pool.query(
      `SELECT 1 FROM cafe_restaurant_menu_import_jobs WHERE id = $1 AND import_idempotency_key = $2`,
      [jobId, request.idempotencyKey],
    );
    if (same.rows[0]) return { alreadyApplied: true, summary: job.resultSummary };
    throw new MenuImportError("ALREADY_IMPORTED", "This import was already applied.", 409);
  }
  if (job.status !== "READY_FOR_REVIEW") {
    throw new MenuImportError("NOT_IN_REVIEW", "This import is not ready to be imported.", 409);
  }

  let removedImages: Array<string | null> = [];
  let summary: Record<string, unknown> | null = null;
  for (let attempt = 0; attempt < 2; attempt++) {
    const client = await pool.connect();
    try {
      await client.query("BEGIN");
      await client.query("SET LOCAL lock_timeout = '10s'");
      await client.query(`LOCK TABLE ${LOCKED_TABLES.join(", ")} IN SHARE ROW EXCLUSIVE MODE`);
      const locked = await client.query(
        `SELECT status FROM cafe_restaurant_menu_import_jobs WHERE id = $1 AND profile_id = $2 FOR UPDATE`,
        [jobId, profileId],
      );
      if (locked.rows[0]?.status !== "READY_FOR_REVIEW") {
        throw new MenuImportError("NOT_IN_REVIEW", "This import is not ready to be imported.", 409);
      }
      const plan = await buildImportPlan(client, profileId, jobId, request.mode);
      if (plan.fingerprint !== request.fingerprint) {
        throw new MenuImportError(
          "MENU_CHANGED",
          "The draft menu changed since the preview. Review the preview again before importing.",
          409,
        );
      }
      if (plan.problems.length) {
        throw new MenuImportError("IMPORT_BLOCKED", plan.problems[0], 422, { problems: plan.problems });
      }
      await applyPlan(client, profileId, jobId, plan);
      summary = summaryOf(plan);
      removedImages = plan.remove.map((i) => i.image_object_path);
      await client.query(
        `UPDATE cafe_restaurant_menu_import_jobs
            SET status = 'COMPLETED', stage = 'DONE', import_mode = $2, import_idempotency_key = $3,
                draft_fingerprint = $4, result_summary = $5::jsonb, completed_at = now(), updated_at = now()
          WHERE id = $1`,
        [jobId, request.mode, request.idempotencyKey, plan.fingerprint, JSON.stringify(summary)],
      );
      await client.query("COMMIT");
      break;
    } catch (error) {
      await client.query("ROLLBACK").catch(() => undefined);
      const code = (error as { code?: string }).code;
      if (code === "23505" && /idempotency/.test((error as { constraint?: string }).constraint ?? "")) {
        throw new MenuImportError("IDEMPOTENCY_KEY_REUSED", "That import request key was already used.", 409);
      }
      if ((code === "40P01" || code === "55P03") && attempt === 0) continue;
      if (code === "40P01" || code === "55P03") {
        throw new MenuImportError("MENU_BUSY", "The menu is being edited right now. Try again in a moment.", 409);
      }
      throw error;
    } finally {
      client.release();
    }
  }
  for (const path of removedImages) {
    await deleteUnreferencedImage(path).catch((error) =>
      logger.warn({ err: error, operation: "menu_import_image_cleanup" }, "Could not remove a replaced dish photo"),
    );
  }
  await cleanupMenuImportJob(jobId, "IMPORTED");
  return { alreadyApplied: false, summary };
}
