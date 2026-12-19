# Task #452 — Cafe Production Release Report

**Prepared:** 2026-12-19  
**Task status:** Completed in the Replit project task list (displayed as **MERGED**). This is not a GitHub PR merge.  
**Release authorization:** None. This report is for review only. No Production migration, merge, push, Publish, or deployment was performed for this report.

## Executive summary

**Current status (2026-12-19): the SQL-console execution blocker is closed; the controlled Production rollout remains blocked at Git/release authorization.** The user reports that a disposable Replit-managed Production SQL console passed the dollar-quoted DO, atomic rollback, atomic commit/idempotency, and concurrent `55P03` lock-timeout checks, and that temporary tables were cleaned up. No test project was created or accessed by this workspace.

GitHub reports feature head `9b092f62f6b08a1b3e5ee8b68763755555c37834`, main `7eb632696396fd1b4e8b9350947dbffcc7f483da`, with the feature 64 commits ahead and 0 behind. The branch is pushed, but its only open PR (#1) is still a Draft titled for the broad Cafe guest-experience V2 redesign. It is mergeable but not review-approved; its description says build/tests/browser QA were not run and GitHub reports no status checks. Do not merge this PR or publish until the exact release scope and stage are approved.

The current branch contains the staged migration scripts, refined payment-order gate, and Razorpay receipt-based multi-order reconciliation fix. The user reports PITR enabled for 7 days and Copy Development database to Production unchecked; the available restore point and Production route still require an at-the-time UI check. No Production row reads or writes were performed for this update. The preservation plan remains unchanged: retain customer/tenant identity, campaign/QR destinations, historical usage/reservations, lifetime entitlements, Razorpay orders/payment tracking, and General Business behavior; defer independent Cafe AI entitlement expansion and AI Menu Import.

Task #452 is already **Merged** in the project task list, so its task record cannot be edited. This report and `docs/cafe-independence-production-release-runbook.md` serve as the closure addendum.

## Current Git references and commit details

These are the **local Replit workspace references** observed on 2026-12-19. No remote fetch was performed, so they are not a fresh confirmation of the live GitHub branch heads.

| Reference | Commit | Observed state |
|---|---|---|
| Current branch `feature/cafe-guest-experience-v2` | `5b223f9f146e2a83e6cde7428b506c2179944bd0` | Local HEAD; commit adds the runbook document only. It is one commit ahead of its configured Replit tracking ref. |
| Configured feature tracking ref `subrepl-0g2cwdyf/feature/cafe-guest-experience-v2` | `713161df87ba656c39920a902ef55f4d4d8c8168` | Local tracking ref; follows the user's reported pushed Cafe feature commit. |
| User-designated application commit | `36dd5b40d822312bc294d0d45429c9b77c510a04` | Commit message: “Fix Admin Portal concurrent deletion race in usage period initialization.” It is an ancestor of the current local feature HEAD. The user previously stated this commit was pushed. |
| Local `main` | `c11e77b4505aeb9648acbfcf3f362b47861455d7` | Local branch; 42 commits ahead of configured tracking ref `subrepl-0g2cwdyf/main` (`7eb632696396fd1b4e8b9350947dbffcc7f483da`) in the workspace snapshot. |
| Feature versus local `main` | — | Local graph reports 20 main-only and 36 feature-only commits from their common base. Refresh both refs and review the PR before integration. |

The diff from the user-designated application commit to the current local feature HEAD contains only the agent-assets metadata update and the new runbook document. The task-completion record's **MERGED** status refers to Task #452. It does not establish that the application branch was merged into GitHub `main`. The locally committed runbook change has not been pushed.

Replit's deployment information showed a successful public Autoscale deployment at `https://5-star.ai`, but did not expose the deployed Git SHA. Confirm that SHA in Publishing history before integrating the feature branch.

## Production versus Development schema comparison

This is a targeted read-only catalog comparison of objects relevant to Cafe Independence, taken 2026-12-19. No customer, Business, campaign, order, payment, entitlement, or usage rows were queried. The full generated Publishing diff must be reviewed because this targeted inventory is not a substitute for the complete diff.

### Development objects absent from the Production catalog comparison

**Enums**

- `redirect_target`: `CAMPAIGN`, `CAFE`
- `cafe_menu_course`: `STARTER`, `MAIN`, `SIDE`, `BEVERAGE`, `DESSERT`

**Tables**

- `public_review_usage_accounts`
- `public_review_usage_periods`
- `public_review_usage_reservations`
- `cafe_restaurant_qr_events`
- `cafe_restaurant_review_sessions`

**Columns**

- `businesses`: `public_review_usage_account_id`
- `organizations`: `cafe_restaurants_limit`
- `cafe_restaurant_profiles`: `guest_theme`, `public_review_usage_account_id`, `address`, `phone`, `website`, `instagram_url`, `facebook_url`, `whatsapp_number`, `latitude`, `longitude`, `place_image_url`, `default_language`, `google_place_id`, `published_google_place_id`, `google_place_id_source`, `google_rating`, `google_review_count`, `google_metrics_source`, `google_data_observed_at`, `google_place_verified_at`, `disabled_at`, `operating_hours`
- `cafe_restaurant_menu_items`: `diet_verified_by_user_id`, `diet_verified_at`, `course_role`, `course_role_verified_by_user_id`, `course_role_verified_at`, `serves_people_min`, `serves_people_max`, `serving_note`, `serving_source_fingerprint`, `serving_verified_by_user_id`, `serving_verified_at`
- `cafe_restaurant_menu_variants`: `serves_people_min`, `serves_people_max`, `serving_note`, `serving_source_fingerprint`, `serving_verified_by_user_id`, `serving_verified_at`
- `product_entitlements`: `usage_account_id`
- `redirect_links`: `target_type`, `cafe_profile_id`, `retired_at`
- `review_generation_reservations`: `cafe_profile_id`

### Structural differences and conflicts

- Production `cafe_restaurant_profiles.business_id` is `NOT NULL` with `ON DELETE CASCADE`; Development permits `NULL` and intends `ON DELETE SET NULL`.
- Production `product_entitlements.business_id` is `NOT NULL` and the primary key. Development makes it nullable/unique and uses `usage_account_id` as the primary key.
- Production `redirect_links.campaign_id` and `review_generation_reservations.campaign_id` are `NOT NULL`; Development permits `NULL` to support Cafe targets.
- Development has both legacy and replacement foreign keys on Cafe profiles and entitlements:
  - `cafe_restaurant_profiles_business_id_fkey` uses `CASCADE`, alongside `cafe_restaurant_profiles_business_id_businesses_id_fk` using `SET NULL`.
  - `product_entitlements_business_id_fkey` uses `RESTRICT`, alongside `product_entitlements_business_id_businesses_id_fk` using `SET NULL`.
- Production already contained team tables and permission/status enum values at the time of the targeted comparison. An older failure note in `replit.md` is historical and must not be used as the current result.
- The targeted comparison found matching `product_orders` columns. The planned entitlement mapping must not recreate or mutate Razorpay order records.

## Required ordered migration and data-conversion plan

This sequence is a **proposal, not an executable migration**. The required staged scripts and compatibility version are not yet prepared.

### 0. Establish and approve the release baseline

1. Refresh the feature and `main` references in Replit/GitHub.
2. Confirm the deployed commit in Publishing history and identify the exact PR head.
3. Review the complete feature diff and resolve branch divergence through a reviewed PR.
4. Do not merge until the staged migration, Development constraint cleanup, and release approvals are ready.

### 1. Reconcile Development and prepare the expand release

1. Correct the conflicting Development foreign keys so the intended relationships are unambiguous.
2. Rehearse the Publish diff and ensure it proposes only backward-compatible schema additions for the expand stage.
3. Deploy an application version that continues to support the legacy representation while preventing writes from being lost during conversion. If that is not feasible, plan and approve a maintenance window that pauses all affected writes through the final cutover.
4. Ensure feature flags/configuration keep AI Menu Import disabled.

### 2. Confirm Production recovery and migration preconditions

1. Confirm the published database routing and any Production-only database override.
2. Confirm actual point-in-time recovery availability, select an acceptable restore point, and agree on the possible loss of writes after that point.
3. Verify there are no legacy pending review-generation reservations, pending `PUBLIC_AI_GENERATIONS` usage reservations, or nonzero reserved usage periods when the conversion is scheduled.
4. Confirm the chosen operator path can run the reviewed data-only script with the required transaction and locking behavior.

### 3. Publish the expand stage

1. In Publishing, review every generated SQL statement and rename prompt.
2. Stop for unplanned drops, incompatible constraints, duplicate foreign keys, destructive changes, or an offer to overwrite Production data.
3. Publish only the approved expand schema and compatible app version.

Replit Publish generates and applies managed schema changes after the app build and before the new version goes live. It does not execute the Cafe data backfill.

### 4. Run the separately approved data-only conversion

After the expanded schema exists, run only a separately reviewed, resumable **DML-only** conversion through an approved operator path. Do not run `artifacts/api-server/migrations/cafe-independence.sql` in Production. It mixes schema and data changes, takes `ACCESS EXCLUSIVE` locks, and its `initial` backfill condition becomes false if `product_entitlements.usage_account_id` has already been added by the expand stage.

The conversion must retain stable usage-account mappings; map existing periods/reservations; associate entitlements without changing their order links; preserve Cafe IDs and published data; and add only missing Cafe QR links. Keep affected writes consistent using the approved dual-write/maintenance approach.

### 5. Verify and approve the contract stage

Use read-only checks to confirm the preservation gates below. Do not proceed on any unexplained count, status, or relationship difference. Only after all checks pass should the final key/nullability/foreign-key changes and final app cutover be published.

## Preservation checks

Capture aggregate baselines immediately before the approved conversion and compare them afterward. Keep personal and payment details out of reports.

- **Customers and tenants:** Business/Organization IDs, tenant ownership, row counts, and Cafe profile IDs/slugs remain stable; no cross-organization usage account is introduced.
- **Campaigns and QR codes:** existing campaign IDs, redirect IDs, short codes, and destinations remain unchanged; existing campaign QR routes still resolve to the same campaigns; no duplicate QR rows are created.
- **AI usage:** compare old/new totals by organization and period. Preserve `used`, `reserved`, limit values, period boundaries, reservation IDs, and statuses. Abort when legacy reservations/reserved amounts violate migration preconditions.
- **Paid lifetime entitlements:** preserve entitlement counts, entitlement modes, order associations, creation time, and correct stable account mappings. Do not create or expand entitlements; do not delete/recreate rows to change their key.
- **Razorpay checkout and tracking:** preserve all `product_orders` rows, order references, Razorpay order/payment identifiers, payment status, and fulfillment status. Keep current checkout/webhook configuration. Do not charge a real payment as a release test.
- **General Business behavior:** confirm the existing General Business usage limits and accounting are unchanged; Cafe allowance remains independent.
- **Cafe public identity:** preserve profile IDs, slugs, published snapshots, and public URLs. Copy Business fields only under the migration's ownership/status conditions.
- **Deferred work:** keep `CAFE_MENU_IMPORT_ENABLED=false`; do not expand independent Cafe AI entitlements.

## Replit Publish limitations and manual intervention

- Publish compares managed Development and Production schema state, generates and validates SQL, presents the diff/rename decisions, and applies the approved schema change as part of Publish.
- Publish does not perform the Cafe row-level data conversion. That must be a separate, explicit operator action with its own tested DML-only script and approval.
- The exact Production Publish SQL has not been generated here; it is produced in the Replit Publishing interface from the then-current Development schema.
- The Replit agent's Production SQL query path is read-only. Do not treat agent read-only SQL as a migration path.
- The Database → Production SQL console is documented for one-off Production SQL changes, but its support for this migration's transaction, lock, and recovery requirements must be confirmed before use.
- Do not use `db:push`, startup DDL, a build hook, or the current mixed Cafe SQL file against Production.
- Publishing-only database overrides are not visible in the current workspace mapping; check them manually.

## Backup, recovery, and rollback

### Before a release

1. Replit **Database** pane → **Production** → **Settings** → **Advanced**.
2. Confirm the actual point-in-time recovery setting/window. Replit documents a 7-day default, but the project setting was not verified.
3. Record an acceptable restore timestamp immediately before the release.
4. Understand and approve the loss of all database writes after a restore timestamp. Scheduled backups are separate and documented as off by default; enabling them is not an immediate one-time backup.
5. Record the last known-good published commit/deployment. A code checkpoint is not a Production database backup.

### If the release fails

- First stop rollout and mitigate with a supported feature setting; keep the database unchanged when the problem is application-only.
- Revert/republish only schema-compatible code. Review the newly generated Publish diff before any rollback publish; do not allow it to drop newly populated usage or entitlement data.
- Replit documentation does not describe a one-click previous-deployment rollback. Code and database recovery are separate.
- Restore Production to a point in time only for confirmed data corruption and only after the owner approves the exact restore point and write loss.
- After a database restore, separately restore/publish code compatible with the restored schema. A code rollback does not restore Production data; a database restore does not roll back the app.
- Replit checkpoints restore project/development state, not Production database rows.

## Exact Replit interface steps

### Before integration

1. Open the project **Git** pane.
2. Refresh `feature/cafe-guest-experience-v2` and `main`; confirm the branch heads and the deployed commit from Publishing history.
3. Review the feature PR, changed files, and checks. Do not merge until all blockers in this report are closed and you separately approve integration.

### Before the schema rollout

4. Open **Database → Development** and verify the Cafe schema and corrected FK catalog. Do not run Development setup scripts against Production.
5. Open **Database → Production → Settings → Advanced**. Confirm point-in-time recovery and record the planned restore point.
6. Open **Secrets / Publishing settings**. Verify Production database routing/overrides and required configuration by name only. Do not copy secret values into chat or files. Preserve the existing Razorpay settings and keep AI Menu Import disabled.

### During the approved rollout

7. Open **Publishing** and review the complete generated schema diff. Resolve rename prompts only when the old/new object mapping is verified. Stop for any destructive or unexpected SQL.
8. Publish the approved **expand** stage only.
9. After expansion is confirmed and separate approval is granted, run the reviewed DML-only backfill via the approved operator path. If the Replit Database SQL console cannot meet the tested transaction/locking requirements, stop and agree on another supported path; do not improvise.
10. Compare the read-only schema/data preservation checks. Stop for any mismatch.
11. Publish the final **contract/cutover** stage only after the write-consistency and preservation gates pass.

### After the approved final Publish

12. In **Publishing**, confirm successful build and record the new deployed commit.
13. Run the read-only schema, tenant, usage, entitlement, QR, and purchase tracking checks.
14. Smoke-check the homepage, existing Cafe/customer URLs, existing campaign QR short links, and relevant authenticated access only if changed.
15. Do not create live charges, make paid AI calls, submit a real review, enable AI Menu Import, or repeat completed Development Super Admin browser QA unless a specific release regression is identified.

## Remaining blockers, risks, and approval decisions

1. **Staged SQL not ready:** the mixed migration must be split; adding `usage_account_id` before the current backfill makes its initial data path skip.
2. **Write consistency not designed:** a bridge/dual-write version or bounded maintenance window must cover backfill through cutover.
3. **Conflicting foreign keys:** reconcile legacy and replacement Development constraints and prove the Publish diff removes conflicting Production constraints.
4. **Current remote refs/deployment SHA:** no fresh GitHub fetch was made, and Replit deployment metadata did not provide the current Production SHA.
5. **Production recovery not verified:** actual PITR availability, restore window, and owner-approved recovery point are unknown.
6. **Production routing not verified:** Publishing-only database overrides were not visible in workspace inspection.
7. **Manual DML path not validated:** confirm the Database console or another supported operator path can safely execute the final data-only migration.
8. **Production data invariants not measured:** no customer/order/usage rows were read; future pre/post checks must capture aggregate baselines.
9. **Separate approvals required:** approve plan, Git integration, Production data conversion, each Publish stage, and any point-in-time restore independently.

## Production verdict

**NO-GO. Do not merge, migrate, publish, or deploy yet.** The staged backfill/cutover plan, Development FK reconciliation, remote/deployment baseline, Production backup/routing readiness, and the approved data-conversion execution path remain unresolved. Task #452 completed the release runbook only; it did not authorize or perform a release.
