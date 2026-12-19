-- SELECT only. Before contract AND before releasing writers. All results must be zero.
SELECT
 (SELECT count(*) FROM cafe_independence_migration_state WHERE migration_key='cafe-independence-v1')-1 AS marker_delta,
 (SELECT count(*) FROM businesses b LEFT JOIN public_review_usage_accounts a ON a.id=b.public_review_usage_account_id
   WHERE a.organization_id IS DISTINCT FROM b.organization_id) AS invalid_businesses,
 (SELECT count(*) FROM public_review_usage_accounts)-(SELECT count(*) FROM businesses) AS account_delta,
 (SELECT count(*) FROM cafe_restaurant_profiles p LEFT JOIN businesses b ON b.id=p.business_id
   WHERE p.public_review_usage_account_id IS DISTINCT FROM b.public_review_usage_account_id OR p.default_language IS NULL
   OR (SELECT count(*) FROM redirect_links r WHERE r.cafe_profile_id=p.id AND r.target_type='CAFE'
        AND r.source_type='QR' AND r.retired_at IS NULL)<>1) AS invalid_profiles,
 (SELECT count(*) FROM organizations o WHERE o.cafe_restaurants_limit <
    (SELECT count(*) FROM cafe_restaurant_profiles p WHERE p.organization_id=o.id)) AS underallocated,
 (SELECT count(*) FROM product_entitlements e LEFT JOIN businesses b ON b.id=e.business_id
   WHERE e.usage_account_id IS NULL OR e.usage_account_id IS DISTINCT FROM b.public_review_usage_account_id) AS unmapped,
 (SELECT count(*) FROM (SELECT * FROM business_usage_periods WHERE metric='PUBLIC_AI_GENERATIONS') u
   FULL JOIN public_review_usage_periods v USING(id) LEFT JOIN businesses b ON b.id=u.business_id
   WHERE (u.id,b.public_review_usage_account_id,u.organization_id,u.period_start,u.period_end,u."limit",u.used,u.reserved,u.created_at,u.updated_at)
     IS DISTINCT FROM (v.id,v.usage_account_id,v.organization_id,v.period_start,v.period_end,v."limit",v.used,v.reserved,v.created_at,v.updated_at)) AS period_errors,
 (SELECT count(*) FROM (SELECT * FROM business_usage_reservations WHERE metric='PUBLIC_AI_GENERATIONS') u
   FULL JOIN public_review_usage_reservations v USING(id) LEFT JOIN businesses b ON b.id=u.business_id
   WHERE (u.id,b.public_review_usage_account_id,u.organization_id,u.period_start,u.amount,u.status,u.created_at,u.updated_at)
     IS DISTINCT FROM (v.id,v.usage_account_id,v.organization_id,v.period_start,v.amount,v.status,v.created_at,v.updated_at)) AS reservation_errors;
