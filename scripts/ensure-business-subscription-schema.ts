import { pool } from "@workspace/db";

if (process.env.NODE_ENV === "production") {
  throw new Error("This schema bootstrap is for the development database only.");
}

try {
  await pool.query(`
    ALTER TABLE "businesses"
      ADD COLUMN IF NOT EXISTS "subscription_period" text NOT NULL DEFAULT 'MONTHLY',
      ADD COLUMN IF NOT EXISTS "subscription_plan" text NOT NULL DEFAULT 'BASIC',
      ADD COLUMN IF NOT EXISTS "subscription_status" text NOT NULL DEFAULT 'ACTIVE',
      ADD COLUMN IF NOT EXISTS "subscription_price_cents" integer,
      ADD COLUMN IF NOT EXISTS "subscription_currency" text NOT NULL DEFAULT 'USD',
      ADD COLUMN IF NOT EXISTS "renewal_date" date;
  `);
  console.log(
    "Business subscription settings schema is applied to the development database.",
  );
} finally {
  await pool.end();
}