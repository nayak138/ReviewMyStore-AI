import { pool } from "@workspace/db";

export class CafeEngagementSchemaNotReadyError extends Error {
  readonly code = "CAFE_ENGAGEMENT_SCHEMA_NOT_READY";
  readonly status = 503;

  constructor() {
    super("Cafe guest utilities are temporarily unavailable until their Development schema is ready.");
    this.name = "CafeEngagementSchemaNotReadyError";
  }
}

type Probe = () => Promise<boolean>;
let probeOverride: Probe | undefined;
let checkedAt = 0;
let cachedReady = false;
const TTL_MS = 15_000;

export function setCafeEngagementReadinessProbeForTests(probe: Probe | undefined) {
  probeOverride = probe;
  checkedAt = 0;
}

export async function isCafeEngagementSchemaReady(): Promise<boolean> {
  if (probeOverride) return probeOverride();
  if (Date.now() - checkedAt < TTL_MS) return cachedReady;
  try {
    const result = await pool.query<{ ready: boolean }>(`
      SELECT
        to_regclass('public.cafe_restaurant_wifi_settings') IS NOT NULL
        AND to_regclass('public.cafe_restaurant_game_settings') IS NOT NULL
        AND to_regclass('public.cafe_restaurant_review_settings') IS NOT NULL
        AND to_regclass('public.cafe_restaurant_review_keywords') IS NOT NULL
        AND to_regclass('public.cafe_restaurant_review_sessions') IS NOT NULL
        AND to_regclass('public.public_review_usage_accounts') IS NOT NULL
        AND to_regclass('public.public_review_usage_periods') IS NOT NULL
        AND to_regclass('public.public_review_usage_reservations') IS NOT NULL
        AND to_regclass('public.cafe_restaurant_offer_settings') IS NOT NULL
        AND to_regclass('public.cafe_restaurant_offers') IS NOT NULL AS ready
    `);
    cachedReady = result.rows[0]?.ready === true;
  } catch {
    cachedReady = false;
  }
  checkedAt = Date.now();
  return cachedReady;
}

export async function assertCafeEngagementSchemaReady(): Promise<void> {
  if (!(await isCafeEngagementSchemaReady())) {
    throw new CafeEngagementSchemaNotReadyError();
  }
}
