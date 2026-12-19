-- SELECT-only catalog checks for a future, separately approved release review.
-- No customer/order/usage rows are selected. These queries were not executed
-- as part of Task #452 and do not authorize a Production change.

-- 1. Presence of the relevant tables.
WITH expected(table_name) AS (
  VALUES
    ('public_review_usage_accounts'),
    ('public_review_usage_periods'),
    ('public_review_usage_reservations'),
    ('cafe_restaurant_qr_events'),
    ('cafe_restaurant_review_sessions')
)
SELECT
  e.table_name,
  t.table_name IS NOT NULL AS present
FROM expected e
LEFT JOIN information_schema.tables t
  ON t.table_schema = 'public'
 AND t.table_name = e.table_name
ORDER BY e.table_name;

-- 2. Presence of columns relevant to the staged schema diff.
WITH expected(table_name, column_name) AS (
  VALUES
    ('businesses', 'public_review_usage_account_id'),
    ('organizations', 'cafe_restaurants_limit'),
    ('cafe_restaurant_profiles', 'guest_theme'),
    ('cafe_restaurant_profiles', 'public_review_usage_account_id'),
    ('cafe_restaurant_profiles', 'address'),
    ('cafe_restaurant_profiles', 'phone'),
    ('cafe_restaurant_profiles', 'website'),
    ('cafe_restaurant_profiles', 'instagram_url'),
    ('cafe_restaurant_profiles', 'facebook_url'),
    ('cafe_restaurant_profiles', 'whatsapp_number'),
    ('cafe_restaurant_profiles', 'latitude'),
    ('cafe_restaurant_profiles', 'longitude'),
    ('cafe_restaurant_profiles', 'place_image_url'),
    ('cafe_restaurant_profiles', 'default_language'),
    ('cafe_restaurant_profiles', 'google_place_id'),
    ('cafe_restaurant_profiles', 'published_google_place_id'),
    ('cafe_restaurant_profiles', 'google_place_id_source'),
    ('cafe_restaurant_profiles', 'google_rating'),
    ('cafe_restaurant_profiles', 'google_review_count'),
    ('cafe_restaurant_profiles', 'google_metrics_source'),
    ('cafe_restaurant_profiles', 'google_data_observed_at'),
    ('cafe_restaurant_profiles', 'google_place_verified_at'),
    ('cafe_restaurant_profiles', 'disabled_at'),
    ('cafe_restaurant_profiles', 'operating_hours'),
    ('cafe_restaurant_menu_items', 'diet_verified_by_user_id'),
    ('cafe_restaurant_menu_items', 'diet_verified_at'),
    ('cafe_restaurant_menu_items', 'course_role'),
    ('cafe_restaurant_menu_items', 'course_role_verified_by_user_id'),
    ('cafe_restaurant_menu_items', 'course_role_verified_at'),
    ('cafe_restaurant_menu_items', 'serves_people_min'),
    ('cafe_restaurant_menu_items', 'serves_people_max'),
    ('cafe_restaurant_menu_items', 'serving_note'),
    ('cafe_restaurant_menu_items', 'serving_source_fingerprint'),
    ('cafe_restaurant_menu_items', 'serving_verified_by_user_id'),
    ('cafe_restaurant_menu_items', 'serving_verified_at'),
    ('cafe_restaurant_menu_variants', 'serves_people_min'),
    ('cafe_restaurant_menu_variants', 'serves_people_max'),
    ('cafe_restaurant_menu_variants', 'serving_note'),
    ('cafe_restaurant_menu_variants', 'serving_source_fingerprint'),
    ('cafe_restaurant_menu_variants', 'serving_verified_by_user_id'),
    ('cafe_restaurant_menu_variants', 'serving_verified_at'),
    ('product_entitlements', 'usage_account_id'),
    ('redirect_links', 'target_type'),
    ('redirect_links', 'cafe_profile_id'),
    ('redirect_links', 'retired_at'),
    ('review_generation_reservations', 'cafe_profile_id')
)
SELECT
  e.table_name,
  e.column_name,
  c.column_name IS NOT NULL AS present
FROM expected e
LEFT JOIN information_schema.columns c
  ON c.table_schema = 'public'
 AND c.table_name = e.table_name
 AND c.column_name = e.column_name
ORDER BY e.table_name, e.column_name;

-- 3. Enum labels used by Cafe and redirect targets.
SELECT
  t.typname AS enum_name,
  e.enumlabel AS enum_label,
  e.enumsortorder
FROM pg_type t
JOIN pg_namespace n ON n.oid = t.typnamespace
JOIN pg_enum e ON e.enumtypid = t.oid
WHERE n.nspname = 'public'
  AND t.typname IN ('redirect_target', 'cafe_menu_course')
ORDER BY t.typname, e.enumsortorder;

-- 4. Delete actions for legacy/replacement Business foreign keys.
SELECT
  c.conrelid::regclass::text AS table_name,
  c.conname AS constraint_name,
  CASE c.confdeltype
    WHEN 'a' THEN 'NO ACTION'
    WHEN 'r' THEN 'RESTRICT'
    WHEN 'c' THEN 'CASCADE'
    WHEN 'n' THEN 'SET NULL'
    WHEN 'd' THEN 'SET DEFAULT'
    ELSE c.confdeltype::text
  END AS on_delete,
  pg_get_constraintdef(c.oid) AS definition
FROM pg_constraint c
WHERE c.contype = 'f'
  AND c.conname IN (
    'cafe_restaurant_profiles_business_id_fkey',
    'cafe_restaurant_profiles_business_id_businesses_id_fk',
    'product_entitlements_business_id_fkey',
    'product_entitlements_business_id_businesses_id_fk'
  )
ORDER BY c.conrelid::regclass::text, c.conname;
