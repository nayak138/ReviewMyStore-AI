import { pool } from "@workspace/db";
import { assertDevelopmentSchemaWriteAllowed } from "../cafe-menu-import-identity";

try {
  await assertDevelopmentSchemaWriteAllowed(pool, {
    scriptName: "Platform business schema setup",
  });

  await pool.query(`
    CREATE TABLE IF NOT EXISTS platform_business_workspace (
      key text PRIMARY KEY DEFAULT 'direct',
      organization_id text NOT NULL,
      CONSTRAINT platform_business_workspace_organization_id_unique UNIQUE (organization_id),
      CONSTRAINT platform_business_workspace_key_check CHECK (key = 'direct'),
      CONSTRAINT platform_business_workspace_organization_id_organizations_id_fk
        FOREIGN KEY (organization_id) REFERENCES organizations(id) ON DELETE RESTRICT
    );
    CREATE TABLE IF NOT EXISTS platform_business_staff (
      user_id text PRIMARY KEY,
      granted_by text,
      granted_at timestamptz NOT NULL DEFAULT now(),
      CONSTRAINT platform_business_staff_user_id_users_id_fk
        FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
      CONSTRAINT platform_business_staff_granted_by_users_id_fk
        FOREIGN KEY (granted_by) REFERENCES users(id) ON DELETE SET NULL
    );
    CREATE TABLE IF NOT EXISTS platform_business_audit (
      id text PRIMARY KEY DEFAULT gen_random_uuid(),
      actor_user_id text,
      action text NOT NULL,
      target_id text NOT NULL,
      created_at timestamptz NOT NULL DEFAULT now(),
      CONSTRAINT platform_business_audit_actor_user_id_users_id_fk
        FOREIGN KEY (actor_user_id) REFERENCES users(id) ON DELETE SET NULL
    );
    CREATE INDEX IF NOT EXISTS platform_business_audit_target_idx ON platform_business_audit(target_id);
    CREATE TABLE IF NOT EXISTS product_orders (
      id text PRIMARY KEY, request_id text NOT NULL UNIQUE, access_hash text NOT NULL,
      input_hash text NOT NULL, product_id text NOT NULL, product_name text NOT NULL,
      amount integer NOT NULL, shipping_amount integer NOT NULL, currency text NOT NULL DEFAULT 'INR',
      mode text NOT NULL, buyer_email text NOT NULL, payment_email text,
      business_details jsonb NOT NULL, shipping jsonb, terms_version text NOT NULL,
      payment_status text NOT NULL DEFAULT 'PENDING', provisioning_status text NOT NULL DEFAULT 'PENDING',
      fulfilment_status text NOT NULL DEFAULT 'CONFIGURATION_PENDING', fulfilment_notes text NOT NULL DEFAULT '',
      razorpay_order_id text UNIQUE, payment_id text UNIQUE,
      business_id text UNIQUE REFERENCES businesses(id) ON DELETE RESTRICT,
      campaign_id text UNIQUE REFERENCES campaigns(id) ON DELETE RESTRICT,
      issue text, email_status text NOT NULL DEFAULT 'DEFERRED', email_sent_at timestamptz,
      email_error_code text, email_attempts integer NOT NULL DEFAULT 0,
      email_last_attempt_at timestamptz, email_message_id text,
      lease_until timestamptz, provider_authorization_expired_at timestamptz,
      created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now()
    );
    ALTER TABLE product_orders
      ALTER COLUMN access_hash DROP NOT NULL,
      ALTER COLUMN input_hash DROP NOT NULL,
      ALTER COLUMN buyer_email DROP NOT NULL,
      ALTER COLUMN business_details DROP NOT NULL,
      ADD COLUMN IF NOT EXISTS personal_data_scrubbed_at timestamptz,
      ADD COLUMN IF NOT EXISTS provider_authorization_expired_at timestamptz,
      ADD COLUMN IF NOT EXISTS email_status text NOT NULL DEFAULT 'DEFERRED',
      ADD COLUMN IF NOT EXISTS email_sent_at timestamptz,
      ADD COLUMN IF NOT EXISTS email_error_code text,
      ADD COLUMN IF NOT EXISTS email_attempts integer NOT NULL DEFAULT 0,
      ADD COLUMN IF NOT EXISTS email_last_attempt_at timestamptz,
      ADD COLUMN IF NOT EXISTS email_message_id text;
    CREATE INDEX IF NOT EXISTS product_orders_created_idx ON product_orders(created_at);
    CREATE TABLE IF NOT EXISTS product_payment_events (
      id text PRIMARY KEY, body_hash text NOT NULL, processed_at timestamptz NOT NULL DEFAULT now()
    );
    CREATE TABLE IF NOT EXISTS product_entitlements (
      business_id text PRIMARY KEY REFERENCES businesses(id) ON DELETE RESTRICT,
      order_id text NOT NULL UNIQUE REFERENCES product_orders(id) ON DELETE RESTRICT,
      mode text NOT NULL, created_at timestamptz NOT NULL DEFAULT now()
    );
    CREATE TABLE IF NOT EXISTS product_order_recovery_challenges (
      id text PRIMARY KEY,
      email_hash text NOT NULL,
      code_hash text NOT NULL,
      attempts integer NOT NULL DEFAULT 0,
      expires_at timestamptz NOT NULL,
      consumed_at timestamptz,
      created_at timestamptz NOT NULL DEFAULT now()
    );
    CREATE INDEX IF NOT EXISTS product_order_recovery_challenges_email_created_idx
      ON product_order_recovery_challenges(email_hash, created_at);
    CREATE INDEX IF NOT EXISTS product_order_recovery_challenges_expires_idx
      ON product_order_recovery_challenges(expires_at);
    CREATE TABLE IF NOT EXISTS product_order_recovery_challenge_orders (
      challenge_id text NOT NULL,
      order_id text NOT NULL
    );
    DO $$
    BEGIN
      IF NOT EXISTS (
        SELECT 1 FROM pg_constraint
        WHERE conname = left('product_order_recovery_challenge_orders_challenge_id_product_order_recovery_challenges_id_fk', 63)
      ) THEN
        ALTER TABLE product_order_recovery_challenge_orders
          ADD CONSTRAINT product_order_recovery_challenge_orders_challenge_id_product_order_recovery_challenges_id_fk
          FOREIGN KEY (challenge_id) REFERENCES product_order_recovery_challenges(id) ON DELETE CASCADE;
      END IF;
      IF NOT EXISTS (
        SELECT 1 FROM pg_constraint
        WHERE conname = left('product_order_recovery_challenge_orders_order_id_product_orders_id_fk', 63)
      ) THEN
        ALTER TABLE product_order_recovery_challenge_orders
          ADD CONSTRAINT product_order_recovery_challenge_orders_order_id_product_orders_id_fk
          FOREIGN KEY (order_id) REFERENCES product_orders(id) ON DELETE CASCADE;
      END IF;
    END $$;
    ALTER TABLE product_order_recovery_challenge_orders
      DROP CONSTRAINT IF EXISTS product_order_recovery_challenge_orders_challenge_id_fkey,
      DROP CONSTRAINT IF EXISTS product_order_recovery_challenge_orders_order_id_fkey;
    CREATE UNIQUE INDEX IF NOT EXISTS product_order_recovery_challenge_orders_challenge_order_idx
      ON product_order_recovery_challenge_orders(challenge_id, order_id);
    CREATE INDEX IF NOT EXISTS product_order_recovery_challenge_orders_order_idx
      ON product_order_recovery_challenge_orders(order_id);
    CREATE TABLE IF NOT EXISTS product_order_recovery_grants (
      id text PRIMARY KEY,
      order_id text NOT NULL,
      token_hash text NOT NULL,
      expires_at timestamptz NOT NULL,
      created_at timestamptz NOT NULL DEFAULT now()
    );
    DO $$
    BEGIN
      IF NOT EXISTS (
        SELECT 1 FROM pg_constraint
        WHERE conname = 'product_order_recovery_grants_order_id_product_orders_id_fk'
      ) THEN
        ALTER TABLE product_order_recovery_grants
          ADD CONSTRAINT product_order_recovery_grants_order_id_product_orders_id_fk
          FOREIGN KEY (order_id) REFERENCES product_orders(id) ON DELETE CASCADE;
      END IF;
    END $$;
    ALTER TABLE product_order_recovery_grants
      DROP CONSTRAINT IF EXISTS product_order_recovery_grants_order_id_fkey;
    CREATE UNIQUE INDEX IF NOT EXISTS product_order_recovery_grants_token_hash_idx
      ON product_order_recovery_grants(token_hash);
    CREATE INDEX IF NOT EXISTS product_order_recovery_grants_order_expires_idx
      ON product_order_recovery_grants(order_id, expires_at);
    CREATE INDEX IF NOT EXISTS product_order_recovery_grants_expires_idx
      ON product_order_recovery_grants(expires_at);
    ALTER TABLE review_generation_reservations
      ADD COLUMN IF NOT EXISTS organization_quota_debited boolean NOT NULL DEFAULT true;
  `);
  console.log("Platform business schema applied to development.");
} finally {
  await pool.end();
}
