/**
 * Import-only model selection. Model IDs are never guessed: they come from the
 * verified benchmark (see the Marathon 3 benchmark report) or from explicit
 * environment overrides. Review AI settings are untouched.
 */
export type MenuImportModel = {
  id: string;
  /** USD per one million tokens, from the OpenRouter catalogue entry. */
  inputUsdPerMillion: number;
  outputUsdPerMillion: number;
  /** Cost of one image input in USD when the catalogue lists one. */
  imageUsdEach: number;
};

export type MenuImportModelConfig = {
  primary: MenuImportModel;
  fallback: MenuImportModel | null;
};

export type MenuImportRetryState = {
  attempts: number;
  errorCode?: string | null;
};

let override: MenuImportModelConfig | null | undefined;

export function setMenuImportModelConfigForTests(config: MenuImportModelConfig | null | undefined) {
  override = config;
}

function fromEnv(prefix: string): MenuImportModel | null {
  const id = process.env[`${prefix}_ID`];
  if (!id) return null;
  const input = Number(process.env[`${prefix}_INPUT_USD_PER_MILLION`]);
  const output = Number(process.env[`${prefix}_OUTPUT_USD_PER_MILLION`]);
  if (!Number.isFinite(input) || !Number.isFinite(output) || input < 0 || output < 0) {
    return null;
  }
  const image = Number(process.env[`${prefix}_IMAGE_USD_EACH`] ?? 0);
  return {
    id,
    inputUsdPerMillion: input,
    outputUsdPerMillion: output,
    imageUsdEach: Number.isFinite(image) && image >= 0 ? image : 0,
  };
}

/**
 * Chosen from the live Development benchmark (self-made labelled samples, see
 * docs/cafe-menu-import-benchmark.md). IDs and per-million-token prices come
 * from the OpenRouter catalogue available through the project's integration.
 * Primary is the cheapest candidate with the best recall; the fallback is a
 * stronger model used from the second attempt of a page.
 */
const VERIFIED_DEFAULT: MenuImportModelConfig | null = {
  primary: { id: "anthropic/claude-haiku-5.5", inputUsdPerMillion: 0.1, outputUsdPerMillion: 0.5, imageUsdEach: 0 },
  fallback: { id: "anthropic/claude-sonnet-5.5", inputUsdPerMillion: 2, outputUsdPerMillion: 10, imageUsdEach: 0 },
};

export function getMenuImportModelConfig(): MenuImportModelConfig | null {
  if (override !== undefined) return override;
  if (process.env.CAFE_MENU_IMPORT_ENABLED?.trim().toLowerCase() === "false") {
    return null;
  }
  const primary = fromEnv("CAFE_MENU_IMPORT_PRIMARY_MODEL");
  if (primary) {
    return { primary, fallback: fromEnv("CAFE_MENU_IMPORT_FALLBACK_MODEL") };
  }
  return VERIFIED_DEFAULT;
}

/** Mirrors the worker's existing retry eligibility, shared with offline runners. */
export function selectMenuImportModelForRetry(
  config: MenuImportModelConfig,
  pages: MenuImportRetryState[],
): MenuImportModel {
  if (pages.length === 0) throw new Error("At least one menu-import page is required for model selection.");
  const worstAttempt = Math.max(...pages.map((page) => page.attempts));
  const hasExtractionFailure = pages.some((page) => page.errorCode?.startsWith("EXTRACTION_"));
  return config.fallback && (worstAttempt >= 2 || (worstAttempt === 1 && hasExtractionFailure))
    ? config.fallback
    : config.primary;
}

/** Upper bound of one call's cost in micro-USD, used for reservations. */
export function estimateMaxCostMicroUsd(
  model: MenuImportModel,
  maxInputTokens: number,
  maxOutputTokens: number,
  images: number,
): number {
  const usd =
    (maxInputTokens * model.inputUsdPerMillion) / 1_000_000 +
    (maxOutputTokens * model.outputUsdPerMillion) / 1_000_000 +
    images * model.imageUsdEach;
  return Math.max(1, Math.ceil(usd * 1_000_000 * 1.1));
}

export function costMicroUsdFromUsage(
  model: MenuImportModel,
  inputTokens: number,
  outputTokens: number,
  images: number,
): number {
  return estimateMaxCostMicroUsd(model, inputTokens, outputTokens, images);
}
