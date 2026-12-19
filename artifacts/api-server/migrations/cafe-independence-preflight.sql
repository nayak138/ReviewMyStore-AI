-- SELECT only. Compare this row before expansion, after expansion and after conversion
-- while all writers are paused. All "stop_" values must be zero.
SELECT
 (SELECT count(*) FROM organizations) AS organizations,
 (SELECT sum(businesses_limit) FROM organizations) AS general_allowance,
 (SELECT sum(ai_quota) FROM organizations) AS ai_quota,
 (SELECT count(*) FROM businesses) AS businesses,
 (SELECT count(*) FROM campaigns) AS campaigns,
 (SELECT count(*) FROM redirect_links WHERE campaign_id IS NOT NULL) AS campaign_links,
 (SELECT count(*) FROM cafe_restaurant_profiles) AS profiles,
 (SELECT count(*) FROM cafe_restaurant_profiles WHERE status='PUBLISHED') AS published,
 (SELECT count(*) FROM product_orders) AS orders,
 (SELECT count(*) FROM product_payment_events) AS receipts,
 (SELECT count(*) FROM product_entitlements) AS entitlements,
 (SELECT sum(amount) FROM product_orders WHERE mode='LIVE' AND payment_status='PAID') AS paid_paise,
 (SELECT sum(used) FROM business_usage_periods WHERE metric='PUBLIC_AI_GENERATIONS') AS used,
 (SELECT count(*) FROM review_generation_reservations WHERE status='PENDING') AS stop_generation,
 (SELECT count(*) FROM business_usage_reservations WHERE metric='PUBLIC_AI_GENERATIONS' AND status='PENDING') AS stop_usage,
 (SELECT count(*) FROM business_usage_periods WHERE metric='PUBLIC_AI_GENERATIONS' AND reserved<>0) AS stop_reserved,
 (SELECT count(*) FROM product_orders WHERE mode='LIVE' AND
    (payment_status IN ('PENDING','AUTHORIZED','FAILED','REVIEW_REQUIRED')
    OR (payment_status='PAID' AND provisioning_status<>'READY'))) AS stop_orders,
 (SELECT count(*) FROM product_orders o LEFT JOIN product_entitlements e ON e.order_id=o.id
    WHERE o.payment_status='PAID' AND o.provisioning_status='READY' AND e.order_id IS NULL) AS stop_missing,
 (SELECT count(*) FROM product_entitlements e LEFT JOIN product_orders o ON o.id=e.order_id
    WHERE o.mode IS DISTINCT FROM e.mode OR o.business_id IS DISTINCT FROM e.business_id) AS stop_mappings,
 (SELECT count(*) FROM cafe_restaurant_profiles p LEFT JOIN businesses b ON p.business_id=b.id
    WHERE p.organization_id IS DISTINCT FROM b.organization_id) AS stop_profiles;
