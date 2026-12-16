import { pool } from "@workspace/db";
import { assertDevelopmentSchemaWriteAllowed } from "./cafe-menu-import-identity";

try {
  await assertDevelopmentSchemaWriteAllowed(pool, {
    scriptName: "Product offer settings schema setup",
  });

  await pool.query(`
    CREATE TABLE IF NOT EXISTS "product_offer_settings" (
      "id" text PRIMARY KEY DEFAULT 'main' NOT NULL,
      "flash_sale_ends_at" timestamp with time zone,
      "updated_at" timestamp with time zone DEFAULT now() NOT NULL
    );
  `);
  console.log("Product offer settings schema applied to development.");
} finally {
  await pool.end();
}
