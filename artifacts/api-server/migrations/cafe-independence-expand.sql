-- Isolated-rehearsal reference only. Production DDL must be created by Replit
-- Publish from the approved expansion-only Drizzle schema. Do not paste this
-- file into a shared or Production database.
--
-- This stage is additive or loosens constraints required by the old app. It
-- deliberately does not copy data, set Cafe allowances, or change the
-- product_entitlements primary key.

SET LOCAL lock_timeout = '5s';
SET LOCAL search_path = public, pg_catalog;

DO $types$
BEGIN
  IF to_regtype('public.redirect_target') IS NULL THEN
    CREATE TYPE public.redirect_target AS ENUM ('CAMPAIGN', 'CAFE');
  END IF;
  IF to_regtype('public.cafe_menu_course') IS NULL THEN
    CREATE TYPE public.cafe_menu_course AS ENUM ('STARTER', 'MAIN', 'SIDE', 'BEVERAGE', 'DESSERT');
  END IF;
END
$types$;

ALTER TABLE organizations
  ADD COLUMN IF NOT EXISTS cafe_restaurants_limit integer NOT NULL DEFAULT 0;
ALTER TABLE businesses
  ADD COLUMN IF NOT EXISTS public_review_usage_account_id text;
ALTER TABLE redirect_links
  ADD COLUMN IF NOT EXISTS target_type public.redirect_target DEFAULT 'CAMPAIGN' NOT NULL,
  ADD COLUMN IF NOT EXISTS cafe_profile_id text,
  ADD COLUMN IF NOT EXISTS retired_at timestamp with time zone;
ALTER TABLE redirect_links ALTER COLUMN campaign_id DROP NOT NULL;
ALTER TABLE review_generation_reservations
  ADD COLUMN IF NOT EXISTS cafe_profile_id text;
ALTER TABLE review_generation_reservations ALTER COLUMN campaign_id DROP NOT NULL;
ALTER TABLE product_entitlements
  ADD COLUMN IF NOT EXISTS usage_account_id text;
ALTER TABLE cafe_restaurant_profiles
  ADD COLUMN IF NOT EXISTS guest_theme jsonb,
  ADD COLUMN IF NOT EXISTS public_review_usage_account_id text,
  ADD COLUMN IF NOT EXISTS address text,
  ADD COLUMN IF NOT EXISTS phone text,
  ADD COLUMN IF NOT EXISTS website text,
  ADD COLUMN IF NOT EXISTS instagram_url text,
  ADD COLUMN IF NOT EXISTS facebook_url text,
  ADD COLUMN IF NOT EXISTS whatsapp_number text,
  ADD COLUMN IF NOT EXISTS latitude double precision,
  ADD COLUMN IF NOT EXISTS longitude double precision,
  ADD COLUMN IF NOT EXISTS place_image_url text,
  ADD COLUMN IF NOT EXISTS default_language text,
  ADD COLUMN IF NOT EXISTS google_place_id text,
  ADD COLUMN IF NOT EXISTS published_google_place_id text,
  ADD COLUMN IF NOT EXISTS google_place_id_source text DEFAULT 'LEGACY_UNKNOWN' NOT NULL,
  ADD COLUMN IF NOT EXISTS google_rating double precision,
  ADD COLUMN IF NOT EXISTS google_review_count integer,
  ADD COLUMN IF NOT EXISTS google_metrics_source text DEFAULT 'LEGACY_UNVERIFIED' NOT NULL,
  ADD COLUMN IF NOT EXISTS google_data_observed_at timestamp with time zone,
  ADD COLUMN IF NOT EXISTS google_place_verified_at timestamp with time zone,
  ADD COLUMN IF NOT EXISTS disabled_at timestamp with time zone,
  ADD COLUMN IF NOT EXISTS operating_hours jsonb;
ALTER TABLE cafe_restaurant_profiles ALTER COLUMN business_id DROP NOT NULL;
ALTER TABLE cafe_restaurant_profiles
  DROP CONSTRAINT IF EXISTS cafe_restaurant_profiles_business_id_fkey,
  DROP CONSTRAINT IF EXISTS cafe_restaurant_profiles_business_id_businesses_id_fk;
ALTER TABLE cafe_restaurant_profiles ADD CONSTRAINT cafe_restaurant_profiles_business_id_fkey
  FOREIGN KEY (business_id) REFERENCES businesses(id) ON DELETE SET NULL;

CREATE TABLE IF NOT EXISTS public_review_usage_accounts (
  id text PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  organization_id text NOT NULL,
  created_at timestamp with time zone DEFAULT now() NOT NULL
);
CREATE TABLE IF NOT EXISTS public_review_usage_periods (
  id text PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  usage_account_id text NOT NULL,
  organization_id text NOT NULL,
  period_start timestamp with time zone NOT NULL,
  period_end timestamp with time zone NOT NULL,
  "limit" integer NOT NULL,
  used integer DEFAULT 0 NOT NULL,
  reserved integer DEFAULT 0 NOT NULL,
  created_at timestamp with time zone DEFAULT now() NOT NULL,
  updated_at timestamp with time zone DEFAULT now() NOT NULL,
  CONSTRAINT public_review_usage_periods_counts_check CHECK (
    "limit" >= 0 AND used >= 0 AND reserved >= 0 AND period_end > period_start
  )
);
CREATE TABLE IF NOT EXISTS public_review_usage_reservations (
  id text PRIMARY KEY NOT NULL,
  usage_account_id text NOT NULL,
  organization_id text NOT NULL,
  period_start timestamp with time zone NOT NULL,
  amount integer NOT NULL,
  status text DEFAULT 'PENDING' NOT NULL,
  created_at timestamp with time zone DEFAULT now() NOT NULL,
  updated_at timestamp with time zone DEFAULT now() NOT NULL,
  CONSTRAINT public_review_usage_reservations_amount_check CHECK (amount > 0),
  CONSTRAINT public_review_usage_reservations_status_check CHECK (status IN ('PENDING', 'SUCCEEDED', 'FAILED'))
);
CREATE TABLE IF NOT EXISTS cafe_independence_migration_state (
  migration_key text PRIMARY KEY,
  completed_at timestamp with time zone DEFAULT now() NOT NULL
);
CREATE TABLE IF NOT EXISTS cafe_restaurant_review_sessions (
  id text PRIMARY KEY NOT NULL,
  profile_id text NOT NULL,
  generation_count integer DEFAULT 0 NOT NULL,
  last_review_text text,
  created_at timestamp with time zone DEFAULT now() NOT NULL,
  updated_at timestamp with time zone DEFAULT now() NOT NULL,
  CONSTRAINT cafe_restaurant_review_sessions_generation_count_check
    CHECK (generation_count >= 0 AND generation_count <= 3)
);
CREATE TABLE IF NOT EXISTS cafe_restaurant_qr_events (
  id text PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  organization_id text NOT NULL,
  profile_id text,
  profile_id_snapshot text NOT NULL,
  cafe_name_snapshot text NOT NULL,
  cafe_slug_snapshot text NOT NULL,
  redirect_link_id text,
  code_snapshot text NOT NULL,
  redirect_success text NOT NULL,
  referrer text,
  user_agent text,
  country text,
  region text,
  city text,
  created_at timestamp with time zone DEFAULT now() NOT NULL
);
ALTER TABLE cafe_restaurant_menu_items
  ADD COLUMN IF NOT EXISTS diet_verified_by_user_id text,
  ADD COLUMN IF NOT EXISTS diet_verified_at timestamp with time zone,
  ADD COLUMN IF NOT EXISTS course_role public.cafe_menu_course,
  ADD COLUMN IF NOT EXISTS course_role_verified_by_user_id text,
  ADD COLUMN IF NOT EXISTS course_role_verified_at timestamp with time zone,
  ADD COLUMN IF NOT EXISTS serves_people_min integer,
  ADD COLUMN IF NOT EXISTS serves_people_max integer,
  ADD COLUMN IF NOT EXISTS serving_note text,
  ADD COLUMN IF NOT EXISTS serving_source_fingerprint text,
  ADD COLUMN IF NOT EXISTS serving_verified_by_user_id text,
  ADD COLUMN IF NOT EXISTS serving_verified_at timestamp with time zone;
ALTER TABLE cafe_restaurant_menu_variants
  ADD COLUMN IF NOT EXISTS serves_people_min integer,
  ADD COLUMN IF NOT EXISTS serves_people_max integer,
  ADD COLUMN IF NOT EXISTS serving_note text,
  ADD COLUMN IF NOT EXISTS serving_source_fingerprint text,
  ADD COLUMN IF NOT EXISTS serving_verified_by_user_id text,
  ADD COLUMN IF NOT EXISTS serving_verified_at timestamp with time zone;

ALTER TABLE organizations
  DROP CONSTRAINT IF EXISTS organizations_cafe_restaurants_limit_check;
ALTER TABLE organizations
  ADD CONSTRAINT organizations_cafe_restaurants_limit_check CHECK (cafe_restaurants_limit >= 0);
ALTER TABLE redirect_links
  DROP CONSTRAINT IF EXISTS redirect_links_target_check;
ALTER TABLE redirect_links
  ADD CONSTRAINT redirect_links_target_check CHECK (
    (retired_at IS NULL AND (
      (target_type = 'CAMPAIGN' AND campaign_id IS NOT NULL AND cafe_profile_id IS NULL)
      OR (target_type = 'CAFE' AND campaign_id IS NULL AND cafe_profile_id IS NOT NULL)
    ))
    OR (retired_at IS NOT NULL AND target_type = 'CAFE' AND active = false
      AND campaign_id IS NULL AND cafe_profile_id IS NULL)
  );
ALTER TABLE review_generation_reservations
  DROP CONSTRAINT IF EXISTS review_generation_reservations_exactly_one_target_check;
ALTER TABLE review_generation_reservations
  ADD CONSTRAINT review_generation_reservations_exactly_one_target_check CHECK (
    (campaign_id IS NOT NULL AND cafe_profile_id IS NULL)
    OR (campaign_id IS NULL AND cafe_profile_id IS NOT NULL)
  );
ALTER TABLE cafe_restaurant_profiles
  DROP CONSTRAINT IF EXISTS cafe_restaurant_profiles_google_rating_check,
  DROP CONSTRAINT IF EXISTS cafe_restaurant_profiles_google_review_count_check,
  DROP CONSTRAINT IF EXISTS cafe_restaurant_profiles_google_place_id_source_check,
  DROP CONSTRAINT IF EXISTS cafe_restaurant_profiles_google_metrics_source_check;
ALTER TABLE cafe_restaurant_profiles
  ADD CONSTRAINT cafe_restaurant_profiles_google_rating_check
    CHECK (google_rating IS NULL OR google_rating BETWEEN 1 AND 5),
  ADD CONSTRAINT cafe_restaurant_profiles_google_review_count_check
    CHECK (google_review_count IS NULL OR google_review_count >= 0),
  ADD CONSTRAINT cafe_restaurant_profiles_google_place_id_source_check
    CHECK (google_place_id_source IN ('MANUAL', 'GOOGLE_PLACES_RESPONSE', 'LEGACY_UNKNOWN')),
  ADD CONSTRAINT cafe_restaurant_profiles_google_metrics_source_check
    CHECK (google_metrics_source IN ('GOOGLE_PLACES_RESPONSE', 'LEGACY_UNVERIFIED'));
ALTER TABLE cafe_restaurant_menu_items
  DROP CONSTRAINT IF EXISTS cafe_restaurant_menu_items_serves_range_check;
ALTER TABLE cafe_restaurant_menu_items
  ADD CONSTRAINT cafe_restaurant_menu_items_serves_range_check CHECK (
    (serves_people_min IS NULL AND serves_people_max IS NULL)
    OR (serves_people_min IS NOT NULL AND serves_people_max IS NOT NULL
      AND serves_people_min BETWEEN 1 AND 50 AND serves_people_max BETWEEN serves_people_min AND 50)
  );
ALTER TABLE cafe_restaurant_menu_variants
  DROP CONSTRAINT IF EXISTS cafe_restaurant_menu_variants_serves_range_check;
ALTER TABLE cafe_restaurant_menu_variants
  ADD CONSTRAINT cafe_restaurant_menu_variants_serves_range_check CHECK (
    (serves_people_min IS NULL AND serves_people_max IS NULL)
    OR (serves_people_min IS NOT NULL AND serves_people_max IS NOT NULL
      AND serves_people_min BETWEEN 1 AND 50 AND serves_people_max BETWEEN serves_people_min AND 50)
  );

CREATE UNIQUE INDEX IF NOT EXISTS businesses_public_review_usage_account_uidx
  ON businesses(public_review_usage_account_id) WHERE public_review_usage_account_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS redirect_links_cafe_profile_id_idx ON redirect_links(cafe_profile_id);
CREATE UNIQUE INDEX IF NOT EXISTS redirect_links_qr_cafe_profile_uniq
  ON redirect_links(cafe_profile_id)
  WHERE source_type = 'QR' AND target_type = 'CAFE' AND retired_at IS NULL;
CREATE INDEX IF NOT EXISTS public_review_usage_accounts_organization_idx
  ON public_review_usage_accounts(organization_id);
CREATE UNIQUE INDEX IF NOT EXISTS public_review_usage_periods_account_start_idx
  ON public_review_usage_periods(usage_account_id, period_start);
CREATE INDEX IF NOT EXISTS public_review_usage_periods_organization_idx
  ON public_review_usage_periods(organization_id);
CREATE INDEX IF NOT EXISTS public_review_usage_reservations_account_idx
  ON public_review_usage_reservations(usage_account_id, created_at);
CREATE INDEX IF NOT EXISTS public_review_usage_reservations_status_idx
  ON public_review_usage_reservations(status);
CREATE INDEX IF NOT EXISTS public_review_usage_reservations_cleanup_idx
  ON public_review_usage_reservations(status, updated_at);
CREATE UNIQUE INDEX IF NOT EXISTS product_entitlements_usage_account_uidx
  ON product_entitlements(usage_account_id) WHERE usage_account_id IS NOT NULL;
CREATE UNIQUE INDEX IF NOT EXISTS cafe_restaurant_profiles_business_uidx
  ON cafe_restaurant_profiles(business_id) WHERE business_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS cafe_restaurant_review_sessions_profile_idx
  ON cafe_restaurant_review_sessions(profile_id);
CREATE INDEX IF NOT EXISTS cafe_restaurant_qr_events_org_created_idx
  ON cafe_restaurant_qr_events(organization_id, created_at);
CREATE INDEX IF NOT EXISTS cafe_restaurant_qr_events_profile_created_idx
  ON cafe_restaurant_qr_events(profile_id_snapshot, created_at);

ALTER TABLE businesses
  DROP CONSTRAINT IF EXISTS businesses_public_review_usage_account_id_public_review_usage_accounts_id_fk;
ALTER TABLE businesses
  ADD CONSTRAINT businesses_public_review_usage_account_id_public_review_usage_accounts_id_fk
  FOREIGN KEY (public_review_usage_account_id) REFERENCES public_review_usage_accounts(id) ON DELETE SET NULL;
ALTER TABLE redirect_links
  DROP CONSTRAINT IF EXISTS redirect_links_cafe_profile_id_cafe_restaurant_profiles_id_fk;
ALTER TABLE redirect_links
  ADD CONSTRAINT redirect_links_cafe_profile_id_cafe_restaurant_profiles_id_fk
  FOREIGN KEY (cafe_profile_id) REFERENCES cafe_restaurant_profiles(id) ON DELETE RESTRICT;
ALTER TABLE public_review_usage_accounts
  DROP CONSTRAINT IF EXISTS public_review_usage_accounts_organization_id_organizations_id_fk;
ALTER TABLE public_review_usage_accounts
  ADD CONSTRAINT public_review_usage_accounts_organization_id_organizations_id_fk
  FOREIGN KEY (organization_id) REFERENCES organizations(id) ON DELETE CASCADE;
ALTER TABLE public_review_usage_periods
  DROP CONSTRAINT IF EXISTS public_review_usage_periods_usage_account_id_public_review_usage_accounts_id_fk,
  DROP CONSTRAINT IF EXISTS public_review_usage_periods_organization_id_organizations_id_fk;
ALTER TABLE public_review_usage_periods
  ADD CONSTRAINT public_review_usage_periods_usage_account_id_public_review_usage_accounts_id_fk
    FOREIGN KEY (usage_account_id) REFERENCES public_review_usage_accounts(id),
  ADD CONSTRAINT public_review_usage_periods_organization_id_organizations_id_fk
    FOREIGN KEY (organization_id) REFERENCES organizations(id) ON DELETE CASCADE;
ALTER TABLE public_review_usage_reservations
  DROP CONSTRAINT IF EXISTS public_review_usage_reservations_usage_account_id_public_review_usage_accounts_id_fk,
  DROP CONSTRAINT IF EXISTS public_review_usage_reservations_organization_id_organizations_id_fk;
ALTER TABLE public_review_usage_reservations
  ADD CONSTRAINT public_review_usage_reservations_usage_account_id_public_review_usage_accounts_id_fk
    FOREIGN KEY (usage_account_id) REFERENCES public_review_usage_accounts(id),
  ADD CONSTRAINT public_review_usage_reservations_organization_id_organizations_id_fk
    FOREIGN KEY (organization_id) REFERENCES organizations(id) ON DELETE CASCADE;
ALTER TABLE product_entitlements
  DROP CONSTRAINT IF EXISTS product_entitlements_usage_account_id_public_review_usage_accounts_id_fk;
ALTER TABLE product_entitlements
  ADD CONSTRAINT product_entitlements_usage_account_id_public_review_usage_accounts_id_fk
  FOREIGN KEY (usage_account_id) REFERENCES public_review_usage_accounts(id) ON DELETE RESTRICT;
ALTER TABLE cafe_restaurant_profiles
  DROP CONSTRAINT IF EXISTS cafe_restaurant_profiles_public_review_usage_account_id_public_review_usage_accounts_id_fk;
ALTER TABLE cafe_restaurant_profiles
  ADD CONSTRAINT cafe_restaurant_profiles_public_review_usage_account_id_public_review_usage_accounts_id_fk
  FOREIGN KEY (public_review_usage_account_id) REFERENCES public_review_usage_accounts(id) ON DELETE SET NULL;
ALTER TABLE cafe_restaurant_review_sessions
  DROP CONSTRAINT IF EXISTS cafe_restaurant_review_sessions_profile_id_cafe_restaurant_profiles_id_fk;
ALTER TABLE cafe_restaurant_review_sessions
  ADD CONSTRAINT cafe_restaurant_review_sessions_profile_id_cafe_restaurant_profiles_id_fk
  FOREIGN KEY (profile_id) REFERENCES cafe_restaurant_profiles(id) ON DELETE CASCADE;
ALTER TABLE cafe_restaurant_menu_items
  DROP CONSTRAINT IF EXISTS cafe_restaurant_menu_items_diet_verified_by_user_id_users_id_fk,
  DROP CONSTRAINT IF EXISTS cafe_restaurant_menu_items_course_role_verified_by_user_id_users_id_fk,
  DROP CONSTRAINT IF EXISTS cafe_restaurant_menu_items_serving_verified_by_user_id_users_id_fk;
ALTER TABLE cafe_restaurant_menu_items
  ADD CONSTRAINT cafe_restaurant_menu_items_diet_verified_by_user_id_users_id_fk
    FOREIGN KEY (diet_verified_by_user_id) REFERENCES users(id) ON DELETE SET NULL,
  ADD CONSTRAINT cafe_restaurant_menu_items_course_role_verified_by_user_id_users_id_fk
    FOREIGN KEY (course_role_verified_by_user_id) REFERENCES users(id) ON DELETE SET NULL,
  ADD CONSTRAINT cafe_restaurant_menu_items_serving_verified_by_user_id_users_id_fk
    FOREIGN KEY (serving_verified_by_user_id) REFERENCES users(id) ON DELETE SET NULL;
ALTER TABLE cafe_restaurant_menu_variants
  DROP CONSTRAINT IF EXISTS cafe_restaurant_menu_variants_serving_verified_by_user_id_users_id_fk;
ALTER TABLE cafe_restaurant_menu_variants
  ADD CONSTRAINT cafe_restaurant_menu_variants_serving_verified_by_user_id_users_id_fk
  FOREIGN KEY (serving_verified_by_user_id) REFERENCES users(id) ON DELETE SET NULL;
ALTER TABLE cafe_restaurant_qr_events
  DROP CONSTRAINT IF EXISTS cafe_restaurant_qr_events_organization_id_organizations_id_fk,
  DROP CONSTRAINT IF EXISTS cafe_restaurant_qr_events_profile_id_cafe_restaurant_profiles_id_fk;
ALTER TABLE cafe_restaurant_qr_events
  ADD CONSTRAINT cafe_restaurant_qr_events_organization_id_organizations_id_fk
    FOREIGN KEY (organization_id) REFERENCES organizations(id) ON DELETE CASCADE,
  ADD CONSTRAINT cafe_restaurant_qr_events_profile_id_cafe_restaurant_profiles_id_fk
    FOREIGN KEY (profile_id) REFERENCES cafe_restaurant_profiles(id) ON DELETE SET NULL;
