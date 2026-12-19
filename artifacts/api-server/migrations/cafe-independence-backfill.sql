-- One atomic PostgreSQL statement; intended for an approved operator run after
-- the Publish expansion and before the contract Publish. It is DML-only and
-- must not be registered as startup/deploy code. Rehearse before use.
--
-- In Replit, execute this single DO statement in the Production SQL console
-- only after separate release approval. PostgreSQL rolls back the entire DO
-- statement if any assertion fails. Never split it into separate statements.

DO $migration$
DECLARE
  v_migration_key constant text := 'cafe-independence-v1';
  -- Read-only Razorpay provider verification on 2026-12-19 confirmed all 7 legacy
  -- Nov 19-21 PAYMENT_ORDER_SETUP_PENDING orders (14 provider orders via receipt
  -- lookup) have status='created', attempts=0, amount_paid=0, and 0 payments.
  -- Any new or mutated setup-pending order NOT in this list still blocks.
  v_verified_setup_pending_order_ids constant text[] := ARRAY[
    '034280c4-caa7-489a-8cef-35aebcaa2eac',
    '50723c36-c00a-4006-a846-e0ece6a027eb',
    'cae9cd08-abcc-4386-83ea-4997934b875b',
    '6e9ebb60-0dae-4aa2-974e-ab8e4fcda13d',
    '6b7da852-e5a5-4ad9-a92f-bae4a01162f0',
    'ab68c7a5-cc6f-4316-b5d5-1d021579ac18',
    '53192214-a7c7-45b3-9a65-8fd30b6ad4e6'
  ];
BEGIN
  PERFORM set_config('lock_timeout', '5s', true);
  PERFORM set_config('search_path', 'public, pg_catalog', true);

  -- Maintenance must remain in force across commits and through promotion.
  LOCK TABLE organizations, businesses, campaigns, redirect_links, product_entitlements,
    product_orders, product_payment_events,
    cafe_restaurant_profiles, business_usage_periods, business_usage_reservations,
    review_generation_reservations, public_review_usage_accounts,
    public_review_usage_periods, public_review_usage_reservations,
    cafe_independence_migration_state
    IN SHARE ROW EXCLUSIVE MODE;

  IF EXISTS (
    SELECT 1 FROM cafe_independence_migration_state s
    WHERE s.migration_key = v_migration_key
  ) THEN
    RETURN;
  END IF;

  IF EXISTS (SELECT 1 FROM product_entitlements WHERE business_id IS NULL) THEN
    RAISE EXCEPTION 'A legacy product entitlement has no Business mapping';
  END IF;
  IF EXISTS (SELECT FROM public_review_usage_accounts)
     OR EXISTS (SELECT FROM public_review_usage_periods)
     OR EXISTS (SELECT FROM public_review_usage_reservations)
     OR EXISTS (SELECT FROM cafe_restaurant_profiles WHERE business_id IS NULL) THEN
    RAISE EXCEPTION 'Unexpected conversion data without marker; investigate before retry';
  END IF;
  IF EXISTS (SELECT FROM product_orders o LEFT JOIN product_entitlements e ON e.order_id=o.id
    WHERE o.payment_status='PAID' AND o.provisioning_status='READY' AND e.order_id IS NULL) THEN
    RAISE EXCEPTION 'Paid ready order has no entitlement';
  END IF;

  IF EXISTS (SELECT 1 FROM review_generation_reservations WHERE status = 'PENDING')
     OR EXISTS (
       SELECT 1 FROM business_usage_reservations
       WHERE metric = 'PUBLIC_AI_GENERATIONS' AND status = 'PENDING'
     )
     OR EXISTS (
       SELECT 1 FROM business_usage_periods
       WHERE metric = 'PUBLIC_AI_GENERATIONS' AND reserved <> 0
     )
     OR EXISTS (
       SELECT 1 FROM public_review_usage_reservations WHERE status = 'PENDING'
     )
     OR EXISTS (
       SELECT 1 FROM public_review_usage_periods WHERE reserved <> 0
     ) THEN
    RAISE EXCEPTION USING
      ERRCODE = '55000',
      MESSAGE = 'Drain all pending Cafe/public-review generation reservations before conversion';
  END IF;

  -- LIVE orders that are authorized, under review, unsettled in provisioning, or
  -- lack trustworthy provider-reconciliation evidence must block conversion.
  -- Status alone (PENDING/FAILED), missing payment_id, or age alone NEVER clears
  -- an order; each non-terminal LIVE order must be either:
  --   1) provider-verified and scrubbed by abandoned-checkout cleanup, OR
  --   2) freshly reconciled against Razorpay after its latest update (<= 6h), OR
  --   3) one of the explicitly provider-verified legacy setup-pending orders.
  IF EXISTS (
    SELECT 1
    FROM product_orders
    WHERE mode = 'LIVE'
      AND (
        payment_status IN ('AUTHORIZED', 'REVIEW_REQUIRED')
        OR (payment_status = 'PAID' AND provisioning_status <> 'READY')
        OR (
          payment_status IN ('PENDING', 'FAILED')
          AND NOT (
            payment_id IS NULL
            AND provisioning_status = 'PENDING'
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
                payment_status = 'PENDING'
                AND razorpay_order_id IS NULL
                AND issue = 'PAYMENT_ORDER_SETUP_PENDING'
                AND id = ANY(v_verified_setup_pending_order_ids)
              )
            )
          )
        )
      )
  ) THEN
    RAISE EXCEPTION USING
      ERRCODE = '55000',
      MESSAGE = 'Drain/reconcile LIVE checkout and provisioning orders before conversion';
  END IF;

  IF EXISTS (
    SELECT 1 FROM cafe_restaurant_profiles p
    JOIN businesses b ON b.id = p.business_id
    WHERE b.organization_id IS DISTINCT FROM p.organization_id
  ) THEN
    RAISE EXCEPTION 'Cafe and linked Business have different organizations';
  END IF;

  IF EXISTS (
    SELECT 1
    FROM businesses b
    LEFT JOIN public_review_usage_accounts a
      ON a.id = b.public_review_usage_account_id
    WHERE b.public_review_usage_account_id IS NOT NULL
      AND a.organization_id IS DISTINCT FROM b.organization_id
  ) THEN
    RAISE EXCEPTION 'A Business usage account belongs to another organization';
  END IF;

  IF EXISTS (
    SELECT 1
    FROM cafe_restaurant_profiles p
    JOIN businesses b ON b.id = p.business_id
    WHERE p.public_review_usage_account_id IS NOT NULL
      AND p.public_review_usage_account_id IS DISTINCT FROM b.public_review_usage_account_id
  ) THEN
    RAISE EXCEPTION 'A Cafe profile has a different existing usage account';
  END IF;

  IF EXISTS (
    SELECT 1
    FROM (
      SELECT organization_id, business_id FROM business_usage_periods
      WHERE metric = 'PUBLIC_AI_GENERATIONS'
      UNION ALL
      SELECT organization_id, business_id FROM business_usage_reservations
      WHERE metric = 'PUBLIC_AI_GENERATIONS'
    ) usage_rows
    LEFT JOIN businesses b ON b.id = usage_rows.business_id
    WHERE b.organization_id IS DISTINCT FROM usage_rows.organization_id
  ) THEN
    RAISE EXCEPTION 'Historical review usage has no matching Business owner';
  END IF;

  -- Preserve any allowance already larger than the current Cafe count; this
  -- also grandfathers existing Cafe profiles when Publish has already added
  -- the column with its default of zero.
  UPDATE organizations o
  SET cafe_restaurants_limit = GREATEST(
    o.cafe_restaurants_limit,
    (SELECT count(*)::integer FROM cafe_restaurant_profiles p WHERE p.organization_id = o.id)
  );

  WITH mapping AS MATERIALIZED (
    SELECT id, organization_id, gen_random_uuid()::text AS account_id
    FROM businesses WHERE public_review_usage_account_id IS NULL
  ), created AS (
    INSERT INTO public_review_usage_accounts(id, organization_id)
    SELECT account_id, organization_id FROM mapping RETURNING id
  )
  UPDATE businesses b SET public_review_usage_account_id = c.id
  FROM mapping m JOIN created c ON c.id=m.account_id WHERE b.id=m.id;

  IF EXISTS (
    SELECT 1
    FROM businesses b
    LEFT JOIN public_review_usage_accounts a
      ON a.id = b.public_review_usage_account_id
    WHERE a.id IS NULL OR a.organization_id IS DISTINCT FROM b.organization_id
  ) THEN
    RAISE EXCEPTION 'Business usage-account backfill did not produce a matching account';
  END IF;

  UPDATE cafe_restaurant_profiles p
  SET public_review_usage_account_id = COALESCE(
        p.public_review_usage_account_id, b.public_review_usage_account_id
      ),
      address = COALESCE(p.address, b.address),
      phone = COALESCE(p.phone, b.phone),
      website = COALESCE(p.website, b.website),
      instagram_url = COALESCE(p.instagram_url, b.instagram_url),
      facebook_url = COALESCE(p.facebook_url, b.facebook_url),
      whatsapp_number = COALESCE(p.whatsapp_number, b.whatsapp_number),
      latitude = COALESCE(p.latitude, b.latitude),
      longitude = COALESCE(p.longitude, b.longitude),
      place_image_url = COALESCE(p.place_image_url, b.place_image_url),
      google_place_id = COALESCE(p.google_place_id, b.google_place_id),
      default_language = COALESCE(p.default_language, b.default_language, 'en'),
      google_rating = COALESCE(
        p.google_rating,
        CASE WHEN p.google_place_id IS NULL OR p.google_place_id = b.google_place_id
          THEN b.google_rating END
      ),
      google_review_count = COALESCE(
        p.google_review_count,
        CASE WHEN p.google_place_id IS NULL OR p.google_place_id = b.google_place_id
          THEN b.google_review_count END
      ),
      published_google_place_id = COALESCE(
        p.published_google_place_id,
        p.published_snapshot #>> '{businessContact,googlePlaceId}',
        CASE WHEN p.status = 'PUBLISHED' THEN b.google_place_id END
      )
  FROM businesses b
  WHERE p.business_id = b.id;
  UPDATE cafe_restaurant_profiles SET default_language = 'en'
  WHERE default_language IS NULL;

  INSERT INTO public_review_usage_periods(
    id, usage_account_id, organization_id, period_start, period_end,
    "limit", used, reserved, created_at, updated_at
  )
  SELECT u.id, b.public_review_usage_account_id, u.organization_id,
    u.period_start, u.period_end, u."limit", u.used, u.reserved,
    u.created_at, u.updated_at
  FROM business_usage_periods u
  JOIN businesses b ON b.id = u.business_id
  WHERE u.metric = 'PUBLIC_AI_GENERATIONS';

  INSERT INTO public_review_usage_reservations(
    id, usage_account_id, organization_id, period_start, amount, status,
    created_at, updated_at
  )
  SELECT u.id, b.public_review_usage_account_id, u.organization_id,
    u.period_start, u.amount, u.status, u.created_at, u.updated_at
  FROM business_usage_reservations u
  JOIN businesses b ON b.id = u.business_id
  WHERE u.metric = 'PUBLIC_AI_GENERATIONS';

  UPDATE product_entitlements e
  SET usage_account_id = b.public_review_usage_account_id
  FROM businesses b
  WHERE b.id = e.business_id AND e.usage_account_id IS NULL;

  IF EXISTS (
    SELECT 1
    FROM product_entitlements e
    LEFT JOIN businesses b ON b.id = e.business_id
    LEFT JOIN product_orders o ON o.id=e.order_id
    WHERE e.usage_account_id IS NULL OR e.usage_account_id IS DISTINCT FROM b.public_review_usage_account_id
       OR o.mode IS DISTINCT FROM e.mode OR o.business_id IS DISTINCT FROM e.business_id
  ) THEN
    RAISE EXCEPTION 'Product entitlement no longer maps to its original Business account';
  END IF;

  IF EXISTS (
    SELECT 1
    FROM businesses b
    JOIN cafe_restaurant_profiles p ON p.business_id = b.id
    WHERE p.public_review_usage_account_id IS DISTINCT FROM b.public_review_usage_account_id
  ) THEN
    RAISE EXCEPTION 'Cafe profile does not map to its linked Business usage account';
  END IF;

  IF EXISTS (
    SELECT 1 FROM organizations o
    WHERE o.cafe_restaurants_limit < (
      SELECT count(*) FROM cafe_restaurant_profiles p WHERE p.organization_id = o.id
    )
  ) THEN
    RAISE EXCEPTION 'Cafe allowance would exclude an existing Cafe profile';
  END IF;

  INSERT INTO redirect_links(code, source_type, target_type, cafe_profile_id)
  SELECT substr(md5(gen_random_uuid()::text), 1, 10), 'QR', 'CAFE', p.id
  FROM cafe_restaurant_profiles p
  WHERE NOT EXISTS (
    SELECT 1 FROM redirect_links r
    WHERE r.cafe_profile_id = p.id AND r.target_type = 'CAFE'
      AND r.source_type = 'QR' AND r.retired_at IS NULL
  );

  INSERT INTO cafe_independence_migration_state(migration_key)
  VALUES (v_migration_key);
END
$migration$;
