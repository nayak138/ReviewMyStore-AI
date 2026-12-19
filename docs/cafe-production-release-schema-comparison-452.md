# Cafe Independence schema comparison — Task #452

**Snapshot date:** 2026-12-19  
**Method:** read-only Production and Development catalog inspection. No application/customer rows were queried. This is a targeted release comparison, not a complete replacement for the SQL shown by Replit Publish.

## Objects present in Development but absent in the relevant Production catalog

### Enum types

| Type | Development labels |
|---|---|
| `redirect_target` | `CAMPAIGN`, `CAFE` |
| `cafe_menu_course` | `STARTER`, `MAIN`, `SIDE`, `BEVERAGE`, `DESSERT` |

### Tables

| Table | Purpose in the planned release |
|---|---|
| `public_review_usage_accounts` | Stable usage ownership independent of a Business row |
| `public_review_usage_periods` | Per-account historical usage periods |
| `public_review_usage_reservations` | Per-account generation reservations |
| `cafe_restaurant_qr_events` | Cafe QR scan/redirect event history |
| `cafe_restaurant_review_sessions` | Guest review-generation session state |

### Columns

| Table | Development-only columns observed |
|---|---|
| `businesses` | `public_review_usage_account_id` |
| `organizations` | `cafe_restaurants_limit` |
| `cafe_restaurant_profiles` | `guest_theme`, `public_review_usage_account_id`, `address`, `phone`, `website`, `instagram_url`, `facebook_url`, `whatsapp_number`, `latitude`, `longitude`, `place_image_url`, `default_language`, `google_place_id`, `published_google_place_id`, `google_place_id_source`, `google_rating`, `google_review_count`, `google_metrics_source`, `google_data_observed_at`, `google_place_verified_at`, `disabled_at`, `operating_hours` |
| `cafe_restaurant_menu_items` | `diet_verified_by_user_id`, `diet_verified_at`, `course_role`, `course_role_verified_by_user_id`, `course_role_verified_at`, `serves_people_min`, `serves_people_max`, `serving_note`, `serving_source_fingerprint`, `serving_verified_by_user_id`, `serving_verified_at` |
| `cafe_restaurant_menu_variants` | `serves_people_min`, `serves_people_max`, `serving_note`, `serving_source_fingerprint`, `serving_verified_by_user_id`, `serving_verified_at` |
| `product_entitlements` | `usage_account_id` |
| `redirect_links` | `target_type`, `cafe_profile_id`, `retired_at` |
| `review_generation_reservations` | `cafe_profile_id` |

## Non-nullability and primary-key differences

| Relation | Production | Development | Release concern |
|---|---|---|---|
| `cafe_restaurant_profiles.business_id` | `NOT NULL` | Nullable | Allows independent Cafe profile ownership |
| `product_entitlements.business_id` | `NOT NULL`, primary key | Nullable, unique | Existing entitlement primary key must be converted without losing or duplicating paid entitlements |
| `product_entitlements.usage_account_id` | Absent | `NOT NULL`, primary key | Requires a staged backfill before the contract change |
| `redirect_links.campaign_id` | `NOT NULL` | Nullable | Allows Cafe redirect links while preserving campaign links |
| `review_generation_reservations.campaign_id` | `NOT NULL` | Nullable | Allows reservations to reference either campaign or Cafe profile |

## Foreign-key conflict observed in Development

| Table/column | Legacy constraint | Legacy action | Replacement constraint | Replacement action |
|---|---|---|---|---|
| `cafe_restaurant_profiles.business_id` | `cafe_restaurant_profiles_business_id_fkey` | `ON DELETE CASCADE` | `cafe_restaurant_profiles_business_id_businesses_id_fk` | `ON DELETE SET NULL` |
| `product_entitlements.business_id` | `product_entitlements_business_id_fkey` | `ON DELETE RESTRICT` | `product_entitlements_business_id_businesses_id_fk` | `ON DELETE SET NULL` |

Production had the legacy constraint names at the time of comparison. The current migration's drops target the newer generated names, so the legacy constraints may survive. Reconcile Development and inspect the complete Publish diff before proceeding.

## Confirmed related items

- The targeted Production/Development `product_orders` column comparison matched. Preserve order/payment rows and references; do not remap the orders table.
- The Production catalog already contained `business_memberships`, `team_invitations`, `team_audit_events`, and the team permission/status enum values. The older missing-team-schema note in `replit.md` is stale.
- The Publish diff can include other object changes beyond this targeted inventory; only the complete current Publishing diff can authorize the exact schema stage.
- Production data-row counts and values were not queried. Capture aggregate baselines only after separate release approval.
