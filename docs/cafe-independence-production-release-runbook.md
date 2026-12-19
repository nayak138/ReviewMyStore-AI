# Cafe Independence Production Release Runbook

**Status: Planning only — no merge, Production migration, Publish, or deployment is authorized by this document.**

This runbook describes a staged release. It does not authorize a release action. Stop at any gate that is not satisfied and obtain the user's separate approval before changing Git integration, Production data, Production settings, or the live deployment.

## 1. Current release baseline

Read-only checks performed on 2026-12-19 found:

- Replit reports an active, successful public Autoscale deployment at `https://5-star.ai`. The deployment metadata does not report the Git commit currently serving Production; confirm that commit in Publishing history before integration.
- `DATABASE_URL` is classified as the current managed Development database. Replit normally routes the published app to its managed Production database, but a Publishing-only override is not visible in the workspace check. Confirm the Production connection setting in the UI; do not assume the app is connected to the intended database.
- The requested feature commit is `36dd5b40d822312bc294d0d45429c9b77c510a04`; the user reports it was pushed. In the local Git snapshot, the feature and `main` references diverged from a common base (35 feature-only commits and 20 main-only commits); the main-only commits appeared to be asset metadata. Refresh GitHub before creating or merging the PR.
- The Production database already contains the principal Cafe profile, menu, menu-import, Surprise Me, engagement, analytics, team, and purchase tables. The targeted catalog comparison below identifies the relevant schema gap; the Publish UI diff remains authoritative for the complete schema change.
- The Production catalog already contains `business_memberships`, `team_invitations`, `team_audit_events`, and the team permission/status enum values. The older failure recorded in `replit.md` is historical and must not be treated as the current result.
- No Production business, campaign, QR, order, payment, entitlement, or usage rows were read during this planning work.

### Latest closure and branch state (2026-12-19)

- The user reports that the disposable Replit-managed **Production SQL console** verification passed on PostgreSQL 16.16 (`neondb`, `neondb_owner`): dollar-quoted DO execution; atomic rollback across two synthetic tables (both counts 0); atomic commit plus a repeated idempotent execution (both counts 1); concurrent lock timeout `55P03` against the same database; and cleanup. This closes the SQL-console execution-path blocker. Do not repeat the test or create another project.
- The user reports point-in-time recovery is enabled with a 7-day window and **Copy Development database to Production** is unchecked. Preserve that unchecked setting. Before any Production write, still confirm the currently available restore point and acceptable recovery window in the UI.
- GitHub currently reports `feature/cafe-guest-experience-v2` at `9b092f62f6b08a1b3e5ee8b68763755555c37834` and `main` at `7eb632696396fd1b4e8b9350947dbffcc7f483da`: the feature is 64 commits ahead and 0 behind. The branch head matches the current local tracked branch, so there were no unpushed release commits at this check.
- The only open PR is #1, still **Draft**, titled “Cafe guest experience V2 — mobile-first redesign (draft)”. It is technically mergeable, but it contains the broad 64-commit branch, its description says required checks and browser QA were not run, and GitHub reports no status checks. It is not a release-ready approval for Cafe Independence.
- The current branch includes the Cafe expand/backfill/contract and Development staging scripts, the tightened payment-order preflight/backfill gate, and the Razorpay receipt-based multi-order reconciliation fix. The report, runbook, and checklist edits made for this update are local working-tree changes, not a commit or push.
- Task #452 is already **Merged** in the project task list and cannot be edited. This runbook and `docs/cafe-production-release-report-452.md` record its SQL-console closure and current release state.

## 2. Production-to-Development schema difference

The following relevant schema objects were present in Development but absent from the read-only Production catalog comparison.

### New enum types

- `redirect_target` (`CAMPAIGN`, `CAFE`)
- `cafe_menu_course` (`STARTER`, `MAIN`, `SIDE`, `BEVERAGE`, `DESSERT`)

### New tables

- `public_review_usage_accounts`
- `public_review_usage_periods`
- `public_review_usage_reservations`
- `cafe_restaurant_qr_events`
- `cafe_restaurant_review_sessions`

### New columns

- `businesses`: `public_review_usage_account_id`
- `organizations`: `cafe_restaurants_limit`
- `cafe_restaurant_profiles`: `guest_theme`, `public_review_usage_account_id`, `address`, `phone`, `website`, `instagram_url`, `facebook_url`, `whatsapp_number`, `latitude`, `longitude`, `place_image_url`, `default_language`, `google_place_id`, `published_google_place_id`, `google_place_id_source`, `google_rating`, `google_review_count`, `google_metrics_source`, `google_data_observed_at`, `google_place_verified_at`, `disabled_at`, `operating_hours`
- `cafe_restaurant_menu_items`: `diet_verified_by_user_id`, `diet_verified_at`, `course_role`, `course_role_verified_by_user_id`, `course_role_verified_at`, `serves_people_min`, `serves_people_max`, `serving_note`, `serving_source_fingerprint`, `serving_verified_by_user_id`, `serving_verified_at`
- `cafe_restaurant_menu_variants`: `serves_people_min`, `serves_people_max`, `serving_note`, `serving_source_fingerprint`, `serving_verified_by_user_id`, `serving_verified_at`
- `product_entitlements`: `usage_account_id`
- `redirect_links`: `target_type`, `cafe_profile_id`, `retired_at`
- `review_generation_reservations`: `cafe_profile_id`

### Structural and constraint changes requiring staging

- `cafe_restaurant_profiles.business_id` is `NOT NULL` with `ON DELETE CASCADE` in Production; Development makes it nullable with `ON DELETE SET NULL`.
- `product_entitlements.business_id` is the Production primary key and `NOT NULL`; Development makes it nullable and unique, and uses `usage_account_id` as the primary key.
- `redirect_links.campaign_id` and `review_generation_reservations.campaign_id` are `NOT NULL` in Production and nullable in Development.
- New indexes, checks, and foreign keys enforce stable usage-account ownership, mutually exclusive campaign/Cafe redirect targets, and valid menu-serving ranges.
- The `product_orders` columns matched in the targeted Production/Development comparison; the intended data migration changes entitlements and usage ownership, not the Razorpay order table.

Do not treat this inventory as permission to approve a Publish diff. Review every generated statement and resolve all rename prompts in the Publishing UI. Stop if it contains unplanned drops, incompatible constraint changes, unexpected column/table rewrites, or a request to overwrite Production data.

## 3. Required data conversion and migration blocker

`artifacts/api-server/migrations/cafe-independence.sql` is a mixed schema-and-data migration, not a script that Replit Publish will execute. It:

- adds the independent Cafe allowance and fills it from existing Cafe counts;
- creates a stable public-review usage account for each Business and associates Cafe profiles with the corresponding account;
- copies existing public-review usage periods and reservations to the stable account ledger;
- remaps `product_entitlements` to the stable account key while preserving each order association;
- copies eligible Business contact and Google Place information into Cafe profiles;
- changes Cafe profile, redirect, and reservation relationships to support independent Cafe ownership; and
- creates missing Cafe QR redirect rows only when the corresponding row is absent.

The script requires a single transaction, sets a five-second lock timeout, and takes `ACCESS EXCLUSIVE` locks on multiple active tables. It aborts when legacy pending review-generation reservations, pending public-review usage reservations, or reserved public-review usage remain. These are release preconditions, not conditions to bypass.

**Do not run this mixed script against Production.** The script also uses the existence of `product_entitlements.usage_account_id` to decide whether to run its initial backfill. If an expand-only Publish first adds that column, the script's `initial` condition becomes false and its data-copy/backfill block is skipped. It also contains DDL that belongs in the managed Publish diff, not in a separate Production DDL run.

The current release branch contains the staged expand/backfill/contract scripts, the Development-only staging scripts, and a maintenance-only cutover path. The isolated rehearsal documented in `docs/cafe-release-rehearsal.md` exercised the migration invariants and maintenance behavior with synthetic data. The rollout plan uses a separately approved maintenance window to pause affected writes through backfill, verification, contract changes, and final app cutover; do not backfill and then leave the old app writing only the legacy representation.

1. **Expand:** publish only backward-compatible schema additions (new tables/types and nullable or safely defaulted fields), with a compatible application version that keeps legacy paths working and prevents writes from being lost between representations.
2. **Backfill:** after the expanded schema exists, run a separately reviewed, data-only migration through an explicitly approved operator path. It must preserve stable account mappings, entitlement/order associations, usage totals, reservations, Cafe IDs, and campaign QR codes. Make it safe to verify and resume without duplicating accounts, periods, reservations, entitlements, or Cafe QR links.
3. **Keep the cutover consistent:** maintain tested dual-write/compatibility behavior through final cutover, or pause affected writes for the entire backfill/verification/contract interval. Confirm the chosen method and resume point before the migration window.
4. **Verify:** use read-only Production checks to confirm all data invariants before changing the app's required schema contract.
5. **Contract and cut over:** publish the final key, nullability, foreign-key, and application changes only after the backfill passes and the write-consistency gate remains satisfied.

Replit Publish compares Development and Production schemas, validates the generated schema SQL, and applies the approved change after the app build and before the new version goes live. Publish does not run the Cafe data backfill. The disposable Production SQL-console verification reported above confirms support for the tested DO-block, atomic commit/rollback, repeat execution, and concurrent lock-timeout behavior; it does not authorize a Production migration or replace the live preflight, lock, and recovery gates. The agent's Production query path is read-only; no Production write was attempted here.

`cafe-independence-published-place-id-repair.sql` is a narrow, idempotent data correction for already-migrated published profiles. Run it only if a post-migration check finds rows meeting every predicate in that file; the main migration already fills eligible Place ID fields. Do not run it blindly.

`artifacts/api-server/src/backfillCafeServing.ts` explicitly rejects Production. Serving-facts backfill is not required for this release and remains out of scope unless separately authorized.

## 4. Development constraint cleanup gate

The read-only catalog comparison found that Development contains both legacy and replacement Business foreign keys:

- `cafe_restaurant_profiles_business_id_fkey` still uses `ON DELETE CASCADE`, alongside `cafe_restaurant_profiles_business_id_businesses_id_fk` using `ON DELETE SET NULL`.
- `product_entitlements_business_id_fkey` still uses `ON DELETE RESTRICT`, alongside `product_entitlements_business_id_businesses_id_fk` using `ON DELETE SET NULL`.

Production currently has the legacy constraints. The migration's drops target the newer generated names, not these legacy names. Do not assume that adding the new constraints removes the old ones. Before preparing a Publish diff, reconcile the Development catalog so exactly the intended foreign keys remain, and rehearse the resulting diff. Stop if Production would retain a cascade/restrict constraint that conflicts with the approved behavior.

## 5. Data preservation and compatibility gates

Capture aggregate baselines immediately before the approved data conversion and compare them afterward. Avoid exporting personal or payment details into the runbook.

- **Existing businesses and tenants:** preserve Business and Organization IDs, tenant ownership, and counts. Reject cross-organization Cafe or usage-account mappings.
- **Campaigns and QR codes:** keep campaign IDs, redirect IDs, short codes, and existing campaign destinations unchanged. Verify each existing campaign QR still resolves to the same campaign. Cafe QR generation must be idempotent and must not duplicate campaign links.
- **AI usage:** compare old and new usage by organization and period. Preserve `used`, `reserved`, limits, reservation IDs/status, and historical period boundaries. Require the migration's pending/reserved usage preconditions to pass.
- **Paid lifetime entitlements:** keep entitlement count, mode, order association, creation time, and stable account mapping. Do not create additional entitlements or expand Cafe AI allowances. Do not delete/recreate entitlements to change their key.
- **Razorpay purchase tracking:** verify `product_orders` rows and payment/fulfillment states remain unchanged, including associated `razorpay_order_id`, `payment_id`, and order references. Do not create a live payment as a release check.
- **Cafe profile identity:** preserve profile IDs, slugs, published snapshots, and customer-facing URLs. Copy Place ID/contact data only under the migration's documented ownership and legacy-status conditions.
- **General Business compatibility:** verify business limits and General Business usage behavior remain unchanged; Cafe allowances stay separate.
- **AI Menu Import:** keep `CAFE_MENU_IMPORT_ENABLED=false`. Do not enable AI Menu Import or expand Cafe AI entitlements as part of this release.

## 6. Release sequence and exact Replit actions

### Gate A — Git and release baseline

1. In GitHub or Replit's **Git** pane, refresh the feature branch and `main`.
2. Confirm the exact Production release commit from Publishing history and the current PR head.
3. Open/review the PR from `feature/cafe-guest-experience-v2` to the refreshed `main`. Resolve branch differences and review the complete change set.
4. Do not merge until the expand/backfill/contract plan and Development foreign-key cleanup are complete and separately approved. Do not merge a stale local `main` reference.

### Gate B — Development readiness

1. After an approved merge, wait for Replit's post-merge setup and inspect its result.
2. `scripts/post-merge.sh` applies the shared/team/platform schema helpers and verifies the team schema. It does not run the Cafe-specific schema setup scripts.
3. Verify Cafe schema readiness in Development. If a release-related schema issue is found, use only the Development setup/verification path. Do not run Development scripts against Production.
4. Verify the reconciled Development foreign keys and compare the proposed Publish diff with the intended expand stage.

### Gate C — Production recovery readiness

In the Replit **Database** pane, select **Production → Settings → Advanced**:

1. Confirm the point-in-time recovery setting and actual available window. Replit documents a 7-day default, but do not assume it is enabled or that a particular restore timestamp is available.
2. Record the latest suitable restore point before the planned change. Scheduled backups are separate and off by default; enabling them does not create an immediate one-time backup.
3. Agree on the exact recovery timestamp and the resulting loss of writes after that time before any restore.

Do not present a code checkpoint, source archive, or Git commit as a Production database backup.

### Gate D — Production configuration

In Replit's **Secrets / Publishing settings**, verify required Production configuration by name without copying secret values into chat, source, or logs:

- managed Production database routing and any Publish-only database override;
- `PUBLIC_APP_ORIGIN`, `CORS_ALLOWED_ORIGINS`, Clerk keys, `SESSION_SECRET`, and the approved `SUPER_ADMIN_EMAILS`;
- Upstash rate-limit settings and object-storage configuration;
- existing Razorpay live settings and webhook configuration;
- existing Resend, Google Maps, and bundle.social settings as needed.

Keep `CAFE_MENU_IMPORT_ENABLED=false` and preserve the existing Razorpay checkout setting. Do not rotate, replace, or expose secrets as part of this release plan.

### Gate E — Publish the staged release

1. In the **Publishing** pane, review the complete Development-to-Production database diff and any rename-resolution prompts.
2. Stop for any destructive or unexplained SQL, for any entitlement key/constraint change before the data is verified, for any duplicate FK, or if Publish offers to overwrite Production data.
3. Publish only the approved **expand** stage and compatible app build.
4. After the expanded schema is confirmed, obtain separate approval before running the reviewed data-only backfill in the Database → Production SQL console or other explicitly approved operator path.
5. Run the read-only preservation checks. If any count or relationship differs unexpectedly, stop; do not publish the contract stage.
6. Publish the final application/contract stage only after all data and schema gates pass.

Never use `db:push`, a deploy build hook, or application startup DDL against Production. Do not run the mixed `cafe-independence.sql` script as a substitute for Publish.

## 7. Rollback and recovery

- **Feature mitigation:** if a newly exposed Cafe feature misbehaves, disable that feature through its supported setting; keep AI Menu Import disabled. Avoid deleting Cafes or customer data as mitigation.
- **Application rollback:** Replit documentation does not describe a one-click rollback to a previous published deployment. Identify the last known-good commit and deployment details. Restore/revert the application code only with a schema-compatible release. Before republishing older code, inspect the generated database diff; do not let a rollback drop populated tables, columns, usage accounts, or entitlements.
- **Database restore:** use **Database → Production → Settings → Advanced → Point-in-time recovery → Restore database** only if data corruption is confirmed and the owner approves the exact timestamp and accepted write loss. Database restore does not roll back app code; code rollback does not restore Production data.
- **After restore:** publish code compatible with the restored schema only after reviewing the resulting schema diff. Do not restore the database merely because a feature or build failed.
- **Checkpoints:** Replit checkpoints restore project/development state, not Production rows.

## 8. Post-publication verification

Run only after the final Publish is separately approved:

1. Confirm Publishing reports a successful build and record the published commit/deployment details.
2. Run read-only schema checks for the new tables, enum values, required columns, indexes, and intended single foreign-key definitions. Verify no legacy cascade/restrict constraint remains where it conflicts with the approved behavior.
3. Recheck the aggregate data-preservation gates in Section 5, including lifetime entitlements, order references, usage/reservations, and campaign QR destinations.
4. Use read-only requests for the public homepage, Cafe routes, existing campaign QR short links, and known existing Cafe URLs. Confirm tenant-scoped pages do not expose another organization's data.
5. Verify authenticated Owner and Super Admin access only if the release changes those paths. The completed Development Super Admin Cafe allowance browser check does not need to be repeated absent a release-related issue.
6. Verify deterministic menu and published-menu behavior only where schema changes affect it. Do not perform full Cafe visual QA again without a specific regression.
7. Do not submit a real Google review, create a live Razorpay charge, run a paid AI call, or enable AI Menu Import. A production payment transaction requires separate approval.
8. If any check fails, stop further rollout, keep customer data intact, and follow Section 7.

## 9. Current blockers and release verdict

**The SQL-console execution blocker is closed. Production rollout is still blocked at Git/release authorization; no merge, Production migration, or Publish is authorized.**

1. **Release scope and integration:** PR #1 is a broad, 64-commit Draft for the Cafe guest-experience redesign, not a reviewed release PR. Its description/check status does not establish release readiness. Obtain approval for the exact branch/change scope and a reviewed Git integration before merging; do not treat “mergeable” as approval.
2. **Deployment and database identity:** before rollout, match the currently published commit to GitHub and confirm the app/Publish route to the intended Replit-managed Production database, including any Production-only override.
3. **Live preflight:** before maintenance or data conversion, confirm the Development staging catalog and review the generated Publish diff. In Production, confirm the actual PITR restore point, disable new checkout only at the approved stage, drain writers and payment reconciliation, then require every `stop_*` result to be zero and capture the aggregate baseline. These are time-sensitive and have not been checked by this update.
4. **Separate phase approvals:** obtain approval for each exact stage in Section 6—maintenance build, expansion Publish, DML-only conversion, contract Publish/final app—before its corresponding action. The disposable SQL test does not authorize any of them.

The staged scripts and maintenance procedure are present in the current branch; the old mixed migration is not the rollout path. The previously listed need to invent/rehearse a transaction-capable SQL-console path is no longer a blocker. Keep independent Cafe AI entitlement expansion and AI Menu Import enhancements deferred.

### Exact first step to request

Start with **Stage 0: read-only Production preflight only**—not a merge, migration, checkout-setting change, or Publish. The operator should open **Tools → Database → Production → My Data → SQL console**, verify **Production** is selected, and execute the contents of `artifacts/api-server/migrations/cafe-independence-catalog.sql` and `artifacts/api-server/migrations/cafe-independence-preflight.sql` as two separate SQL submissions. Then inspect Publishing history/settings and Database → Production → Settings → Advanced to record the serving commit, database route/override, and current PITR restore point. Do not click **Copy Development database to Production**. Stop if any `stop_*` value is nonzero or the catalog/route is unexpected. After this read-only gate, request separate approval for the maintenance stage.

## Replit documentation

- [How Publish updates your Production database](https://docs.replit.com/features/data-and-storage/publish-database-changes)
- [Development and Production databases](https://docs.replit.com/features/data-and-storage/development-and-production)
- [Work with your data](https://docs.replit.com/features/data-and-storage/work-with-your-data)
- [Data recovery](https://docs.replit.com/features/data-and-storage/data-recovery)
- [Checkpoints and rollbacks](https://docs.replit.com/features/version-control/checkpoints-and-rollbacks)
- [Publish your app](https://docs.replit.com/build/publish-your-app)

## Project references

- `artifacts/api-server/migrations/cafe-independence.sql`
- `artifacts/api-server/migrations/cafe-independence-published-place-id-repair.sql`
- `docs/marathon-6e-production-readiness.md`
- `scripts/post-merge.sh`
- `replit.md`
- `lib/db/src/schema/productOrders.ts`
- `lib/db/src/schema/publicReviewUsage.ts`
- `lib/db/src/schema/redirectLinks.ts`
