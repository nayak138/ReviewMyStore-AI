import { pool } from "@workspace/db";
import {
  computeItemWarnings,
  DUPLICATE_THRESHOLD,
  nameSimilarity,
  normalizeName,
  PRESERVED_PAGE_WARNINGS,
} from "./itemRules";
import type { CafeMenuImportVariant } from "@workspace/db";

type Candidate = { kind: "EXISTING" | "STAGED"; id: string; name: string };

/**
 * Runs once extraction is complete (and again never on completed pages):
 *  - links staged categories to existing menu categories with the same name,
 *  - lists near-duplicate dishes (staged vs staged, staged vs existing menu),
 *  - never merges anything: near matches need a manager decision.
 * Exact same-name dishes inside the same matched category are pre-selected as
 * "update the existing dish" so a re-import refreshes prices instead of
 * duplicating dishes; the preview always shows them before anything changes.
 */
export async function stageDuplicatesAndMatches(jobId: string, profileId: string) {
  const existingCategories = await pool.query<{ id: string; name: string }>(
    `SELECT id, name FROM cafe_restaurant_menu_categories WHERE profile_id = $1`,
    [profileId],
  );
  const catByKey = new Map(existingCategories.rows.map((c) => [normalizeName(c.name), c.id]));
  const stagedCategories = await pool.query<{ id: string; name: string }>(
    `SELECT id, name FROM cafe_restaurant_menu_import_categories WHERE job_id = $1`,
    [jobId],
  );
  for (const cat of stagedCategories.rows) {
    const match = catByKey.get(normalizeName(cat.name)) ?? null;
    await pool.query(
      `UPDATE cafe_restaurant_menu_import_categories SET matched_category_id = $2, updated_at = now() WHERE id = $1`,
      [cat.id, match],
    );
  }
  const existingItems = await pool.query<{ id: string; name: string; category_id: string }>(
    `SELECT id, name, category_id FROM cafe_restaurant_menu_items WHERE profile_id = $1`,
    [profileId],
  );
  const staged = await pool.query<{
    id: string; name: string; category_id: string; description: string | null; diet: string | null;
    allergens: string[]; serving_size: string | null; variants: CafeMenuImportVariant[];
    warnings: string[]; matched_category_id: string | null;
  }>(
    `SELECT i.id, i.name, i.category_id, i.description, i.diet, i.allergens, i.serving_size,
            i.variants, i.warnings, c.matched_category_id
       FROM cafe_restaurant_menu_import_items i
       JOIN cafe_restaurant_menu_import_categories c ON c.id = i.category_id AND c.job_id = i.job_id
      WHERE i.job_id = $1 ORDER BY c.sort_order, i.sort_order`,
    [jobId],
  );
  for (const item of staged.rows) {
    const candidates: Candidate[] = [];
    let autoMatch: string | null = null;
    for (const existing of existingItems.rows) {
      const score = nameSimilarity(item.name, existing.name);
      if (score < DUPLICATE_THRESHOLD) continue;
      const sameCategory = item.matched_category_id === existing.category_id;
      if (score === 1 && sameCategory && !autoMatch) {
        autoMatch = existing.id;
        continue;
      }
      candidates.push({ kind: "EXISTING", id: existing.id, name: existing.name });
    }
    for (const other of staged.rows) {
      if (other.id === item.id || other.id > item.id) continue; // list each pair once, on the later dish
      if (nameSimilarity(item.name, other.name) >= DUPLICATE_THRESHOLD) {
        candidates.push({ kind: "STAGED", id: other.id, name: other.name });
      }
    }
    const warnings = computeItemWarnings(
      {
        name: item.name,
        description: item.description,
        diet: item.diet,
        allergens: item.allergens,
        servingSize: item.serving_size,
        variants: item.variants,
      },
      {
        unresolvedCandidates: candidates.length > 0,
        extra: item.warnings.filter((w) =>
          (PRESERVED_PAGE_WARNINGS as readonly string[]).includes(w),
        ),
      },
    );
    await pool.query(
      `UPDATE cafe_restaurant_menu_import_items
          SET candidates = $2::jsonb, warnings = $3, matched_item_id = $4,
              match_decision = CASE WHEN $4::text IS NOT NULL THEN 'UPDATE_EXISTING' ELSE match_decision END,
              updated_at = now()
        WHERE id = $1`,
      [item.id, JSON.stringify(candidates), warnings, autoMatch],
    );
  }
}
