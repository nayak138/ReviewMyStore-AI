# Cafe "Import with AI" schema and rollback

The import feature adds six tables, all additive. No Marathon 2 table is changed.

| Table | Purpose |
| --- | --- |
| `cafe_restaurant_menu_import_jobs` | One row per import: status, lease, counts, expiry, result summary |
| `cafe_restaurant_menu_import_files` | Uploaded sources (deleted after success, cancel, failure or expiry) |
| `cafe_restaurant_menu_import_pages` | One row per page: route, attempts, status |
| `cafe_restaurant_menu_import_categories` | Staged categories awaiting review |
| `cafe_restaurant_menu_import_items` | Staged dishes awaiting review (no photos) |
| `cafe_restaurant_menu_import_usage` | Spend ledger (kept as history) |

## Apply and verify (Development only)

```
pnpm --filter @workspace/scripts run ensure-cafe-menu-import-schema
pnpm --filter @workspace/scripts run verify-cafe-menu-import-schema
```

Both commands check the database identity (name, OID, `system_identifier`,
host, user, server version) and refuse to run in production.

## Rollback (Development only)

```
pnpm --filter @workspace/scripts run rollback-cafe-menu-import-schema -- --confirm
```

This drops only the six import tables. Menus, Chef's Specials and published
revisions are untouched. Uploaded source files live under
`${PRIVATE_OBJECT_DIR}/menu-imports/` and are deleted by the cleanup job;
any file left after a rollback expires with its job row before the 7-day limit,
so nothing needs manual removal once the tables are restored. If the tables are
dropped while files remain, delete that prefix in App Storage.

## Production

Production is not migrated by the agent. Replit Publish applies the managed
schema diff. Until the tables exist the import endpoints answer `503
CAFE_MENU_IMPORT_UNAVAILABLE`, the worker stays idle, and the rest of the menu
keeps working.
