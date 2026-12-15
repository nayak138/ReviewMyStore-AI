import { pool } from "@workspace/db";

export class CafeAnalyticsSchemaNotReadyError extends Error {
  readonly code = "CAFE_ANALYTICS_SCHEMA_NOT_READY";
  readonly status = 503;

  constructor() {
    super("Cafe analytics are temporarily unavailable until their Development schema is ready.");
    this.name = "CafeAnalyticsSchemaNotReadyError";
  }
}

type Probe = () => Promise<boolean>;
let probeOverride: Probe | undefined;
let checkedAt = 0;
let cachedReady = false;
const TTL_MS = 15_000;

export function setCafeAnalyticsReadinessProbeForTests(probe: Probe | undefined) {
  probeOverride = probe;
  checkedAt = 0;
}

export async function isCafeAnalyticsSchemaReady(): Promise<boolean> {
  if (probeOverride) return probeOverride();
  if (Date.now() - checkedAt < TTL_MS) return cachedReady;
  try {
    const result = await pool.query<{ ready: boolean }>(`
      SELECT
        to_regclass('public.cafe_restaurant_analytics_settings') IS NOT NULL
        AND to_regclass('public.cafe_restaurant_analytics_daily') IS NOT NULL AS ready
    `);
    cachedReady = result.rows[0]?.ready === true;
  } catch {
    cachedReady = false;
  }
  checkedAt = Date.now();
  return cachedReady;
}

export async function assertCafeAnalyticsSchemaReady(): Promise<void> {
  if (!(await isCafeAnalyticsSchemaReady())) {
    throw new CafeAnalyticsSchemaNotReadyError();
  }
}
