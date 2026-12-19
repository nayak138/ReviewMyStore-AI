# Cafe Independence Production Release — Concise Operator Checklist

**Release scope:** Cafe Independence schema expansion, atomic data conversion, and schema contract. Independent Cafe AI entitlement expansion and AI Menu Import enhancements remain deferred (`CAFE_MENU_IMPORT_ENABLED=false`).

**Estimated maintenance window:** 20–30 minutes across 4 Publish cycles (~3–5 min per Autoscale Publish; backfill SQL runs in < 2 seconds). Escalate at 15 minutes if any Publish or SQL step stalls.

---

## Pre-Cutover Verification (Before Any Change)

1. **GitHub & Branch Hygiene**
   - Push the approved local release preparation commit on `feature/cafe-guest-experience-v2` to GitHub.
   - Merge into GitHub `main` via reviewed PR (standard merge commit preserving approved application commit `36dd5b40d822312bc294d0d45429c9b77c510a04` and the migration preparation commits). Keep auto-publish OFF.
2. **Production Backup & Routing (Replit UI)**
   - Open **Tools → Database → Production → Settings → Advanced → Point-in-time recovery**: confirm PITR is enabled and record the earliest available restore timestamp.
   - Open **Publishing → Settings**: confirm no custom/external `DATABASE_URL` override is configured for Production.
3. **Production SQL Console DO-Block Compatibility — COMPLETE**
   - User-reported disposable Replit-managed Production SQL console check passed on PostgreSQL 16.16: atomic two-table rollback (both counts 0), atomic commit and repeat/idempotency (both counts 1), concurrent lock timeout `55P03` against that same database, and cleanup. This closes the console-execution blocker. Do not repeat the check or create another test project.
4. **Disable New Checkout & Drain Active Sessions**
   - Set `RAZORPAY_CHECKOUT_ENABLED=false` in Publishing settings on the current legacy build (keep LIVE Razorpay credentials, webhook secret, and `PUBLIC_APP_ORIGIN=https://5-star.ai` intact).
   - Wait at least one 5-minute background reconciliation cycle so `monitorUnconfirmedProductPayments` refreshes `reconciliation_checked_at` on all unpaid orders with `razorpay_order_id`. Confirm zero `errors` in the monitor logs.
   - Run `artifacts/api-server/migrations/cafe-independence-preflight.sql` in **Tools → Database → Production → My Data → SQL console**. Confirm **every `stop_*` column is 0** and record the frozen baseline counts.

---

## Controlled Maintenance Window (4 Publish Cycles)

### Step 1 — Publish Maintenance Build (No Schema Diff)
- Switch `artifacts/api-server/package.json` `scripts.build` temporarily to `esbuild migrations/maintenance-entry.ts --bundle --platform=node --format=esm --outfile=dist/index.mjs`.
- Publish maintenance build with no schema diff.
- Verify:
  - `GET https://5-star.ai/api/healthz` returns HTTP 200 `{"status":"ok"}` with header `X-Cafe-Maintenance: 1`.
  - Normal API/QR/webhook routes return HTTP 503 `{"code":"MAINTENANCE"}` with `Retry-After: 60`.
  - Two consecutive runs of `cafe-independence-preflight.sql` return identical counts (confirming old instances and all 7 in-process timers have drained).

### Step 2 — Stage A (Development Prep + Managed Expansion Publish)
- Stop Development workflows. In **Tools → Database → Development → My Data → SQL console**, run `artifacts/api-server/migrations/cafe-independence-dev-a.sql` once.
- Confirm Development catalog matches `expand` expectations (all 3 independent Cafe profiles and 7 Cafe redirect links remain intact).
- Publish (still on the maintenance build) and inspect the Replit Publish database diff:
  - Expect only additive tables/columns/enums/indexes, safe Cafe Business FK replacement, nullable `product_entitlements.usage_account_id`, nullable `cafe_restaurant_profiles.default_language`, and empty `cafe_independence_migration_state`.
  - Reject any drop, reset, truncate, or unexpected rename. Use **Create preview deploy** if available, then **Approve and publish**.
- Re-run `cafe-independence-preflight.sql` on Production; confirm all `stop_*` values remain 0 and baseline aggregates are unchanged.

### Step 3 — Atomic Production Data Conversion
- In **Tools → Database → Production → My Data → SQL console**, execute `artifacts/api-server/migrations/cafe-independence-backfill.sql` as **one single statement** (never split it).
- Run `artifacts/api-server/migrations/cafe-independence-verify.sql` (every column must be **0**) and `cafe-independence-preflight.sql` (aggregates must match the frozen baseline).
- **If the DO block fails or disconnects:** PostgreSQL rolls back the entire transaction atomically. Verify `cafe_independence_migration_state` is empty and target tables are empty before diagnosing and retrying. Never delete a committed marker row.

### Step 4 — Stage B (Development Restore + Managed Contract Publish + Final App Publish)
- With Development workflows still stopped, run `artifacts/api-server/migrations/cafe-independence-dev-b.sql` in **Development SQL console**.
- Publish (still on the maintenance build) and inspect the Stage B contract diff:
  - Expect `product_entitlements` PK move from `business_id` to `usage_account_id`, `business_id` made nullable + unique, single `ON DELETE SET NULL` Business FKs, `default_language` NOT NULL default `'en'`, and final partial indexes. No `product_orders` rewrites.
- Re-run `cafe-independence-verify.sql` (all 0) and `cafe-independence-preflight.sql` (unchanged).
- Restore normal `artifacts/api-server/package.json` `scripts.build`, keep `RAZORPAY_CHECKOUT_ENABLED=false` and `CAFE_MENU_IMPORT_ENABLED=false`, and Publish the final application build (expect zero schema diff).

---

## Post-Publication Verification & Reopening

1. **Smoke Checks (Zero Paid AI Calls):**
   - `GET https://5-star.ai/api/healthz` returns HTTP 200 `{"status":"ok"}` (no `X-Cafe-Maintenance` header).
   - Existing published Cafe, legacy campaign `/r/{code}` short link, new Cafe QR link, General Business limits, AI quota balances, and lifetime entitlements all resolve accurately.
2. **Webhook & Late-Payment Reconciliation:**
   - Confirm Razorpay webhook retries return HTTP 200.
   - Check `/admin/product-orders` and Razorpay Dashboard for any payments authorized or captured during the maintenance window; run admin reconcile if needed so every captured payment has exactly 1 Business, 1 Campaign, 1 QR RedirectLink, and 1 Entitlement.
3. **Reopen Checkout & Development:**
   - Set `RAZORPAY_CHECKOUT_ENABLED=true` in Publishing settings (keep `CAFE_MENU_IMPORT_ENABLED=false`).
   - Re-check webhook delivery and reconciliation at +1 hour and +24 hours.
   - Restart Development workflows.

---

## Rollback Rules
- **Before Step 3 (pre-conversion):** Cancel Publish; keep compatible additive columns and revert to the legacy build if needed. Undo Development Stage A with `dev-b` only while Development stayed frozen.
- **After Step 3 (post-conversion):** Do **not** resume legacy writers. Keep maintenance active and fix forward.
- **Disaster recovery only:** Freeze writes, obtain explicit loss-window approval, and use **Database → Production → Settings → Advanced → Point-in-time recovery → Restore database** to the pre-cutover UTC timestamp, then reconcile every post-point Razorpay event before reopening.

---

## Disposable-Project Replit SQL Console Validation Procedure

**Historical procedure only — the validation is complete. Do not rerun it or create another disposable project.** The user reports that all tests below passed in a disposable Replit-managed Production database and that the temporary probe tables were cleaned up. No test project or database was accessed from this workspace.

1. **Create a disposable project with a Replit-managed PostgreSQL database:**
   - Create a new blank Repl (e.g., `sql-console-do-block-check`) and open **Tools → Database → Create a database** (Development managed PostgreSQL is sufficient; Publish it if you also want to verify the Production SQL console pane).
2. **Create minimal test tables in Tools → Database → My Data → SQL console:**
   ```sql
   CREATE TABLE IF NOT EXISTS public.migration_test_data (
     id text PRIMARY KEY,
     note text NOT NULL
   );
   CREATE TABLE IF NOT EXISTS public.migration_test_state (
     migration_key text PRIMARY KEY,
     completed_at timestamptz NOT NULL DEFAULT now()
   );
   TRUNCATE public.migration_test_data, public.migration_test_state;
   ```
3. **Test 1 — Multi-statement dollar-quoted `DO $migration$` parsing, `set_config`, `LOCK TABLE`, and atomic rollback on exception:**
   Paste the entire block below as a **single SQL console execution** (it must fail with `INTENTIONAL_ROLLBACK_TEST`):
   ```sql
   DO $migration$
   DECLARE
     v_key constant text := 'cafe-independence-v1';
   BEGIN
     PERFORM set_config('lock_timeout', '5s', true);
     PERFORM set_config('search_path', 'public, pg_catalog', true);
     LOCK TABLE migration_test_data, migration_test_state IN SHARE ROW EXCLUSIVE MODE;
     INSERT INTO migration_test_data(id, note) VALUES ('row-1', 'must-roll-back');
     INSERT INTO migration_test_state(migration_key) VALUES (v_key);
     RAISE EXCEPTION USING ERRCODE = '55000', MESSAGE = 'INTENTIONAL_ROLLBACK_TEST';
   END
   $migration$;
   ```
   - **Pass criterion:** The console reports error `INTENTIONAL_ROLLBACK_TEST` (no syntax error from semicolon splitting), AND running:
     ```sql
     SELECT (SELECT count(*) FROM migration_test_data) AS data_rows,
            (SELECT count(*) FROM migration_test_state) AS state_rows;
     ```
     returns `data_rows = 0, state_rows = 0`.
4. **Test 2 — Atomic commit and idempotent marker re-run:**
   Paste and run this block **twice**:
   ```sql
   DO $migration$
   DECLARE
     v_key constant text := 'cafe-independence-v1';
   BEGIN
     PERFORM set_config('lock_timeout', '5s', true);
     PERFORM set_config('search_path', 'public, pg_catalog', true);
     LOCK TABLE migration_test_data, migration_test_state IN SHARE ROW EXCLUSIVE MODE;
     IF EXISTS (SELECT 1 FROM migration_test_state WHERE migration_key = v_key) THEN
       RETURN;
     END IF;
     INSERT INTO migration_test_data(id, note) VALUES ('row-1', 'committed');
     INSERT INTO migration_test_state(migration_key) VALUES (v_key);
   END
   $migration$;
   ```
   - **Pass criterion:** Both runs succeed, and the count query returns `data_rows = 1, state_rows = 1`.
5. **Test 3 — Lock timeout (`55P03`) under concurrent writer contention (from the disposable project's Shell + SQL console):**
   - In the disposable project's **Shell**, start a 15-second lock holder against the disposable DB:
     `psql "$DATABASE_URL" -c "BEGIN; LOCK TABLE migration_test_data IN ROW EXCLUSIVE MODE; SELECT pg_sleep(15); ROLLBACK;"`
   - Within 5 seconds, run the `DO $migration$` block from Test 2 in the **SQL console**.
   - **Pass criterion:** The SQL console aborts after ~5 seconds with `canceling statement due to lock timeout` (`55P03`) rather than hanging indefinitely.
6. **Cleanup:** Delete the disposable Replit project once all 3 tests pass. If Test 1 fails with a parser/semicolon error in the SQL console, **do not** split `cafe-independence-backfill.sql`; stop and request a supported single-transaction operator session from Replit.

