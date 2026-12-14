/**
 * Cafe menu import limits. These are import-specific, separate from the review
 * AI settings and quotas, and are exposed to managers so the wizard can show
 * them. Spend is tracked in micro-USD (1 USD = 1_000_000) integers.
 */
export const MICRO_USD = 1_000_000;

export type MenuImportLimits = {
  maxPagesPerImport: number;
  maxBytesPerImport: number;
  maxJobsPerRestaurantPerDay: number;
  maxActiveJobsPerRestaurant: number;
  maxConcurrentJobsPlatform: number;
  maxAttemptsPerPage: number;
  maxSpendPerImportMicroUsd: number;
  maxSpendPerRestaurantDayMicroUsd: number;
  maxSpendPlatformDayMicroUsd: number;
  maxBenchmarkSpendMicroUsd: number;
  retentionDays: number;
  expiryWarningDays: number;
  maxPixelsPerImage: number;
  batchMinPages: number;
  batchMaxPages: number;
  leaseSeconds: number;
};

function intFromEnv(name: string, fallback: number): number {
  const raw = process.env[name];
  if (!raw) return fallback;
  const value = Number(raw);
  return Number.isSafeInteger(value) && value > 0 ? value : fallback;
}

export function getMenuImportLimits(): MenuImportLimits {
  return {
    maxPagesPerImport: intFromEnv("CAFE_MENU_IMPORT_MAX_PAGES", 50),
    maxBytesPerImport: intFromEnv("CAFE_MENU_IMPORT_MAX_BYTES", 50 * 1024 * 1024),
    maxJobsPerRestaurantPerDay: intFromEnv("CAFE_MENU_IMPORT_MAX_JOBS_PER_DAY", 3),
    maxActiveJobsPerRestaurant: 1,
    maxConcurrentJobsPlatform: intFromEnv("CAFE_MENU_IMPORT_MAX_CONCURRENT_JOBS", 3),
    maxAttemptsPerPage: intFromEnv("CAFE_MENU_IMPORT_MAX_ATTEMPTS_PER_PAGE", 3),
    maxSpendPerImportMicroUsd: intFromEnv("CAFE_MENU_IMPORT_MAX_SPEND_PER_IMPORT_MICRO_USD", 1 * MICRO_USD),
    maxSpendPerRestaurantDayMicroUsd: intFromEnv("CAFE_MENU_IMPORT_MAX_SPEND_PER_RESTAURANT_DAY_MICRO_USD", 3 * MICRO_USD),
    maxSpendPlatformDayMicroUsd: intFromEnv("CAFE_MENU_IMPORT_MAX_SPEND_PLATFORM_DAY_MICRO_USD", 10 * MICRO_USD),
    maxBenchmarkSpendMicroUsd: intFromEnv("CAFE_MENU_IMPORT_MAX_BENCHMARK_SPEND_MICRO_USD", 5 * MICRO_USD),
    retentionDays: 7,
    expiryWarningDays: 2,
    maxPixelsPerImage: 40_000_000,
    batchMinPages: 3,
    batchMaxPages: 5,
    leaseSeconds: 60,
  };
}

/** Human-readable limits for the wizard (never includes secrets). */
export function describeMenuImportLimits(limits = getMenuImportLimits()) {
  return {
    maxPages: limits.maxPagesPerImport,
    maxBytes: limits.maxBytesPerImport,
    maxJobsPerDay: limits.maxJobsPerRestaurantPerDay,
    maxActiveJobs: limits.maxActiveJobsPerRestaurant,
    maxConcurrentPlatform: limits.maxConcurrentJobsPlatform,
    maxAttemptsPerPage: limits.maxAttemptsPerPage,
    maxSpendPerImportUsd: limits.maxSpendPerImportMicroUsd / MICRO_USD,
    maxSpendPerRestaurantDayUsd: limits.maxSpendPerRestaurantDayMicroUsd / MICRO_USD,
    maxSpendPlatformDayUsd: limits.maxSpendPlatformDayMicroUsd / MICRO_USD,
    retentionDays: limits.retentionDays,
    expiryWarningDays: limits.expiryWarningDays,
    acceptedTypes: ["application/pdf", "image/jpeg", "image/png", "image/webp"],
  };
}

export const MENU_IMPORT_TEXT_ROUTE_MIN_CHARS = 80;
export const MENU_IMPORT_MAX_FILE_NAME_LENGTH = 160;
export const MENU_IMPORT_UPLOAD_URL_TTL_SECONDS = 900;
