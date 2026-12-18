-- Apply with a single transaction and stop-on-error. Maintenance window required.
SET LOCAL lock_timeout = '5s';
SET LOCAL search_path = public, pg_catalog;
LOCK TABLE organizations, businesses, campaigns, redirect_links, product_entitlements,
 cafe_restaurant_profiles, business_usage_periods, business_usage_reservations,
 review_generation_reservations IN ACCESS EXCLUSIVE MODE;
DO $migration$
DECLARE initial boolean := NOT EXISTS (SELECT FROM information_schema.columns WHERE table_schema='public' AND table_name='product_entitlements' AND column_name='usage_account_id');
BEGIN
IF initial AND (EXISTS (SELECT FROM review_generation_reservations WHERE status='PENDING') OR
 EXISTS (SELECT FROM business_usage_reservations WHERE metric='PUBLIC_AI_GENERATIONS' AND status='PENDING') OR
 EXISTS (SELECT FROM business_usage_periods WHERE metric='PUBLIC_AI_GENERATIONS' AND reserved<>0)) THEN
 RAISE EXCEPTION 'Drain legacy pending generation and usage reservations before cutover';
END IF;
IF EXISTS (SELECT FROM cafe_restaurant_profiles p JOIN businesses b ON b.id=p.business_id WHERE b.organization_id<>p.organization_id) THEN RAISE EXCEPTION 'Cross-organization Cafe'; END IF;
IF NOT EXISTS (SELECT FROM information_schema.columns WHERE table_schema='public' AND table_name='organizations' AND column_name='cafe_restaurants_limit') THEN
 ALTER TABLE organizations ADD COLUMN cafe_restaurants_limit integer NOT NULL DEFAULT 0;
 UPDATE organizations o SET cafe_restaurants_limit=(SELECT count(*) FROM cafe_restaurant_profiles p WHERE p.organization_id=o.id);
END IF;
ALTER TABLE cafe_restaurant_profiles ADD COLUMN IF NOT EXISTS guest_theme jsonb;

IF to_regtype('redirect_target') IS NULL THEN CREATE TYPE "public"."redirect_target" AS ENUM('CAMPAIGN', 'CAFE'); END IF;
IF to_regtype('cafe_menu_course') IS NULL THEN CREATE TYPE "public"."cafe_menu_course" AS ENUM('STARTER', 'MAIN', 'SIDE', 'BEVERAGE', 'DESSERT'); END IF;
ALTER TABLE "businesses" ADD COLUMN IF NOT EXISTS "public_review_usage_account_id" text;
ALTER TABLE "redirect_links" ADD COLUMN IF NOT EXISTS "target_type" "redirect_target" DEFAULT 'CAMPAIGN' NOT NULL;
ALTER TABLE "redirect_links" ADD COLUMN IF NOT EXISTS "cafe_profile_id" text;
ALTER TABLE "redirect_links" ADD COLUMN IF NOT EXISTS "retired_at" timestamp with time zone;
ALTER TABLE "review_generation_reservations" ADD COLUMN IF NOT EXISTS "cafe_profile_id" text;
CREATE TABLE IF NOT EXISTS "public_review_usage_accounts" (
	"id" text PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
CREATE TABLE IF NOT EXISTS "public_review_usage_periods" (
	"id" text PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"usage_account_id" text NOT NULL,
	"organization_id" text NOT NULL,
	"period_start" timestamp with time zone NOT NULL,
	"period_end" timestamp with time zone NOT NULL,
	"limit" integer NOT NULL,
	"used" integer DEFAULT 0 NOT NULL,
	"reserved" integer DEFAULT 0 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "public_review_usage_periods_counts_check" CHECK ("public_review_usage_periods"."limit" >= 0 AND "public_review_usage_periods"."used" >= 0 AND "public_review_usage_periods"."reserved" >= 0 AND "public_review_usage_periods"."period_end" > "public_review_usage_periods"."period_start")
);
CREATE TABLE IF NOT EXISTS "public_review_usage_reservations" (
	"id" text PRIMARY KEY NOT NULL,
	"usage_account_id" text NOT NULL,
	"organization_id" text NOT NULL,
	"period_start" timestamp with time zone NOT NULL,
	"amount" integer NOT NULL,
	"status" text DEFAULT 'PENDING' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "public_review_usage_reservations_amount_check" CHECK ("public_review_usage_reservations"."amount" > 0),
	CONSTRAINT "public_review_usage_reservations_status_check" CHECK ("public_review_usage_reservations"."status" IN ('PENDING', 'SUCCEEDED', 'FAILED'))
);
ALTER TABLE "product_entitlements" ADD COLUMN IF NOT EXISTS "usage_account_id" text;
ALTER TABLE "cafe_restaurant_profiles" ADD COLUMN IF NOT EXISTS "public_review_usage_account_id" text;
ALTER TABLE "cafe_restaurant_profiles" ADD COLUMN IF NOT EXISTS "address" text;
ALTER TABLE "cafe_restaurant_profiles" ADD COLUMN IF NOT EXISTS "phone" text;
ALTER TABLE "cafe_restaurant_profiles" ADD COLUMN IF NOT EXISTS "website" text;
ALTER TABLE "cafe_restaurant_profiles" ADD COLUMN IF NOT EXISTS "instagram_url" text;
ALTER TABLE "cafe_restaurant_profiles" ADD COLUMN IF NOT EXISTS "facebook_url" text;
ALTER TABLE "cafe_restaurant_profiles" ADD COLUMN IF NOT EXISTS "whatsapp_number" text;
ALTER TABLE "cafe_restaurant_profiles" ADD COLUMN IF NOT EXISTS "latitude" double precision;
ALTER TABLE "cafe_restaurant_profiles" ADD COLUMN IF NOT EXISTS "longitude" double precision;
ALTER TABLE "cafe_restaurant_profiles" ADD COLUMN IF NOT EXISTS "place_image_url" text;
ALTER TABLE "cafe_restaurant_profiles" ADD COLUMN IF NOT EXISTS "default_language" text;
ALTER TABLE "cafe_restaurant_profiles" ADD COLUMN IF NOT EXISTS "google_place_id" text;
ALTER TABLE "cafe_restaurant_profiles" ADD COLUMN IF NOT EXISTS "published_google_place_id" text;
ALTER TABLE "cafe_restaurant_profiles" ADD COLUMN IF NOT EXISTS "google_place_id_source" text DEFAULT 'LEGACY_UNKNOWN' NOT NULL;
ALTER TABLE "cafe_restaurant_profiles" ADD COLUMN IF NOT EXISTS "google_rating" double precision;
ALTER TABLE "cafe_restaurant_profiles" ADD COLUMN IF NOT EXISTS "google_review_count" integer;
ALTER TABLE "cafe_restaurant_profiles" ADD COLUMN IF NOT EXISTS "google_metrics_source" text DEFAULT 'LEGACY_UNVERIFIED' NOT NULL;
ALTER TABLE "cafe_restaurant_profiles" ADD COLUMN IF NOT EXISTS "google_data_observed_at" timestamp with time zone;
ALTER TABLE "cafe_restaurant_profiles" ADD COLUMN IF NOT EXISTS "google_place_verified_at" timestamp with time zone;
ALTER TABLE "cafe_restaurant_profiles" ADD COLUMN IF NOT EXISTS "disabled_at" timestamp with time zone;
ALTER TABLE "cafe_restaurant_profiles" ADD COLUMN IF NOT EXISTS "operating_hours" jsonb;
CREATE TABLE IF NOT EXISTS "cafe_restaurant_review_sessions" (
	"id" text PRIMARY KEY NOT NULL,
	"profile_id" text NOT NULL,
	"generation_count" integer DEFAULT 0 NOT NULL,
	"last_review_text" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "cafe_restaurant_review_sessions_generation_count_check" CHECK ("cafe_restaurant_review_sessions"."generation_count" >= 0 AND "cafe_restaurant_review_sessions"."generation_count" <= 3)
);
ALTER TABLE "cafe_restaurant_menu_items" ADD COLUMN IF NOT EXISTS "diet_verified_by_user_id" text;
ALTER TABLE "cafe_restaurant_menu_items" ADD COLUMN IF NOT EXISTS "diet_verified_at" timestamp with time zone;
ALTER TABLE "cafe_restaurant_menu_items" ADD COLUMN IF NOT EXISTS "course_role" "cafe_menu_course";
ALTER TABLE "cafe_restaurant_menu_items" ADD COLUMN IF NOT EXISTS "course_role_verified_by_user_id" text;
ALTER TABLE "cafe_restaurant_menu_items" ADD COLUMN IF NOT EXISTS "course_role_verified_at" timestamp with time zone;
ALTER TABLE "cafe_restaurant_menu_items" ADD COLUMN IF NOT EXISTS "serves_people_min" integer;
ALTER TABLE "cafe_restaurant_menu_items" ADD COLUMN IF NOT EXISTS "serves_people_max" integer;
ALTER TABLE "cafe_restaurant_menu_items" ADD COLUMN IF NOT EXISTS "serving_note" text;
ALTER TABLE "cafe_restaurant_menu_items" ADD COLUMN IF NOT EXISTS "serving_source_fingerprint" text;
ALTER TABLE "cafe_restaurant_menu_items" ADD COLUMN IF NOT EXISTS "serving_verified_by_user_id" text;
ALTER TABLE "cafe_restaurant_menu_items" ADD COLUMN IF NOT EXISTS "serving_verified_at" timestamp with time zone;
ALTER TABLE "cafe_restaurant_menu_variants" ADD COLUMN IF NOT EXISTS "serves_people_min" integer;
ALTER TABLE "cafe_restaurant_menu_variants" ADD COLUMN IF NOT EXISTS "serves_people_max" integer;
ALTER TABLE "cafe_restaurant_menu_variants" ADD COLUMN IF NOT EXISTS "serving_note" text;
ALTER TABLE "cafe_restaurant_menu_variants" ADD COLUMN IF NOT EXISTS "serving_source_fingerprint" text;
ALTER TABLE "cafe_restaurant_menu_variants" ADD COLUMN IF NOT EXISTS "serving_verified_by_user_id" text;
ALTER TABLE "cafe_restaurant_menu_variants" ADD COLUMN IF NOT EXISTS "serving_verified_at" timestamp with time zone;
CREATE TABLE IF NOT EXISTS "cafe_restaurant_qr_events" (
	"id" text PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" text NOT NULL,
	"profile_id" text,
	"profile_id_snapshot" text NOT NULL,
	"cafe_name_snapshot" text NOT NULL,
	"cafe_slug_snapshot" text NOT NULL,
	"redirect_link_id" text,
	"code_snapshot" text NOT NULL,
	"redirect_success" text NOT NULL,
	"referrer" text,
	"user_agent" text,
	"country" text,
	"region" text,
	"city" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
ALTER TABLE cafe_restaurant_profiles ALTER COLUMN business_id DROP NOT NULL;
ALTER TABLE redirect_links ALTER COLUMN campaign_id DROP NOT NULL;
ALTER TABLE review_generation_reservations ALTER COLUMN campaign_id DROP NOT NULL;
IF initial THEN
 UPDATE businesses SET public_review_usage_account_id=gen_random_uuid()::text WHERE public_review_usage_account_id IS NULL;
 INSERT INTO public_review_usage_accounts(id,organization_id) SELECT public_review_usage_account_id,organization_id FROM businesses;
 UPDATE cafe_restaurant_profiles p SET public_review_usage_account_id=b.public_review_usage_account_id,
  address=coalesce(p.address,b.address),
  phone=coalesce(p.phone,b.phone),
  website=coalesce(p.website,b.website),
  instagram_url=coalesce(p.instagram_url,b.instagram_url),
  facebook_url=coalesce(p.facebook_url,b.facebook_url),
  whatsapp_number=coalesce(p.whatsapp_number,b.whatsapp_number),
  latitude=coalesce(p.latitude,b.latitude),
  longitude=coalesce(p.longitude,b.longitude),
  place_image_url=coalesce(p.place_image_url,b.place_image_url),
  google_place_id=coalesce(p.google_place_id,b.google_place_id),
  default_language=coalesce(p.default_language,b.default_language,'en'),
  google_rating=coalesce(p.google_rating,CASE WHEN p.google_place_id IS NULL OR p.google_place_id=b.google_place_id THEN b.google_rating END),
  google_review_count=coalesce(p.google_review_count,CASE WHEN p.google_place_id IS NULL OR p.google_place_id=b.google_place_id THEN b.google_review_count END),
  published_google_place_id=coalesce(p.published_google_place_id,p.published_snapshot#>>'{businessContact,googlePlaceId}',CASE WHEN p.status='PUBLISHED' THEN b.google_place_id END)
 FROM businesses b WHERE p.business_id=b.id;
 UPDATE cafe_restaurant_profiles SET default_language='en' WHERE default_language IS NULL;
 ALTER TABLE cafe_restaurant_profiles ALTER COLUMN default_language SET NOT NULL, ALTER COLUMN default_language SET DEFAULT 'en';
 IF EXISTS (SELECT FROM (SELECT organization_id,business_id FROM business_usage_periods WHERE metric='PUBLIC_AI_GENERATIONS' UNION ALL SELECT organization_id,business_id FROM business_usage_reservations WHERE metric='PUBLIC_AI_GENERATIONS') u LEFT JOIN businesses b ON b.id=u.business_id WHERE b.organization_id IS DISTINCT FROM u.organization_id) THEN RAISE EXCEPTION 'Unresolved historical review owner'; END IF;
 INSERT INTO public_review_usage_periods(id,usage_account_id,organization_id,period_start,period_end,"limit",used,reserved,created_at,updated_at)
 SELECT u.id,b.public_review_usage_account_id,u.organization_id,u.period_start,u.period_end,u."limit",u.used,u.reserved,u.created_at,u.updated_at FROM business_usage_periods u JOIN businesses b ON b.id=u.business_id WHERE u.metric='PUBLIC_AI_GENERATIONS';
 INSERT INTO public_review_usage_reservations(id,usage_account_id,organization_id,period_start,amount,status,created_at,updated_at)
 SELECT u.id,b.public_review_usage_account_id,u.organization_id,u.period_start,u.amount,u.status,u.created_at,u.updated_at FROM business_usage_reservations u JOIN businesses b ON b.id=u.business_id WHERE u.metric='PUBLIC_AI_GENERATIONS';
 UPDATE product_entitlements e SET usage_account_id=b.public_review_usage_account_id FROM businesses b WHERE b.id=e.business_id;
 ALTER TABLE product_entitlements DROP CONSTRAINT product_entitlements_pkey, ALTER COLUMN business_id DROP NOT NULL, ADD PRIMARY KEY(usage_account_id);
END IF;

ALTER TABLE organizations DROP CONSTRAINT IF EXISTS "organizations_cafe_restaurants_limit_check", ADD CONSTRAINT "organizations_cafe_restaurants_limit_check" CHECK ("organizations"."cafe_restaurants_limit" >= 0);
ALTER TABLE redirect_links DROP CONSTRAINT IF EXISTS "redirect_links_target_check", ADD CONSTRAINT "redirect_links_target_check" CHECK ((
        ("redirect_links"."retired_at" IS NULL AND (
          ("redirect_links"."target_type" = 'CAMPAIGN' AND "redirect_links"."campaign_id" IS NOT NULL AND "redirect_links"."cafe_profile_id" IS NULL)
          OR ("redirect_links"."target_type" = 'CAFE' AND "redirect_links"."campaign_id" IS NULL AND "redirect_links"."cafe_profile_id" IS NOT NULL)
        ))
        OR ("redirect_links"."retired_at" IS NOT NULL AND "redirect_links"."target_type" = 'CAFE' AND "redirect_links"."active" = false AND "redirect_links"."campaign_id" IS NULL AND "redirect_links"."cafe_profile_id" IS NULL)
      ));
ALTER TABLE review_generation_reservations DROP CONSTRAINT IF EXISTS "review_generation_reservations_exactly_one_target_check", ADD CONSTRAINT "review_generation_reservations_exactly_one_target_check" CHECK (("review_generation_reservations"."campaign_id" IS NOT NULL AND "review_generation_reservations"."cafe_profile_id" IS NULL) OR ("review_generation_reservations"."campaign_id" IS NULL AND "review_generation_reservations"."cafe_profile_id" IS NOT NULL));
ALTER TABLE product_entitlements DROP CONSTRAINT IF EXISTS "product_entitlements_business_id_unique", ADD CONSTRAINT "product_entitlements_business_id_unique" UNIQUE("business_id");
ALTER TABLE cafe_restaurant_profiles DROP CONSTRAINT IF EXISTS "cafe_restaurant_profiles_google_rating_check", ADD CONSTRAINT "cafe_restaurant_profiles_google_rating_check" CHECK ("cafe_restaurant_profiles"."google_rating" IS NULL OR ("cafe_restaurant_profiles"."google_rating" >= 1 AND "cafe_restaurant_profiles"."google_rating" <= 5));
ALTER TABLE cafe_restaurant_profiles DROP CONSTRAINT IF EXISTS "cafe_restaurant_profiles_google_review_count_check", ADD CONSTRAINT "cafe_restaurant_profiles_google_review_count_check" CHECK ("cafe_restaurant_profiles"."google_review_count" IS NULL OR "cafe_restaurant_profiles"."google_review_count" >= 0);
ALTER TABLE cafe_restaurant_profiles DROP CONSTRAINT IF EXISTS "cafe_restaurant_profiles_google_place_id_source_check", ADD CONSTRAINT "cafe_restaurant_profiles_google_place_id_source_check" CHECK ("cafe_restaurant_profiles"."google_place_id_source" IN ('MANUAL', 'GOOGLE_PLACES_RESPONSE', 'LEGACY_UNKNOWN'));
ALTER TABLE cafe_restaurant_profiles DROP CONSTRAINT IF EXISTS "cafe_restaurant_profiles_google_metrics_source_check", ADD CONSTRAINT "cafe_restaurant_profiles_google_metrics_source_check" CHECK ("cafe_restaurant_profiles"."google_metrics_source" IN ('GOOGLE_PLACES_RESPONSE', 'LEGACY_UNVERIFIED'));
ALTER TABLE cafe_restaurant_menu_items DROP CONSTRAINT IF EXISTS "cafe_restaurant_menu_items_serves_range_check", ADD CONSTRAINT "cafe_restaurant_menu_items_serves_range_check" CHECK (("cafe_restaurant_menu_items"."serves_people_min" IS NULL AND "cafe_restaurant_menu_items"."serves_people_max" IS NULL) OR ("cafe_restaurant_menu_items"."serves_people_min" IS NOT NULL AND "cafe_restaurant_menu_items"."serves_people_max" IS NOT NULL AND "cafe_restaurant_menu_items"."serves_people_min" BETWEEN 1 AND 50 AND "cafe_restaurant_menu_items"."serves_people_max" BETWEEN "cafe_restaurant_menu_items"."serves_people_min" AND 50));
ALTER TABLE cafe_restaurant_menu_variants DROP CONSTRAINT IF EXISTS "cafe_restaurant_menu_variants_serves_range_check", ADD CONSTRAINT "cafe_restaurant_menu_variants_serves_range_check" CHECK (("cafe_restaurant_menu_variants"."serves_people_min" IS NULL AND "cafe_restaurant_menu_variants"."serves_people_max" IS NULL) OR ("cafe_restaurant_menu_variants"."serves_people_min" IS NOT NULL AND "cafe_restaurant_menu_variants"."serves_people_max" IS NOT NULL AND "cafe_restaurant_menu_variants"."serves_people_min" BETWEEN 1 AND 50 AND "cafe_restaurant_menu_variants"."serves_people_max" BETWEEN "cafe_restaurant_menu_variants"."serves_people_min" AND 50));
CREATE UNIQUE INDEX IF NOT EXISTS "businesses_public_review_usage_account_uidx" ON "businesses" USING btree ("public_review_usage_account_id") WHERE "businesses"."public_review_usage_account_id" IS NOT NULL;
CREATE INDEX IF NOT EXISTS "redirect_links_cafe_profile_id_idx" ON "redirect_links" USING btree ("cafe_profile_id");
DROP INDEX IF EXISTS "redirect_links_qr_campaign_uniq";
CREATE UNIQUE INDEX IF NOT EXISTS "redirect_links_qr_campaign_uniq" ON "redirect_links" USING btree ("campaign_id") WHERE "redirect_links"."source_type" = 'QR' AND "redirect_links"."target_type" = 'CAMPAIGN';
CREATE UNIQUE INDEX IF NOT EXISTS "redirect_links_qr_cafe_profile_uniq" ON "redirect_links" USING btree ("cafe_profile_id") WHERE "redirect_links"."source_type" = 'QR' AND "redirect_links"."target_type" = 'CAFE' AND "redirect_links"."retired_at" IS NULL;
CREATE INDEX IF NOT EXISTS "public_review_usage_accounts_organization_idx" ON "public_review_usage_accounts" USING btree ("organization_id");
CREATE UNIQUE INDEX IF NOT EXISTS "public_review_usage_periods_account_start_idx" ON "public_review_usage_periods" USING btree ("usage_account_id","period_start");
CREATE INDEX IF NOT EXISTS "public_review_usage_periods_organization_idx" ON "public_review_usage_periods" USING btree ("organization_id");
CREATE INDEX IF NOT EXISTS "public_review_usage_reservations_account_idx" ON "public_review_usage_reservations" USING btree ("usage_account_id","created_at");
CREATE INDEX IF NOT EXISTS "public_review_usage_reservations_status_idx" ON "public_review_usage_reservations" USING btree ("status");
CREATE INDEX IF NOT EXISTS "public_review_usage_reservations_cleanup_idx" ON "public_review_usage_reservations" USING btree ("status","updated_at");
DROP INDEX IF EXISTS "cafe_restaurant_profiles_business_uidx";
CREATE UNIQUE INDEX IF NOT EXISTS "cafe_restaurant_profiles_business_uidx" ON "cafe_restaurant_profiles" USING btree ("business_id") WHERE "cafe_restaurant_profiles"."business_id" IS NOT NULL;
CREATE INDEX IF NOT EXISTS "cafe_restaurant_review_sessions_profile_idx" ON "cafe_restaurant_review_sessions" USING btree ("profile_id");
CREATE INDEX IF NOT EXISTS "cafe_restaurant_qr_events_org_created_idx" ON "cafe_restaurant_qr_events" USING btree ("organization_id","created_at");
CREATE INDEX IF NOT EXISTS "cafe_restaurant_qr_events_profile_created_idx" ON "cafe_restaurant_qr_events" USING btree ("profile_id_snapshot","created_at");
ALTER TABLE "businesses" DROP CONSTRAINT IF EXISTS "businesses_public_review_usage_account_id_public_review_usage_accounts_id_fk";
ALTER TABLE "businesses" ADD CONSTRAINT "businesses_public_review_usage_account_id_public_review_usage_accounts_id_fk" FOREIGN KEY ("public_review_usage_account_id") REFERENCES "public"."public_review_usage_accounts"("id") ON DELETE set null ON UPDATE no action;
ALTER TABLE "redirect_links" DROP CONSTRAINT IF EXISTS "redirect_links_cafe_profile_id_cafe_restaurant_profiles_id_fk";
ALTER TABLE "redirect_links" ADD CONSTRAINT "redirect_links_cafe_profile_id_cafe_restaurant_profiles_id_fk" FOREIGN KEY ("cafe_profile_id") REFERENCES "public"."cafe_restaurant_profiles"("id") ON DELETE restrict ON UPDATE no action;
ALTER TABLE "public_review_usage_accounts" DROP CONSTRAINT IF EXISTS "public_review_usage_accounts_organization_id_organizations_id_fk";
ALTER TABLE "public_review_usage_accounts" ADD CONSTRAINT "public_review_usage_accounts_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE cascade ON UPDATE no action;
ALTER TABLE "public_review_usage_periods" DROP CONSTRAINT IF EXISTS "public_review_usage_periods_usage_account_id_public_review_usage_accounts_id_fk";
ALTER TABLE "public_review_usage_periods" ADD CONSTRAINT "public_review_usage_periods_usage_account_id_public_review_usage_accounts_id_fk" FOREIGN KEY ("usage_account_id") REFERENCES "public"."public_review_usage_accounts"("id") ON DELETE no action ON UPDATE no action;
ALTER TABLE "public_review_usage_periods" DROP CONSTRAINT IF EXISTS "public_review_usage_periods_organization_id_organizations_id_fk";
ALTER TABLE "public_review_usage_periods" ADD CONSTRAINT "public_review_usage_periods_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE cascade ON UPDATE no action;
ALTER TABLE "public_review_usage_reservations" DROP CONSTRAINT IF EXISTS "public_review_usage_reservations_usage_account_id_public_review_usage_accounts_id_fk";
ALTER TABLE "public_review_usage_reservations" ADD CONSTRAINT "public_review_usage_reservations_usage_account_id_public_review_usage_accounts_id_fk" FOREIGN KEY ("usage_account_id") REFERENCES "public"."public_review_usage_accounts"("id") ON DELETE no action ON UPDATE no action;
ALTER TABLE "public_review_usage_reservations" DROP CONSTRAINT IF EXISTS "public_review_usage_reservations_organization_id_organizations_id_fk";
ALTER TABLE "public_review_usage_reservations" ADD CONSTRAINT "public_review_usage_reservations_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE cascade ON UPDATE no action;
ALTER TABLE "product_entitlements" DROP CONSTRAINT IF EXISTS "product_entitlements_usage_account_id_public_review_usage_accounts_id_fk";
ALTER TABLE "product_entitlements" ADD CONSTRAINT "product_entitlements_usage_account_id_public_review_usage_accounts_id_fk" FOREIGN KEY ("usage_account_id") REFERENCES "public"."public_review_usage_accounts"("id") ON DELETE restrict ON UPDATE no action;
ALTER TABLE "product_entitlements" DROP CONSTRAINT IF EXISTS "product_entitlements_business_id_businesses_id_fk";
ALTER TABLE "product_entitlements" ADD CONSTRAINT "product_entitlements_business_id_businesses_id_fk" FOREIGN KEY ("business_id") REFERENCES "public"."businesses"("id") ON DELETE set null ON UPDATE no action;
ALTER TABLE "cafe_restaurant_profiles" DROP CONSTRAINT IF EXISTS "cafe_restaurant_profiles_business_id_businesses_id_fk";
ALTER TABLE "cafe_restaurant_profiles" ADD CONSTRAINT "cafe_restaurant_profiles_business_id_businesses_id_fk" FOREIGN KEY ("business_id") REFERENCES "public"."businesses"("id") ON DELETE set null ON UPDATE no action;
ALTER TABLE "cafe_restaurant_profiles" DROP CONSTRAINT IF EXISTS "cafe_restaurant_profiles_public_review_usage_account_id_public_review_usage_accounts_id_fk";
ALTER TABLE "cafe_restaurant_profiles" ADD CONSTRAINT "cafe_restaurant_profiles_public_review_usage_account_id_public_review_usage_accounts_id_fk" FOREIGN KEY ("public_review_usage_account_id") REFERENCES "public"."public_review_usage_accounts"("id") ON DELETE set null ON UPDATE no action;
ALTER TABLE "cafe_restaurant_review_sessions" DROP CONSTRAINT IF EXISTS "cafe_restaurant_review_sessions_profile_id_cafe_restaurant_profiles_id_fk";
ALTER TABLE "cafe_restaurant_review_sessions" ADD CONSTRAINT "cafe_restaurant_review_sessions_profile_id_cafe_restaurant_profiles_id_fk" FOREIGN KEY ("profile_id") REFERENCES "public"."cafe_restaurant_profiles"("id") ON DELETE cascade ON UPDATE no action;
ALTER TABLE "cafe_restaurant_menu_items" DROP CONSTRAINT IF EXISTS "cafe_restaurant_menu_items_diet_verified_by_user_id_users_id_fk";
ALTER TABLE "cafe_restaurant_menu_items" ADD CONSTRAINT "cafe_restaurant_menu_items_diet_verified_by_user_id_users_id_fk" FOREIGN KEY ("diet_verified_by_user_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;
ALTER TABLE "cafe_restaurant_menu_items" DROP CONSTRAINT IF EXISTS "cafe_restaurant_menu_items_course_role_verified_by_user_id_users_id_fk";
ALTER TABLE "cafe_restaurant_menu_items" ADD CONSTRAINT "cafe_restaurant_menu_items_course_role_verified_by_user_id_users_id_fk" FOREIGN KEY ("course_role_verified_by_user_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;
ALTER TABLE "cafe_restaurant_menu_items" DROP CONSTRAINT IF EXISTS "cafe_restaurant_menu_items_serving_verified_by_user_id_users_id_fk";
ALTER TABLE "cafe_restaurant_menu_items" ADD CONSTRAINT "cafe_restaurant_menu_items_serving_verified_by_user_id_users_id_fk" FOREIGN KEY ("serving_verified_by_user_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;
ALTER TABLE "cafe_restaurant_menu_variants" DROP CONSTRAINT IF EXISTS "cafe_restaurant_menu_variants_serving_verified_by_user_id_users_id_fk";
ALTER TABLE "cafe_restaurant_menu_variants" ADD CONSTRAINT "cafe_restaurant_menu_variants_serving_verified_by_user_id_users_id_fk" FOREIGN KEY ("serving_verified_by_user_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;
ALTER TABLE "cafe_restaurant_qr_events" DROP CONSTRAINT IF EXISTS "cafe_restaurant_qr_events_organization_id_organizations_id_fk";
ALTER TABLE "cafe_restaurant_qr_events" ADD CONSTRAINT "cafe_restaurant_qr_events_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE cascade ON UPDATE no action;
ALTER TABLE "cafe_restaurant_qr_events" DROP CONSTRAINT IF EXISTS "cafe_restaurant_qr_events_profile_id_cafe_restaurant_profiles_id_fk";
ALTER TABLE "cafe_restaurant_qr_events" ADD CONSTRAINT "cafe_restaurant_qr_events_profile_id_cafe_restaurant_profiles_id_fk" FOREIGN KEY ("profile_id") REFERENCES "public"."cafe_restaurant_profiles"("id") ON DELETE set null ON UPDATE no action;
IF EXISTS (SELECT FROM businesses b LEFT JOIN public_review_usage_accounts a ON a.id=b.public_review_usage_account_id WHERE b.organization_id IS DISTINCT FROM a.organization_id) OR EXISTS (SELECT FROM cafe_restaurant_profiles p LEFT JOIN public_review_usage_accounts a ON a.id=p.public_review_usage_account_id LEFT JOIN businesses b ON b.id=p.business_id WHERE (p.public_review_usage_account_id IS NOT NULL AND p.organization_id IS DISTINCT FROM a.organization_id) OR (p.business_id IS NOT NULL AND p.public_review_usage_account_id IS DISTINCT FROM b.public_review_usage_account_id)) THEN RAISE EXCEPTION 'Usage account mismatch'; END IF;
INSERT INTO redirect_links(code,source_type,target_type,cafe_profile_id)
 SELECT substr(md5(gen_random_uuid()::text),1,10),'QR','CAFE',p.id FROM cafe_restaurant_profiles p WHERE NOT EXISTS (SELECT FROM redirect_links r WHERE r.cafe_profile_id=p.id AND r.target_type='CAFE' AND r.source_type='QR');
END $migration$;
