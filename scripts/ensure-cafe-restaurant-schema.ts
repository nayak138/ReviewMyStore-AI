import { pool } from "@workspace/db";

if (
  process.env.REPLIT_DEPLOYMENT === "1" ||
  process.env.NODE_ENV === "production"
) {
  throw new Error(
    "Cafe/Restaurant schema bootstrap is development-only and cannot run in a deployed or production environment.",
  );
}

const databaseUrl = process.env.DATABASE_URL ?? "";
if (!databaseUrl) {
  throw new Error("DATABASE_URL must be set.");
}

let parsedHost = "";
try {
  parsedHost = new URL(databaseUrl).hostname.toLowerCase();
} catch {
  throw new Error("DATABASE_URL is not a valid connection URL.");
}

if (parsedHost.includes("neon.tech")) {
  throw new Error(
    "Refusing to run Cafe/Restaurant schema bootstrap against a Neon production host.",
  );
}

try {
  const identityResult = await pool.query<{ db: string; db_oid: string }>(`
    SELECT current_database() AS db,
           (SELECT oid FROM pg_database WHERE datname = current_database())::text AS db_oid
  `);
  const dbName = identityResult.rows[0]?.db ?? "";
  const dbOid = identityResult.rows[0]?.db_oid ?? "";
  if (dbName !== "heliumdb") {
    throw new Error(
      `Refusing to run Cafe/Restaurant schema bootstrap against unexpected database "${dbName || "unknown"}" (expected development database "heliumdb").`,
    );
  }

  // Commit each enum-label addition before table defaults use those labels.
  await pool.query(
    `ALTER TYPE "user_role" ADD VALUE IF NOT EXISTS 'CAFE_TEAM_MEMBER'`,
  );
  await pool.query(`
    DO $$
    BEGIN
      CREATE TYPE "cafe_profile_status" AS ENUM ('DRAFT', 'PUBLISHED');
    EXCEPTION WHEN duplicate_object THEN NULL;
    END $$
  `);
  await pool.query(
    `ALTER TYPE "cafe_profile_status" ADD VALUE IF NOT EXISTS 'DRAFT'`,
  );
  await pool.query(
    `ALTER TYPE "cafe_profile_status" ADD VALUE IF NOT EXISTS 'PUBLISHED'`,
  );
  await pool.query(`
    DO $$
    BEGIN
      CREATE TYPE "cafe_team_permission" AS ENUM ('VIEW', 'MANAGE');
    EXCEPTION WHEN duplicate_object THEN NULL;
    END $$
  `);
  await pool.query(
    `ALTER TYPE "cafe_team_permission" ADD VALUE IF NOT EXISTS 'VIEW'`,
  );
  await pool.query(
    `ALTER TYPE "cafe_team_permission" ADD VALUE IF NOT EXISTS 'MANAGE'`,
  );
  await pool.query(`
    DO $$
    BEGIN
      CREATE TYPE "cafe_invitation_status" AS ENUM (
        'PENDING', 'ACCEPTED', 'REVOKED', 'EXPIRED'
      );
    EXCEPTION WHEN duplicate_object THEN NULL;
    END $$
  `);
  for (const value of ["PENDING", "ACCEPTED", "REVOKED", "EXPIRED"]) {
    await pool.query(
      `ALTER TYPE "cafe_invitation_status" ADD VALUE IF NOT EXISTS '${value}'`,
    );
  }

  await pool.query(`
    CREATE TABLE IF NOT EXISTS "cafe_restaurant_profiles" (
      "id" text PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
      "organization_id" text NOT NULL
        REFERENCES "organizations"("id") ON DELETE CASCADE,
      "business_id" text NOT NULL
        REFERENCES "businesses"("id") ON DELETE CASCADE,
      "slug" text NOT NULL,
      "display_name" text NOT NULL,
      "description" text,
      "brand_color" text,
      "guest_theme" jsonb,
      "welcome_message" text,
      "logo_object_path" text,
      "cover_object_path" text,
      "x_url" text,
      "youtube_url" text,
      "features" jsonb NOT NULL DEFAULT
        '{"menu":true,"surpriseMe":true,"wifi":true,"games":true,"googleReviews":true,"offers":true}'::jsonb,
      "status" "cafe_profile_status" NOT NULL DEFAULT 'DRAFT',
      "published_snapshot" jsonb,
      "published_at" timestamp with time zone,
      "created_at" timestamp with time zone NOT NULL DEFAULT now(),
      "updated_at" timestamp with time zone NOT NULL DEFAULT now()
    );
    ALTER TABLE "cafe_restaurant_profiles" ADD COLUMN IF NOT EXISTS "guest_theme" jsonb;
    CREATE UNIQUE INDEX IF NOT EXISTS "cafe_restaurant_profiles_slug_uidx"
      ON "cafe_restaurant_profiles" ("slug");
    CREATE UNIQUE INDEX IF NOT EXISTS "cafe_restaurant_profiles_business_uidx"
      ON "cafe_restaurant_profiles" ("business_id");
    CREATE INDEX IF NOT EXISTS "cafe_restaurant_profiles_organization_idx"
      ON "cafe_restaurant_profiles" ("organization_id");

    CREATE TABLE IF NOT EXISTS "cafe_restaurant_memberships" (
      "id" text PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
      "organization_id" text NOT NULL
        REFERENCES "organizations"("id") ON DELETE CASCADE,
      "profile_id" text NOT NULL
        REFERENCES "cafe_restaurant_profiles"("id") ON DELETE CASCADE,
      "user_id" text NOT NULL REFERENCES "users"("id") ON DELETE CASCADE,
      "permission" "cafe_team_permission" NOT NULL DEFAULT 'VIEW',
      "removed_at" timestamp with time zone,
      "created_at" timestamp with time zone NOT NULL DEFAULT now(),
      "updated_at" timestamp with time zone NOT NULL DEFAULT now()
    );
    CREATE UNIQUE INDEX IF NOT EXISTS "cafe_restaurant_memberships_profile_user_uidx"
      ON "cafe_restaurant_memberships" ("profile_id", "user_id");
    CREATE INDEX IF NOT EXISTS "cafe_restaurant_memberships_organization_idx"
      ON "cafe_restaurant_memberships" ("organization_id");
    CREATE INDEX IF NOT EXISTS "cafe_restaurant_memberships_user_idx"
      ON "cafe_restaurant_memberships" ("user_id");
    CREATE INDEX IF NOT EXISTS "cafe_restaurant_memberships_active_profile_idx"
      ON "cafe_restaurant_memberships" ("profile_id")
      WHERE "removed_at" IS NULL;

    CREATE TABLE IF NOT EXISTS "cafe_restaurant_invitations" (
      "id" text PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
      "organization_id" text NOT NULL
        REFERENCES "organizations"("id") ON DELETE CASCADE,
      "profile_id" text NOT NULL
        REFERENCES "cafe_restaurant_profiles"("id") ON DELETE CASCADE,
      "invited_by_user_id" text NOT NULL
        REFERENCES "users"("id") ON DELETE RESTRICT,
      "email" text NOT NULL,
      "invited_name" text,
      "token_hash" text NOT NULL UNIQUE,
      "status" "cafe_invitation_status" NOT NULL DEFAULT 'PENDING',
      "permission" "cafe_team_permission" NOT NULL DEFAULT 'VIEW',
      "expires_at" timestamp with time zone NOT NULL,
      "accepted_at" timestamp with time zone,
      "revoked_at" timestamp with time zone,
      "delivery_status" text NOT NULL DEFAULT 'NOT_SENT',
      "delivery_error" text,
      "last_resent_at" timestamp with time zone,
      "created_at" timestamp with time zone NOT NULL DEFAULT now(),
      "updated_at" timestamp with time zone NOT NULL DEFAULT now()
    );
    CREATE INDEX IF NOT EXISTS "cafe_restaurant_invitations_profile_idx"
      ON "cafe_restaurant_invitations" ("profile_id");
    CREATE INDEX IF NOT EXISTS "cafe_restaurant_invitations_organization_idx"
      ON "cafe_restaurant_invitations" ("organization_id");
    CREATE INDEX IF NOT EXISTS "cafe_restaurant_invitations_email_idx"
      ON "cafe_restaurant_invitations" ("email");
    CREATE UNIQUE INDEX IF NOT EXISTS "cafe_restaurant_invitations_pending_email_profile_uidx"
      ON "cafe_restaurant_invitations" ("profile_id", "email")
      WHERE "status" = 'PENDING';
  `);
  process.stdout.write(
    `Cafe/Restaurant schema additions are applied to the development database (${dbName}, oid ${dbOid}).\n`,
  );
} finally {
  await pool.end();
}
