-- Compare sorted rows, not ordinal column position or physical OIDs.
WITH target AS (
  SELECT oid,relname FROM pg_class WHERE relnamespace='public'::regnamespace AND relkind='r'
    AND relname IN ('businesses','organizations','cafe_restaurant_profiles','product_entitlements',
    'redirect_links','review_generation_reservations','cafe_restaurant_menu_items','cafe_restaurant_menu_variants',
    'public_review_usage_accounts','public_review_usage_periods','public_review_usage_reservations',
    'cafe_restaurant_review_sessions','cafe_restaurant_qr_events','cafe_independence_migration_state')
)
SELECT concat_ws('|',relname,'column',attname,format_type(atttypid,atttypmod),attnotnull,
    pg_get_expr(adbin,adrelid)) AS definition FROM target t JOIN pg_attribute ON attrelid=t.oid
    LEFT JOIN pg_attrdef ON adrelid=t.oid AND adnum=attnum WHERE attnum>0 AND NOT attisdropped
UNION ALL SELECT concat_ws('|',relname,'constraint',conname,pg_get_constraintdef(c.oid),convalidated)
  FROM target t JOIN pg_constraint c ON conrelid=t.oid
UNION ALL SELECT concat_ws('|',relname,'index',pg_get_indexdef(indexrelid),indisvalid)
  FROM target t JOIN pg_index ON indrelid=t.oid
UNION ALL SELECT concat_ws('|',typname,'enum',enumlabel,enumsortorder)
  FROM pg_type t JOIN pg_enum ON enumtypid=t.oid WHERE typnamespace='public'::regnamespace
    AND typname IN ('redirect_target','cafe_menu_course')
ORDER BY 1;
