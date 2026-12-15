# Cafe guest utilities schema

The guest-utility settings are additive and scoped to one Cafe profile. The
schema bootstrap is Development-only and verifies the database name, database
OID, PostgreSQL system identifier, and connection host before it writes.

Run the Development bootstrap only after confirming the identity again:

```sh
pnpm --filter @workspace/scripts run ensure-cafe-engagement-schema
pnpm --filter @workspace/scripts run verify-cafe-engagement-schema
```

Every guest utility has its own disabled-by-default setting. Missing tables
make the new utilities unavailable; they do not change existing Cafe pages.
The Wi-Fi password is intentionally a public guest-network credential. It is
stored only with the Cafe Wi-Fi setting, excluded from management responses,
and returned only by the dedicated `no-store` guest endpoint after the guest
opens Wi-Fi details. No additional encryption secret or key management is used.

## Development rollback

Rollback removes only the six Marathon 5 utility tables and all settings,
keywords, offers, and guest Wi-Fi credentials stored in them. It does not
delete Cafe profiles, businesses, campaigns, shared review keywords, menu
data, or existing tracking. This is destructive for the new utility settings;
use only with explicit approval after the app no longer relies on them. Never
run this against Production.

```sql
BEGIN;
DROP TABLE IF EXISTS cafe_restaurant_offers;
DROP TABLE IF EXISTS cafe_restaurant_offer_settings;
DROP TABLE IF EXISTS cafe_restaurant_review_keywords;
DROP TABLE IF EXISTS cafe_restaurant_review_settings;
DROP TABLE IF EXISTS cafe_restaurant_game_settings;
DROP TABLE IF EXISTS cafe_restaurant_wifi_settings;
COMMIT;
```

The bootstrap contains no schema migration hook and must not run during app
startup or deployment.
