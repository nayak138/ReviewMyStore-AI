-- Corrective, idempotent repair for already-migrated legacy PUBLISHED Cafes
-- whose published_google_place_id was omitted when pre-migration published_snapshot
-- lacked businessContact.googlePlaceId.
-- Preserves DRAFT profiles, cleared/manual identities, existing published_google_place_id,
-- published_snapshot, Verified status/ratings, usage accounts, reservations, entitlements, and QR codes.
SET LOCAL lock_timeout = '5s';
SET LOCAL search_path = public, pg_catalog;

UPDATE cafe_restaurant_profiles p
SET published_google_place_id = b.google_place_id
FROM businesses b
WHERE p.business_id = b.id
  AND p.organization_id = b.organization_id
  AND p.status = 'PUBLISHED'
  AND p.published_snapshot IS NOT NULL
  AND p.published_google_place_id IS NULL
  AND p.published_snapshot #>> '{businessContact,googlePlaceId}' IS NULL
  AND p.google_place_id_source = 'LEGACY_UNKNOWN'
  AND b.google_place_id IS NOT NULL
  AND p.google_place_id = b.google_place_id;
