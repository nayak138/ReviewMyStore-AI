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
 (SELECT count(*) FROM product_orders WHERE mode='LIVE' AND (
    payment_status IN ('AUTHORIZED','REVIEW_REQUIRED')
    OR (payment_status='PAID' AND provisioning_status<>'READY')
    OR (
      payment_status IN ('PENDING','FAILED')
      AND NOT (
        payment_id IS NULL
        AND provisioning_status='PENDING'
        AND business_id IS NULL
        AND campaign_id IS NULL
        AND lease_until IS NULL
        AND (
          personal_data_scrubbed_at IS NOT NULL
          OR (
            razorpay_order_id IS NOT NULL
            AND issue IS NULL
            AND reconciliation_checked_at IS NOT NULL
            AND reconciliation_checked_at >= updated_at
            AND reconciliation_checked_at >= now() - interval '6 hours'
          )
          OR (
            payment_status='PENDING'
            AND razorpay_order_id IS NULL
            AND issue='PAYMENT_ORDER_SETUP_PENDING'
            AND id = ANY(ARRAY[
              '034280c4-caa7-489a-8cef-35aebcaa2eac',
              '50723c36-c00a-4006-a846-e0ece6a027eb',
              'cae9cd08-abcc-4386-83ea-4997934b875b',
              '6e9ebb60-0dae-4aa2-974e-ab8e4fcda13d',
              '6b7da852-e5a5-4ad9-a92f-bae4a01162f0',
              'ab68c7a5-cc6f-4316-b5d5-1d021579ac18',
              '53192214-a7c7-45b3-9a65-8fd30b6ad4e6'
            ])
          )
        )
      )
    ))) AS stop_orders,
 (SELECT count(*) FROM product_orders WHERE mode='LIVE'
    AND payment_status IN ('PENDING','FAILED')
    AND payment_id IS NULL AND provisioning_status='PENDING'
    AND business_id IS NULL AND campaign_id IS NULL AND lease_until IS NULL) AS reconciled_historical_orders,
 (SELECT count(*) FROM product_orders o LEFT JOIN product_entitlements e ON e.order_id=o.id
    WHERE o.payment_status='PAID' AND o.provisioning_status='READY' AND e.order_id IS NULL) AS stop_missing,
 (SELECT count(*) FROM product_entitlements e LEFT JOIN product_orders o ON o.id=e.order_id
    WHERE o.mode IS DISTINCT FROM e.mode OR o.business_id IS DISTINCT FROM e.business_id) AS stop_mappings,
 (SELECT count(*) FROM cafe_restaurant_profiles p LEFT JOIN businesses b ON p.business_id=b.id
    WHERE p.organization_id IS DISTINCT FROM b.organization_id) AS stop_profiles;
