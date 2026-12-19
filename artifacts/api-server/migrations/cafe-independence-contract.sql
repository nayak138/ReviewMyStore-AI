-- Isolated-rehearsal reference only. Production DDL must be created by Replit
-- Publish from the approved final Drizzle schema. Do not paste this file into
-- a shared or Production database.
--
-- Run only after the backfill marker and all assertions have passed. This
-- changes the entitlement key and removes legacy Business foreign keys only
-- after their replacement ownership mappings have been verified.

SET LOCAL lock_timeout = '5s';
SET LOCAL search_path = public, pg_catalog;

DO $contract$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM cafe_independence_migration_state
    WHERE migration_key = 'cafe-independence-v1'
  ) THEN
    RAISE EXCEPTION 'Cafe Independence data backfill marker is missing';
  END IF;

  IF EXISTS (SELECT 1 FROM product_entitlements WHERE usage_account_id IS NULL)
     OR EXISTS (
       SELECT 1
       FROM product_entitlements e
       JOIN businesses b ON b.id = e.business_id
       WHERE e.usage_account_id IS DISTINCT FROM b.public_review_usage_account_id
     )
     OR EXISTS (
       SELECT 1 FROM cafe_restaurant_profiles
       WHERE default_language IS NULL
     )
     OR EXISTS (
       SELECT 1 FROM organizations o
       WHERE o.cafe_restaurants_limit < (
         SELECT count(*) FROM cafe_restaurant_profiles p WHERE p.organization_id = o.id
       )
     ) THEN
    RAISE EXCEPTION 'Cafe Independence contract assertions failed';
  END IF;
END
$contract$;

ALTER TABLE cafe_restaurant_profiles
  ALTER COLUMN business_id DROP NOT NULL,
  ALTER COLUMN default_language SET DEFAULT 'en',
  ALTER COLUMN default_language SET NOT NULL;
ALTER TABLE product_entitlements
  DROP CONSTRAINT IF EXISTS product_entitlements_pkey;
ALTER TABLE product_entitlements
  ALTER COLUMN business_id DROP NOT NULL,
  ALTER COLUMN usage_account_id SET NOT NULL;

ALTER TABLE product_entitlements
  ADD CONSTRAINT product_entitlements_pkey PRIMARY KEY (usage_account_id);
DROP INDEX IF EXISTS product_entitlements_usage_account_uidx;
ALTER TABLE product_entitlements
  DROP CONSTRAINT IF EXISTS product_entitlements_business_id_unique,
  ADD CONSTRAINT product_entitlements_business_id_unique UNIQUE (business_id);

-- The legacy and generated replacement names have both existed in deployed
-- schemas. Remove both before creating exactly the name used by Drizzle.
ALTER TABLE cafe_restaurant_profiles
  DROP CONSTRAINT IF EXISTS cafe_restaurant_profiles_business_id_fkey,
  DROP CONSTRAINT IF EXISTS cafe_restaurant_profiles_business_id_businesses_id_fk;
ALTER TABLE cafe_restaurant_profiles
  ADD CONSTRAINT cafe_restaurant_profiles_business_id_fkey
  FOREIGN KEY (business_id) REFERENCES businesses(id) ON DELETE SET NULL;

ALTER TABLE product_entitlements
  DROP CONSTRAINT IF EXISTS product_entitlements_business_id_fkey,
  DROP CONSTRAINT IF EXISTS product_entitlements_business_id_businesses_id_fk,
  DROP CONSTRAINT IF EXISTS product_entitlements_usage_account_id_public_review_usage_accounts_id_fk;
ALTER TABLE product_entitlements
  ADD CONSTRAINT product_entitlements_business_id_fkey
    FOREIGN KEY (business_id) REFERENCES businesses(id) ON DELETE SET NULL,
  ADD CONSTRAINT product_entitlements_usage_account_id_public_review_usage_accounts_id_fk
    FOREIGN KEY (usage_account_id) REFERENCES public_review_usage_accounts(id) ON DELETE RESTRICT;

DROP INDEX IF EXISTS redirect_links_qr_campaign_uniq;
CREATE UNIQUE INDEX redirect_links_qr_campaign_uniq
  ON redirect_links(campaign_id)
  WHERE source_type = 'QR' AND target_type = 'CAMPAIGN';
DROP INDEX IF EXISTS cafe_restaurant_profiles_business_uidx;
CREATE UNIQUE INDEX cafe_restaurant_profiles_business_uidx
  ON cafe_restaurant_profiles(business_id)
  WHERE business_id IS NOT NULL;
