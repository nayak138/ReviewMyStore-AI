import { pool } from "@workspace/db";

if (process.env.NODE_ENV === "production") {
  throw new Error("Product offer settings schema setup is development-only. Use Publish for production.");
}

try {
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
