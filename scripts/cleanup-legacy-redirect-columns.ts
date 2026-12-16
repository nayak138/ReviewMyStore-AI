import { pool } from "@workspace/db";
import { assertDevelopmentSchemaWriteAllowed } from "./cafe-menu-import-identity";

async function cleanupLegacyRedirectColumns() {
  try {
    await assertDevelopmentSchemaWriteAllowed(pool, {
      scriptName: "Legacy redirect column cleanup",
    });

    const client = await pool.connect();
    try {
      await client.query("BEGIN");
      await client.query(
        "ALTER TABLE IF EXISTS public.redirect_links DROP COLUMN IF EXISTS nfc_device_id",
      );
      await client.query(
        "ALTER TABLE IF EXISTS public.scan_events DROP COLUMN IF EXISTS nfc_device_id",
      );
      await client.query("COMMIT");
      console.log("Legacy redirect device columns removed if present.");
    } catch (error) {
      await client.query("ROLLBACK").catch(() => undefined);
      throw error;
    } finally {
      client.release();
    }
  } finally {
    await pool.end();
  }
}

cleanupLegacyRedirectColumns().catch((error) => {
  console.error("Failed to clean up legacy redirect columns:", error);
  process.exitCode = 1;
});