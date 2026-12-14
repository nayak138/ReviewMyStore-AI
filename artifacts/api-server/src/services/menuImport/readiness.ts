import { pool } from "@workspace/db";

export const MENU_IMPORT_SCHEMA_NOT_READY_CODE = "CAFE_MENU_IMPORT_UNAVAILABLE";

export class MenuImportUnavailableError extends Error {
  readonly status = 503;
  readonly code = MENU_IMPORT_SCHEMA_NOT_READY_CODE;
  constructor(message = "Import with AI is not available yet.") {
    super(message);
    this.name = "MenuImportUnavailableError";
  }
}

type Probe = () => Promise<boolean>;
let probeOverride: Probe | undefined;
let cachedAt = 0;
let cachedReady = false;
const CACHE_TTL_MS = 15_000;

export function setMenuImportSchemaReadinessProbeForTests(probe: Probe | undefined) {
  probeOverride = probe;
  cachedAt = 0;
}

const TABLES = [
  "cafe_restaurant_menu_import_jobs",
  "cafe_restaurant_menu_import_files",
  "cafe_restaurant_menu_import_pages",
  "cafe_restaurant_menu_import_categories",
  "cafe_restaurant_menu_import_items",
  "cafe_restaurant_menu_import_usage",
];

async function queryReadiness(): Promise<boolean> {
  if (Date.now() - cachedAt < CACHE_TTL_MS) return cachedReady;
  try {
    const result = await pool.query<{ ready: boolean }>(
      `SELECT (SELECT count(*) FROM unnest($1::text[]) t WHERE to_regclass('public.' || t) IS NOT NULL) = $2
         AND to_regclass('public.cafe_menu_import_jobs_one_active_uidx') IS NOT NULL AS ready`,
      [TABLES, TABLES.length],
    );
    cachedReady = result.rows[0]?.ready === true;
  } catch {
    cachedReady = false;
  }
  cachedAt = Date.now();
  return cachedReady;
}

/** Independent of the Marathon 2 menu probe so the menu keeps working. */
export async function isMenuImportSchemaReady(): Promise<boolean> {
  return probeOverride ? probeOverride() : queryReadiness();
}

export async function assertMenuImportSchemaReady(): Promise<void> {
  if (!(await isMenuImportSchemaReady())) throw new MenuImportUnavailableError();
}
