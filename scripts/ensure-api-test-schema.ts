import { pool } from "@workspace/db";

if (process.env.NODE_ENV === "production") {
  throw new Error("API test schema setup is development-only.");
}

try {
  await pool.query(`
    DO $$
    BEGIN
      CREATE TYPE "notification_delivery_status" AS ENUM (
        'PENDING',
        'SENT',
        'PARTIAL',
        'FAILED',
        'SKIPPED'
      );
    EXCEPTION
      WHEN duplicate_object THEN NULL;
    END $$;
  `);

  await pool.query(`
    ALTER TYPE "notification_delivery_status" ADD VALUE IF NOT EXISTS 'PENDING';
    ALTER TYPE "notification_delivery_status" ADD VALUE IF NOT EXISTS 'SENT';
    ALTER TYPE "notification_delivery_status" ADD VALUE IF NOT EXISTS 'PARTIAL';
    ALTER TYPE "notification_delivery_status" ADD VALUE IF NOT EXISTS 'FAILED';
    ALTER TYPE "notification_delivery_status" ADD VALUE IF NOT EXISTS 'SKIPPED';
  `);

  await pool.query(`
    ALTER TABLE "private_feedback"
      ADD COLUMN IF NOT EXISTS "alert_delivery_status" "notification_delivery_status",
      ADD COLUMN IF NOT EXISTS "alert_delivery_error" text;

    ALTER TABLE "demo_requests"
      ADD COLUMN IF NOT EXISTS "alert_delivery_status" "notification_delivery_status",
      ADD COLUMN IF NOT EXISTS "alert_delivery_error" text;

    ALTER TABLE "businesses"
      ADD COLUMN IF NOT EXISTS "quoted_monthly_base_amount_cents" integer,
      ADD COLUMN IF NOT EXISTS "quoted_monthly_currency" text DEFAULT 'USD' NOT NULL,
      ADD COLUMN IF NOT EXISTS "subscription_period" text NOT NULL DEFAULT 'MONTHLY',
      ADD COLUMN IF NOT EXISTS "subscription_plan" text NOT NULL DEFAULT 'BASIC',
      ADD COLUMN IF NOT EXISTS "subscription_status" text NOT NULL DEFAULT 'ACTIVE',
      ADD COLUMN IF NOT EXISTS "subscription_price_cents" integer,
      ADD COLUMN IF NOT EXISTS "subscription_currency" text NOT NULL DEFAULT 'USD',
      ADD COLUMN IF NOT EXISTS "renewal_date" date,
      ADD COLUMN IF NOT EXISTS "renewal_reminder_days" integer NOT NULL DEFAULT 30;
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

  await pool.query(`
    CREATE TABLE IF NOT EXISTS "business_social_comments" (
      "id" text PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
      "organization_id" text NOT NULL
        CONSTRAINT "business_social_comments_organization_id_organizations_id_fk"
        REFERENCES "organizations"("id") ON DELETE cascade,
      "business_id" text NOT NULL
        CONSTRAINT "business_social_comments_business_id_businesses_id_fk"
        REFERENCES "businesses"("id") ON DELETE cascade,
      "provider_comment_id" text NOT NULL,
      "provider_post_id" text,
      "imported_at" timestamp with time zone DEFAULT now() NOT NULL,
      "replied_at" timestamp with time zone,
      "reply_reservation_id" text
    );

    CREATE UNIQUE INDEX IF NOT EXISTS "business_social_comments_business_provider_id_idx"
      ON "business_social_comments" ("business_id", "provider_comment_id");
    CREATE INDEX IF NOT EXISTS "business_social_comments_organization_id_idx"
      ON "business_social_comments" ("organization_id");
  `);

  await pool.query(`
    CREATE TABLE IF NOT EXISTS "business_subscription_reminders" (
      "id" text PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
      "business_id" text NOT NULL
        CONSTRAINT "business_subscription_reminders_business_id_businesses_id_fk"
        REFERENCES "businesses"("id") ON DELETE cascade,
      "user_id" text NOT NULL
        CONSTRAINT "business_subscription_reminders_user_id_users_id_fk"
        REFERENCES "users"("id") ON DELETE cascade,
      "renewal_date" date NOT NULL,
      "status" "notification_delivery_status" DEFAULT 'PENDING' NOT NULL,
      "attempt_count" integer DEFAULT 1 NOT NULL,
      "last_attempt_at" timestamp with time zone DEFAULT now() NOT NULL,
      "sent_at" timestamp with time zone,
      "delivery_error" text,
      "created_at" timestamp with time zone DEFAULT now() NOT NULL,
      "updated_at" timestamp with time zone DEFAULT now() NOT NULL
    );

    CREATE UNIQUE INDEX IF NOT EXISTS
      "business_subscription_reminders_business_user_renewal_idx"
      ON "business_subscription_reminders" ("business_id", "user_id", "renewal_date");
    CREATE INDEX IF NOT EXISTS "business_subscription_reminders_status_idx"
      ON "business_subscription_reminders" ("status");
  `);

  console.log(
    "API test schema is ready in the development database.",
  );
} finally {
  await pool.end();
}