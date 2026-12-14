/**
 * Output-token budgets for extraction calls. The strict JSON reply costs about
 * 150 tokens per dish, so a dense real menu page (150+ dishes) needs far more
 * than a short one. The budget only caps a reply; spend is settled on the
 * tokens actually used.
 */

/** Largest reply we ask for in one call (about 200 dishes). */
export const EXTRACTION_OUTPUT_CEILING = 32_000;

/**
 * The primary model is cheap enough to always reserve the ceiling. The
 * fallback model keeps a smaller budget, so its worst-case reservation does
 * not eat the per-import allowance, unless a reply was already cut short.
 */
export function extractionOutputBudget(input: {
  pageCount: number;
  primary: boolean;
  afterTruncation: boolean;
}): number {
  if (input.primary || input.afterTruncation) return EXTRACTION_OUTPUT_CEILING;
  return Math.min(EXTRACTION_OUTPUT_CEILING, Math.max(8192, 2500 * input.pageCount));
}

/** Long replies need longer than the standard two minutes. */
export function extractionTimeoutMs(maxOutputTokens: number): number {
  return maxOutputTokens > 16_000 ? 300_000 : 120_000;
}
