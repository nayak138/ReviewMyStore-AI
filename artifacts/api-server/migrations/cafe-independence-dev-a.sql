-- DEVELOPMENT ONLY. Separate approval, backup and exclusive maintenance required.
-- Expected input: populated final-shaped Development, possibly with duplicate FKs.
-- Refuse incompatible data. Do not manufacture missing business mappings.
DO $dev$
BEGIN
  PERFORM set_config('search_path','public, pg_catalog',true);
  PERFORM set_config('lock_timeout','5s',true);
  LOCK TABLE product_entitlements, cafe_restaurant_profiles, redirect_links IN ACCESS EXCLUSIVE MODE;
  IF EXISTS (SELECT FROM product_entitlements WHERE business_id IS NULL OR usage_account_id IS NULL)
     OR EXISTS (SELECT FROM cafe_restaurant_profiles WHERE default_language IS NULL)
  THEN RAISE EXCEPTION 'Development is not reversible to expansion; stop'; END IF;
  CREATE TABLE IF NOT EXISTS cafe_independence_migration_state (
    migration_key text PRIMARY KEY, completed_at timestamptz NOT NULL DEFAULT now()
  );
  ALTER TABLE product_entitlements
    DROP CONSTRAINT IF EXISTS product_entitlements_pkey,
    DROP CONSTRAINT IF EXISTS product_entitlements_business_id_unique,
    DROP CONSTRAINT IF EXISTS product_entitlements_business_id_fkey,
    DROP CONSTRAINT IF EXISTS product_entitlements_business_id_businesses_id_fk;
  ALTER TABLE product_entitlements ALTER COLUMN usage_account_id DROP NOT NULL,
    ADD CONSTRAINT product_entitlements_pkey PRIMARY KEY (business_id),
    ADD CONSTRAINT product_entitlements_business_id_fkey FOREIGN KEY (business_id) REFERENCES businesses(id) ON DELETE RESTRICT;
  CREATE UNIQUE INDEX IF NOT EXISTS product_entitlements_usage_account_uidx
    ON product_entitlements(usage_account_id) WHERE usage_account_id IS NOT NULL;
  ALTER TABLE cafe_restaurant_profiles
    ALTER COLUMN default_language DROP NOT NULL, ALTER COLUMN default_language DROP DEFAULT,
    DROP CONSTRAINT IF EXISTS cafe_restaurant_profiles_business_id_fkey,
    DROP CONSTRAINT IF EXISTS cafe_restaurant_profiles_business_id_businesses_id_fk;
  ALTER TABLE cafe_restaurant_profiles ADD CONSTRAINT cafe_restaurant_profiles_business_id_fkey
    FOREIGN KEY (business_id) REFERENCES businesses(id) ON DELETE SET NULL;
  DROP INDEX IF EXISTS cafe_restaurant_profiles_business_uidx;
  CREATE UNIQUE INDEX cafe_restaurant_profiles_business_uidx ON cafe_restaurant_profiles(business_id);
  DROP INDEX IF EXISTS redirect_links_qr_campaign_uniq;
  CREATE UNIQUE INDEX redirect_links_qr_campaign_uniq ON redirect_links(campaign_id) WHERE source_type='QR';
END $dev$;
