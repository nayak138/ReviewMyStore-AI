import { pool } from "@workspace/db";
import { assertDevelopmentSchemaWriteAllowed } from "./cafe-menu-import-identity";

try {
  await assertDevelopmentSchemaWriteAllowed(pool, {
    scriptName: "Business subscription schema setup",
  });

  await pool.query(`
    ALTER TABLE "businesses"
      ADD COLUMN IF NOT EXISTS "subscription_period" text NOT NULL DEFAULT 'MONTHLY',
      ADD COLUMN IF NOT EXISTS "subscription_plan" text NOT NULL DEFAULT 'BASIC',
      ADD COLUMN IF NOT EXISTS "subscription_status" text NOT NULL DEFAULT 'ACTIVE',
      ADD COLUMN IF NOT EXISTS "subscription_price_cents" integer,
      ADD COLUMN IF NOT EXISTS "subscription_currency" text NOT NULL DEFAULT 'USD',
      ADD COLUMN IF NOT EXISTS "renewal_date" date,
      ADD COLUMN IF NOT EXISTS "renewal_reminder_days" integer NOT NULL DEFAULT 30,
      ADD COLUMN IF NOT EXISTS "agency_notes" text;
  `);
  await pool.query(`
    DO $$
    BEGIN
      ALTER TABLE "businesses"
        ADD CONSTRAINT "businesses_renewal_reminder_days_check"
        CHECK ("renewal_reminder_days" IN (7, 14, 30, 60));
    EXCEPTION
      WHEN duplicate_object THEN NULL;
    END $$;
  `);
  console.log(
    "Business subscription settings and agency notes schema are applied to the development database.",
  );
} finally {
  await pool.end();
}