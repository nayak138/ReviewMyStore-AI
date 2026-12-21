import { pool } from "@workspace/db";

export const CAFE_SURPRISE_ME_SCHEMA_NOT_READY_CODE =
  "CAFE_SURPRISE_ME_SCHEMA_NOT_READY";

export class CafeSurpriseMeSchemaNotReadyError extends Error {
  readonly status = 503;
  readonly code = CAFE_SURPRISE_ME_SCHEMA_NOT_READY_CODE;

  constructor() {
    super("Surprise Me is temporarily unavailable until its Development schema is ready.");
    this.name = "CafeSurpriseMeSchemaNotReadyError";
  }
}

type ReadinessProbe = () => Promise<boolean>;
let readinessProbeOverride: ReadinessProbe | undefined;

export function setCafeSurpriseMeSchemaReadinessProbeForTests(
  probe: ReadinessProbe | undefined,
) {
  readinessProbeOverride = probe;
}

let cachedAt = 0;
let cachedReady = false;
const CACHE_TTL_MS = 15_000;

async function queryReadiness(): Promise<boolean> {
  if (Date.now() - cachedAt < CACHE_TTL_MS) return cachedReady;
  try {
    const result = await pool.query<{ ready: boolean }>(`
      SELECT
        to_regclass('public.cafe_restaurant_surprise_me_settings') IS NOT NULL
        AND to_regclass('public.cafe_restaurant_surprise_me_category_metadata') IS NOT NULL
        AND to_regclass('public.cafe_restaurant_surprise_me_item_metadata') IS NOT NULL
        AND to_regclass('public.cafe_restaurant_surprise_me_usage_periods') IS NOT NULL
        AND to_regclass('public.cafe_restaurant_surprise_me_reservations') IS NOT NULL
        AND EXISTS (
          SELECT 1 FROM information_schema.columns
          WHERE table_schema = 'public'
            AND table_name = 'cafe_restaurant_surprise_me_settings'
            AND column_name = 'quick_requests'
        )
        AS ready
    `);
    cachedReady = result.rows[0]?.ready === true;
  } catch {
    cachedReady = false;
  }
  cachedAt = Date.now();
  return cachedReady;
}

export async function assertCafeSurpriseMeSchemaReady(): Promise<void> {
  const ready = readinessProbeOverride
    ? await readinessProbeOverride()
    : await queryReadiness();
  if (!ready) throw new CafeSurpriseMeSchemaNotReadyError();
}
