import { pool } from "@workspace/db";
import {
  assertVerifiedDevelopmentDatabase,
  formatIdentity,
} from "./cafe-menu-import-identity";

/**
 * Removes ONLY the six Marathon 3 import tables from the verified Development
 * database. Marathon 2 menu tables are never touched. Requires --confirm.
 */
if (
  process.env.REPLIT_DEPLOYMENT === "1" ||
  process.env.NODE_ENV === "production"
) {
  throw new Error("The import schema rollback is development-only.");
}
if (!process.argv.includes("--confirm")) {
  throw new Error("Re-run with --confirm to drop the Cafe menu import tables.");
}
try {
  const identity = await assertVerifiedDevelopmentDatabase(pool);
  await pool.query(`
    DROP TABLE IF EXISTS
      cafe_restaurant_menu_import_usage,
      cafe_restaurant_menu_import_items,
      cafe_restaurant_menu_import_categories,
      cafe_restaurant_menu_import_pages,
      cafe_restaurant_menu_import_files,
      cafe_restaurant_menu_import_jobs
  `);
  process.stdout.write(`Dropped the Cafe menu import tables from ${formatIdentity(identity)}.\n`);
} finally {
  await pool.end();
}
