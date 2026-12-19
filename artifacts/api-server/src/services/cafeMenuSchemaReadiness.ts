import { pool } from "@workspace/db";

export const CAFE_MENU_SCHEMA_NOT_READY_CODE = "CAFE_MENU_SCHEMA_NOT_READY";

export class CafeMenuSchemaNotReadyError extends Error {
  readonly status = 503;
  readonly code = CAFE_MENU_SCHEMA_NOT_READY_CODE;

  constructor() {
    super(
      "Cafe menu tools are temporarily unavailable until the additive Development schema is ready.",
    );
    this.name = "CafeMenuSchemaNotReadyError";
  }
}

type ReadinessProbe = () => Promise<boolean>;
let readinessProbeOverride: ReadinessProbe | undefined;

export function setCafeMenuSchemaReadinessProbeForTests(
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
        to_regclass('public.cafe_restaurant_menu_revisions') IS NOT NULL
        AND to_regclass('public.cafe_restaurant_menu_revision_assets') IS NOT NULL
        AND to_regclass('public.cafe_restaurant_menu_settings') IS NOT NULL
        AND to_regclass('public.cafe_restaurant_menu_categories') IS NOT NULL
        AND to_regclass('public.cafe_restaurant_menu_items') IS NOT NULL
        AND to_regclass('public.cafe_restaurant_menu_variants') IS NOT NULL
        AND to_regclass('public.cafe_restaurant_chef_specials') IS NOT NULL
        AND to_regclass('public.cafe_restaurant_chef_special_items') IS NOT NULL
        AND EXISTS (
          SELECT 1 FROM pg_type t
          JOIN pg_enum e ON e.enumtypid = t.oid
          WHERE t.typname = 'cafe_menu_diet'
            AND e.enumlabel = 'VEG'
        )
        AND EXISTS (
          SELECT 1 FROM pg_type t
          JOIN pg_enum e ON e.enumtypid = t.oid
          WHERE t.typname = 'cafe_menu_course'
            AND e.enumlabel = 'MAIN'
        )
        AND (
          SELECT count(*)
          FROM information_schema.columns
          WHERE table_schema = 'public'
            AND (
              (table_name = 'cafe_restaurant_menu_items' AND column_name IN (
                'diet_verified_by_user_id', 'diet_verified_at', 'course_role',
                'course_role_verified_by_user_id', 'course_role_verified_at',
                'serves_people_min', 'serves_people_max', 'serving_note',
                'serving_source_fingerprint', 'serving_verified_by_user_id',
                'serving_verified_at'
              ))
              OR
              (table_name = 'cafe_restaurant_menu_variants' AND column_name IN (
                'serves_people_min', 'serves_people_max', 'serving_note',
                'serving_source_fingerprint', 'serving_verified_by_user_id',
                'serving_verified_at'
              ))
            )
        ) = 17
        AS ready
    `);
    cachedReady = result.rows[0]?.ready === true;
  } catch {
    cachedReady = false;
  }
  cachedAt = Date.now();
  return cachedReady;
}

export async function assertCafeMenuSchemaReady(): Promise<void> {
  const ready = readinessProbeOverride
    ? await readinessProbeOverride()
    : await queryReadiness();
  if (!ready) throw new CafeMenuSchemaNotReadyError();
}
