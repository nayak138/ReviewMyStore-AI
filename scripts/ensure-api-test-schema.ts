import { pool } from "@workspace/db";
import {
  assertVerifiedDevelopmentDatabase,
  formatIdentity,
} from "./cafe-menu-import-identity";

if (
  process.env.NODE_ENV === "production" ||
  process.env.REPLIT_DEPLOYMENT === "1"
) {
  throw new Error("API test schema setup is development-only.");
}

try {
  const identity = await assertVerifiedDevelopmentDatabase(pool);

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
  // The development database may lag the event enum in the Drizzle schema.
  await pool.query(`
    ALTER TYPE "scan_event_type" ADD VALUE IF NOT EXISTS 'CALL_CLICK';
    ALTER TYPE "scan_event_type" ADD VALUE IF NOT EXISTS 'CONTACT_SAVED';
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

  await pool.query(`
    CREATE TABLE IF NOT EXISTS "google_redirect_tracking_tokens" (
      "token_hash" text PRIMARY KEY,
      "redirect_link_id" text NOT NULL
        CONSTRAINT "google_redirect_tracking_tokens_redirect_link_id_redirect_links_id_fk"
        REFERENCES "redirect_links"("id") ON DELETE cascade,
      "campaign_id" text NOT NULL
        CONSTRAINT "google_redirect_tracking_tokens_campaign_id_campaigns_id_fk"
        REFERENCES "campaigns"("id") ON DELETE cascade,
      "action" text NOT NULL,
      "expires_at" timestamp with time zone NOT NULL,
      "consumed_at" timestamp with time zone,
      "created_at" timestamp with time zone DEFAULT now() NOT NULL,
      CONSTRAINT "google_redirect_tracking_tokens_action_check"
        CHECK ("action" = 'GOOGLE_REDIRECT')
    );
    CREATE INDEX IF NOT EXISTS "google_redirect_tracking_tokens_expires_at_idx"
      ON "google_redirect_tracking_tokens" ("expires_at");

    CREATE TABLE IF NOT EXISTS "qr_scan_dedupe_fingerprints" (
      "fingerprint" text PRIMARY KEY,
      "expires_at" timestamp with time zone NOT NULL
    );
    CREATE INDEX IF NOT EXISTS "qr_scan_dedupe_fingerprints_expires_at_idx"
      ON "qr_scan_dedupe_fingerprints" ("expires_at");

    CREATE TABLE IF NOT EXISTS "public_traffic_diagnostics" (
      "id" text PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
      "redirect_link_id" text
        CONSTRAINT "public_traffic_diagnostics_redirect_link_id_redirect_links_id_fk"
        REFERENCES "redirect_links"("id") ON DELETE set null,
      "event_type" text NOT NULL,
      "reason" text NOT NULL,
      "created_at" timestamp with time zone DEFAULT now() NOT NULL
    );
    CREATE INDEX IF NOT EXISTS "public_traffic_diagnostics_created_at_idx"
      ON "public_traffic_diagnostics" ("created_at");
  `);

  await pool.query(`
    ALTER TABLE "product_orders"
      ADD COLUMN IF NOT EXISTS "reconciliation_checked_at" timestamp with time zone,
      ADD COLUMN IF NOT EXISTS "email_recipient_override" text,
      ADD COLUMN IF NOT EXISTS "email_send_key" text,
      ADD COLUMN IF NOT EXISTS "order_reference" text,
      ADD COLUMN IF NOT EXISTS "buyer_phone" text;

    ALTER TABLE "product_orders"
      ALTER COLUMN "order_reference" SET DEFAULT
        (upper(substr(translate(encode(uuid_send(gen_random_uuid()), 'base64'), '+/=', 'ABC'), 1, 11)));

    UPDATE "product_orders"
      SET "order_reference" =
        upper(substr(translate(encode(uuid_send(gen_random_uuid()), 'base64'), '+/=', 'ABC'), 1, 11))
      WHERE "order_reference" IS NULL;

    ALTER TABLE "product_orders"
      ALTER COLUMN "order_reference" SET NOT NULL;

    CREATE UNIQUE INDEX IF NOT EXISTS "product_orders_order_reference_idx"
      ON "product_orders" ("order_reference");

    CREATE TABLE IF NOT EXISTS "product_order_email_events" (
      "provider_event_id" text PRIMARY KEY,
      "order_id" text
        CONSTRAINT "product_order_email_events_order_id_product_orders_id_fk"
        REFERENCES "product_orders"("id") ON DELETE cascade,
      "email_id" text NOT NULL,
      "event_type" text NOT NULL,
      "created_at" timestamp with time zone DEFAULT now() NOT NULL
    );
    CREATE INDEX IF NOT EXISTS "product_order_email_events_order_idx"
      ON "product_order_email_events" ("order_id");
    CREATE INDEX IF NOT EXISTS "product_order_email_events_email_id_idx"
      ON "product_order_email_events" ("email_id");

    CREATE TABLE IF NOT EXISTS "product_payment_validation_alerts" (
      "id" text PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
      "order_id" text NOT NULL
        CONSTRAINT "product_payment_validation_alerts_order_id_product_orders_id_fk"
        REFERENCES "product_orders"("id") ON DELETE cascade,
      "payment_id" text NOT NULL,
      "validation_code" text NOT NULL,
      "status" text DEFAULT 'CLAIMED' NOT NULL,
      "attempted_at" timestamp with time zone DEFAULT now() NOT NULL,
      "sent_at" timestamp with time zone,
      "created_at" timestamp with time zone DEFAULT now() NOT NULL,
      "updated_at" timestamp with time zone DEFAULT now() NOT NULL
    );

    CREATE UNIQUE INDEX IF NOT EXISTS "product_payment_validation_alerts_order_payment_idx"
      ON "product_payment_validation_alerts" ("order_id", "payment_id");
    CREATE INDEX IF NOT EXISTS "product_payment_validation_alerts_attempted_at_idx"
      ON "product_payment_validation_alerts" ("attempted_at");
  `);

  console.log(
    `API test schema is ready in the verified Development database ${formatIdentity(identity)}.`,
  );
} finally {
  await pool.end();
}