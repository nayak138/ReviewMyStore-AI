import { pool } from "@workspace/db";

export const CAFE_RESTAURANT_SCHEMA_NOT_READY_CODE =
  "CAFE_RESTAURANT_SCHEMA_NOT_READY";

export class CafeRestaurantSchemaNotReadyError extends Error {
  readonly status = 503;
  readonly code = CAFE_RESTAURANT_SCHEMA_NOT_READY_CODE;

  constructor() {
    super(
      "Cafe/Restaurant access is temporarily unavailable until the development schema additions are complete.",
    );
    this.name = "CafeRestaurantSchemaNotReadyError";
  }
}

type ReadinessProbe = () => Promise<boolean>;
let readinessProbeOverride: ReadinessProbe | undefined;

export function setCafeRestaurantSchemaReadinessProbeForTests(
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
        to_regclass('public.cafe_restaurant_profiles') IS NOT NULL
        AND EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'cafe_restaurant_profiles' AND column_name = 'guest_theme' AND data_type = 'jsonb')
        AND EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'cafe_restaurant_profiles' AND column_name = 'business_id' AND is_nullable = 'YES')
        AND EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'cafe_restaurant_profiles' AND column_name = 'google_place_id' AND data_type = 'text')
        AND EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'cafe_restaurant_profiles' AND column_name = 'published_google_place_id' AND data_type = 'text')
        AND EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'cafe_restaurant_profiles' AND column_name = 'disabled_at')
        AND EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'cafe_restaurant_profiles' AND column_name = 'operating_hours')
        AND EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'cafe_restaurant_profiles' AND column_name = 'public_review_usage_account_id')
        AND EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'businesses' AND column_name = 'public_review_usage_account_id')
        AND EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'organizations' AND column_name = 'cafe_restaurants_limit')
        AND EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'redirect_links' AND column_name = 'cafe_profile_id')
        AND EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'redirect_links' AND column_name = 'retired_at')
        AND EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'redirect_links_target_check')
        AND to_regclass('public.cafe_restaurant_qr_events') IS NOT NULL
        AND to_regclass('public.cafe_restaurant_memberships') IS NOT NULL
        AND to_regclass('public.cafe_restaurant_invitations') IS NOT NULL
        AND EXISTS (
          SELECT 1 FROM pg_type t
          JOIN pg_enum e ON e.enumtypid = t.oid
          WHERE t.typname = 'user_role'
            AND e.enumlabel = 'CAFE_TEAM_MEMBER'
        )
        AND EXISTS (SELECT 1 FROM pg_type WHERE typname = 'cafe_profile_status')
        AND EXISTS (SELECT 1 FROM pg_type WHERE typname = 'cafe_team_permission')
        AND EXISTS (SELECT 1 FROM pg_type WHERE typname = 'cafe_invitation_status')
        AS ready
    `);
    cachedReady = result.rows[0]?.ready === true;
  } catch {
    cachedReady = false;
  }
  cachedAt = Date.now();
  return cachedReady;
}

export async function isCafeRestaurantSchemaReady(): Promise<boolean> {
  return readinessProbeOverride
    ? readinessProbeOverride()
    : queryReadiness();
}

export async function assertCafeRestaurantSchemaReady(): Promise<void> {
  if (!(await isCafeRestaurantSchemaReady())) {
    throw new CafeRestaurantSchemaNotReadyError();
  }
}
