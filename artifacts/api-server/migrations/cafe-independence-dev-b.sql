-- DEVELOPMENT ONLY. Reverse dev-a on already converted Development rows.
-- Never insert a conversion marker or run legacy backfill on final-shaped Development.
DO $dev$
BEGIN
  PERFORM set_config('search_path','public, pg_catalog',true);
  PERFORM set_config('lock_timeout','5s',true);
  LOCK TABLE product_entitlements, cafe_restaurant_profiles, redirect_links IN ACCESS EXCLUSIVE MODE;
  ALTER TABLE product_entitlements DROP CONSTRAINT IF EXISTS product_entitlements_pkey,
    DROP CONSTRAINT IF EXISTS product_entitlements_business_id_unique,
    DROP CONSTRAINT IF EXISTS product_entitlements_business_id_fkey,
    DROP CONSTRAINT IF EXISTS product_entitlements_business_id_businesses_id_fk;
  ALTER TABLE product_entitlements ALTER COLUMN business_id DROP NOT NULL,
    ALTER COLUMN usage_account_id SET NOT NULL,
    ADD CONSTRAINT product_entitlements_pkey PRIMARY KEY (usage_account_id),
    ADD CONSTRAINT product_entitlements_business_id_unique UNIQUE (business_id),
    ADD CONSTRAINT product_entitlements_business_id_fkey FOREIGN KEY (business_id) REFERENCES businesses(id) ON DELETE SET NULL;
  DROP INDEX IF EXISTS product_entitlements_usage_account_uidx;
  ALTER TABLE cafe_restaurant_profiles ALTER COLUMN default_language SET NOT NULL,
    ALTER COLUMN default_language SET DEFAULT 'en';
  DROP INDEX IF EXISTS cafe_restaurant_profiles_business_uidx;
  CREATE UNIQUE INDEX cafe_restaurant_profiles_business_uidx ON cafe_restaurant_profiles(business_id) WHERE business_id IS NOT NULL;
  DROP INDEX IF EXISTS redirect_links_qr_campaign_uniq;
  CREATE UNIQUE INDEX redirect_links_qr_campaign_uniq ON redirect_links(campaign_id) WHERE source_type='QR' AND target_type='CAMPAIGN';
END $dev$;
