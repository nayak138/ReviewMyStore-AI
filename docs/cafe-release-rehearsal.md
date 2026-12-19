# Cafe Independence — release gate and operator instructions

**Ready for separately authorized read-only preflight: YES. Production changes: NO-GO.**
This package replaces the mixed migration, not the requirement for approval. No live
data, actual Publish SQL, deployment identity, or recovery point was examined in this rehearsal.
Do not start a Publish review, create a preview, touch either shared database or change
GitHub until its owner approves the relevant action.

## Evidence and boundaries

- Refreshed GitHub tracking refs: `main` `7eb632696396fd1b4e8b9350947dbffcc7f483da`;
  `feature/cafe-guest-experience-v2` `713161df87ba656c39920a902ef55f4d4d8c8168`,
  57 feature-only, 0 main-only. Approved app `36dd5b40d822312bc294d0d45429c9b77c510a04`
  is an ancestor. These are not the unpushed preparation snapshot or proof of what is deployed.
  Use the archive manifest and patch for the exact local delta. Do not integrate the divergent
  local `main` as a substitute for GitHub main.
- PostgreSQL 16 private sockets, no shared database. Historical Drizzle source
  `4b26e0f899d265bf5b9a82b1d9dcc0a6271c74bc` with `guest_theme` absent and both legacy
  FK names restored to match the targeted #452 comparison. Not a full Production clone.
  Separate fresh database from the final Drizzle export. Compare `catalog/expand.txt`
  (308 entries) and `catalog/final.txt` (309): columns/defaults/nullability, constraints,
  validity, index definitions and enum labels on the release objects. No claim about
  grants, triggers, unrelated schema drift, actual customer volumes or migration duration.
- Historical redirect service using historical columns and the private pool before and
  after expansion; final services for campaign and Cafe destinations, staff scope,
  published Google identity, AI availability and lifetime entitlement. Not a complete
  boot of the unknown currently published revision.
- Synthetic fixture includes two tenants, two Businesses, a published Cafe, menu,
  membership, campaign, printed code, historical usage (119 of 600), remaining quota,
  a paid LIVE-labeled synthetic INR order with original payment, email, fulfilment and
  entitlement records. No real payment. Original values compared across 20 tables.
  Existing allowance 5 retained, linked tenant 0 raised to 1. One legacy Business
  gets one shared usage account; no new independent Cafe AI grant. No AI Menu Import change.
- Tested missing marker, pending generation/usage, nonzero reserved, authorization and
  unprovisioned paid order stops; failed mid-copy constraint and lost connection before
  commit; retry and reapplication including a later limit 7 and usage 120. Verified one
  `SET NULL` FK each after reproducing duplicate CASCADE/RESTRICT plus SET NULL.
  The old action is removed; the final constraint deliberately reuses the legacy name.
  Product **order** Business/campaign RESTRICT protections remain. Do not delete paid Businesses to test.
- 30 isolated payment tests (including fake signed webhook retries, reconciliation,
  refunds and failed provisioning scenarios); 15 browser-event unit/integration tests.
  Failure-injection warnings in the test logs are intentional. No real checkout, live
  provider delivery, customer data or GTM/Meta transmission was tested.
- The fixture additionally exercises existing serving-fact logic **only in isolation**.
  No serving-fact write is required or authorized for Production. The old CLI refuses
  Production. Never bypass it. Published-place fallback is in the conversion; do not
  run a second repair automatically.

## File roles and rehearsal

Paths below abbreviate `artifacts/api-server/migrations/cafe-independence-*.sql`.
`expand` and `contract` are executable **isolated reference DDL only**. Each runs in
its own transaction with stop-on-error. The old `cafe-independence.sql` is retired.
`dev-a` and `dev-b` are single-statement **Development-only** staging operations,
not for Production. `catalog`, `preflight`, `verify` are read-only. `backfill` is
one atomic PostgreSQL DO statement with locks and DML, no schema mutation. Do not
split it, put it in startup/build hooks, or assume Publish runs it. Publish does
not copy Development rows or execute the assertion blocks in our reference DDL.

To reproduce on the prepared workspace (not on a deployed host), run separately:

```sh
pnpm --filter @workspace/api-server exec tsx src/testSupport/runIsolatedApiTests.ts --cafe-legacy --capture-catalog
pnpm --filter @workspace/api-server exec tsx src/testSupport/runIsolatedApiTests.ts --cafe-fresh --capture-catalog
pnpm --filter @workspace/api-server exec tsx src/testSupport/runIsolatedApiTests.ts --release-payments
pnpm --filter @workspace/reviewmystore exec vitest run src/pages/product-offer/meta-purchase.test.ts src/pages/product-offer/meta-purchase.integration.test.tsx
PORT=8080 BASE_PATH=/api pnpm --filter @workspace/api-server run build
```

Compare both `CATALOG` hashes for each stage. The API build runs library and API
typechecks. The maintenance entry is inert in the normal application. Its isolated
HTTP probe returned 200 only on GET `/api/healthz` and 503 on tested non-health
requests including the Razorpay webhook. It imports no DB, scheduler or API handlers.

## Operator sequence — future actions only

### 0. Authorize read-only preflight separately

1. In Replit **Publishing → deployment history**, record last successful revision,
   build/run configuration and host; match to GitHub SHA, using build evidence if
   history lacks a SHA. Stop if unmapped. Confirm the same Replit-managed database is
   used by the app and Publishing, no external override, and verify Production-only
   settings without copying values. Confirm canonical domain, authentication, Redis,
   LIVE payment mode, webhook URL, tracking IDs and AI Menu Import disabled.
2. **Tools → Database → Production → My Data → SQL console**: verify the selected
   environment before every Run. Run `preflight` and `catalog` individually, and the
   prior #452 read-only checks. Repeat catalog in Development. Compare legacy shape
   with #452, including both FKs and primary key. Inspect unexpected dependencies,
   triggers, nonstandard unique indexes and other diff objects. Do not use Development
   row counts as a Production baseline. Record only aggregates and secure evidence.
3. **Database → Production → Settings → Advanced → Point-in-time recovery**:
   confirm earliest available time and latest recoverability; confirm backup
   retention and the restore operator. Verify a recovery drill on an isolated copy,
   including orders and receipt ledger. Record UTC freeze time and a recoverable
   point immediately before each irreversible step. Take an approved encrypted
   independent backup or verified scheduled backup; protect Development separately.
   If unavailable, stop. A Git checkpoint is not a Production database backup.
4. Confirm the exact one-statement DO path on a disposable Replit database with
   equivalent permissions, timeout and volume. SQL console support for arbitrary
   DO blocks, lock privileges and timeout for this conversion are not established by
   PostgreSQL success. If unavailable, stop; request a supported operator session
   from Replit for this single data transaction. Do not use shell credentials, a
   series of non-atomic updates, or ad hoc Production DDL.

### 1. Prepare releases after separate Git, Development and release approvals

1. Refresh remote refs again. Review the preparation delta plus feature in a PR
   targeting the actual remote main. Require the approved SHA in ancestry and
   preserve commits with a normal merge, not rebase/squash. Record exact reviewed
   main and temporary maintenance revision. Do not turn on auto-publish. A Git merge
   is not a Publish. Do not merge a Replit task or run post-merge/schema push while
   staged: those can restore the final schema early. If automation cannot be isolated,
   stop. Finish all such work before staging and inspect the resulting database.
2. Prepare a temporary, reviewed maintenance build from that revision. In
   `artifacts/api-server/package.json` temporarily set only `scripts.build` to
   `esbuild migrations/maintenance-entry.ts --bundle --platform=node --format=esm --outfile=dist/index.mjs`.
   Keep the normal Production run command and port. Verify in isolated preview that
   no other service, scheduled job, direct client or worker can write. Maintenance
   blocks API/QR traffic, not necessarily static HTML; notify users, including
   checkout and QR downtime. Do not assume a flag alone stops old tabs or workers.
3. Before cutover disable new checkout on the **verified legacy build** via
   Publishing configuration (`RAZORPAY_CHECKOUT_ENABLED=false`); leave LIVE
   credentials, mode, webhook and origin intact. For a code-only Publish while the
   DB schemas differ, use the documented `[deployment.database]` setting
   `replitManagedMigrations = false` in `.replit` **only if separately approved**
   and only for code-only steps. Confirm there is no migration. Never use this
   to replace managed schema changes. If unavailable, require the payment operator
   to close new checkout at source and verify it before proceeding.
4. Let the normal app settle reservations and reconcile orders against Razorpay.
   Compare provider captures/refunds/disputes with local order, payment ID, amount,
   currency, fulfilment and exactly one entitlement for each provisioned paid order.
   Record an event watermark and assign a payment operator. `stop_*` must all
   be zero. Even historic FAILED/PENDING LIVE orders block this conservative
   version. Do not relabel, expire, delete or force-complete them. If present,
   obtain a reviewed provider-backed terminal-order classification and rehearse
   a revised gate before continuing. Cover old payment links and external workers.
5. Publish the maintenance-only build without schema changes first. Verify the
   maintenance header, 503 on normal API requests, health 200, termination of all
   prior instances, zero active writers/queued jobs and stable repeated preflight
   counts. Record the frozen baseline and backup point. Never fake a provider event
   against Production. If drains fail, revert to the legacy service before conversion.
   The maintenance server returns **503**, not a false success, to webhooks.
   Razorpay retries non-2xx exponentially for 24 hours **from event creation**,
   can time out after 5 seconds and disables persistently failing endpoints. Check
   age of outstanding events, alert recipient and other webhook providers' retry
   guarantees. Require a proven reconciliation/replay route for every affected
   provider and all pending purchases; otherwise do not start. Set a short agreed
   window (proposed 15 minutes, escalation at 5 minutes), measured in a timed
   preview drill, with recovery margin based on the oldest pending event. If the
   window cannot be met, use a separately designed and tested durable webhook
   intake and compatible transitional writers instead; not included or authorized.
   Locks in the DO statement end at commit and cannot replace this freeze.

### 2. Stage A — real Development schema, then managed expansion

1. Stop Development workflows and other writers. Confirm no detached entitlement,
   missing account, or duplicate Business mapping, backup and exclusive access.
   In **Tools → Database → Development → My Data → SQL console**, run `dev-a` once
   on the confirmed final-shaped database. This rekeys only Development to the
   Business PK with nullable unique account mapping, makes language nullable with
   no default, removes conflicting FKs, and stages indexes and the empty marker
   table. It does not discard rows. Never run the legacy conversion in Development.
   If a detached entitlement prevents this, stop; preserve it and seek a supported
   isolated staging arrangement, not a dummy Business or deletion.
2. Run `catalog` there. Compare with `catalog/expand.txt` row for row, accounting
   only for documented server formatting differences. Stop on unreviewed drift.
   No push, post-merge jobs or background Development writes until stage B ends.
3. Restore managed migrations to true/remove the temporary override. Keep the
   maintenance build. **Publishing → Publish/Republish → database changes**:
   inspect every statement and rename prompt. Expect expansion plus the safe
   Cafe FK replacement; keep entitlement Business PK and RESTRICT, nullable
   `usage_account_id`, nullable language with no default, no data conversion.
   Never accept reset, overwrite, truncate, table/column drops, unrelated changes
   or duplicate FKs. Replit validates against a temporary copy. Select **Create
   preview deploy** after validation; confirm maintenance behavior. Preview expires
   after two hours; it is not a durable staged database. Only after approval select
   **Approve and publish**. SQL runs after build and before promotion. Replit's
   automatic stop for incompatible changes does not cover the gap between publishes.
4. Confirm success and continued maintenance. In **Production** run `catalog` and
   `preflight`. Require exact stage A semantics and unchanged frozen aggregates.
   If catalog differs or any order/reservation stop is nonzero, stop here.

### 3. Convert once, with writers still stopped

1. Reconfirm backup, maintenance and payment watermark. With explicit DML approval
   run **only** `backfill` as one reviewed statement in the confirmed Production
   SQL console. Lock timeout is 5 seconds. The marker is written last in the same
   transaction. It is not inferred from columns. Existing greater limits win;
   usage and reservations are copied without replacing legacy rows, eligible
   profiles share Business accounts, original orders are not updated, and only
   missing Cafe QR identities are inserted. A collision aborts rather than overwrites.
2. Run `verify` (all zero, including marker delta) and `preflight` (identical to
   freeze). Verify unchanged per-tenant General limits, quotas, original QR codes
   and targets, published snapshots, payment/order/fulfilment mappings and receipt
   ledger against protected backup, not totals alone. Confirm Cafe limit equals
   max(prior allowance, profile count). Save aggregate results. Do not continue on
   discrepancy. Marker means committed, not permission to skip verification.

### 4. Stage B — managed contract, then reopen

1. With Development still stopped run `dev-b` **only in Development**. Compare
   `catalog` with `catalog/final.txt`. Repeat the Publishing validation and preview
   sequence, still in maintenance. Expect removal of Business PK **before**
   dropping its NOT NULL, usage account NOT NULL/PK, unique nullable Business,
   exactly one SET NULL Business FK per affected table, final language default
   and NOT NULL and final partial indexes. No order-table rewrites. If generated
   SQL has unsafe order, unresolved rename or validation failure, cancel and
   refine Development staging in isolation; never paste reference DDL into Production.
2. After separately approved contract Publish, check `catalog`, `verify` and
   `preflight` again before writers resume. Take a recovery point. Restore the
   reviewed normal build script and ensure no migration is proposed. Keep checkout
   disabled and Menu Import off. Validate the exact final build on an isolated copy
   with providers blocked; then approve the normal application Publish. A preview
   using copied data must not send mail, payments, analytics or paid API traffic.
3. Check health, logs, owner and staff scope, published Cafe, old campaign short
   code and destination, Cafe QR, unchanged General limits and AI balances,
   entitlement eligibility and order history. Do not generate paid AI traffic.
   Confirm webhook 2xx recovery and reconcile every event since watermark including
   delayed captures and refunds against provider records. A 2xx alone is not proof:
   unmatched orders can be acknowledged, and paid provisioning errors can become
   `NEEDS_REVIEW`. Use authorized order reconciliation/retry, not another charge.
   Verify one entitlement and no duplicate fulfilment, email or purchase. Preserve
   original domain, local purchase markers and order transaction IDs. Browser
   tracking is not a durable webhook ledger; never synthesize missed purchase events.
4. Only after sign-off restore checkout in Publishing and republish with no schema
   diff if required. Confirm LIVE configuration and order recovery without making
   a real charge. Recheck reconciliation after delayed retries and at 24 hours.
   Re-enable a disabled endpoint in Razorpay Dashboard only after fixing delivery.
   Restore Development workflows only on final catalog. Retain protected audit logs.

## Abort and recovery

- Before conversion: cancel pending Publish; check actual catalog even on failed
  promotion. Leave compatible additions. Return to a known compatible legacy build
  only after validation, without reversing schema. Undo Development A with B only
  if A succeeded and data stayed frozen. A failed DO rolls back; inspect before retry.
- Interrupted conversion: keep maintenance. Check the marker and `verify` from a
  new session. Wait out any running transaction. If absent and all target tables
  empty, fix the cause, rerun preflight, then retry the same approved statement.
  If present, verify; never delete it, reset balances or re-copy. Partial unmarked
  state, later legacy writes or mismatches require investigation, not automatic retry.
- After conversion: no legacy writers, even before contract. Keep/reinstate
  maintenance and prefer forward repair or a compatible final binary. If payment
  safety margin shrinks, escalate immediately to the payment operator for provider
  reconciliation and preservation of pending events; do not simply wait 24 hours.
- Disaster only: freeze all writes, preserve post-point payment and customer changes,
  obtain explicit loss-window approval. **Database → Production → Settings →
  Advanced → Point-in-time recovery → Restore database**, choose verified UTC
  timestamp, check target, then **Restore**. This replaces live data, not code or
  external payments. Match application to restored catalog before reconnecting,
  reconcile every post-point change and provider event (including already acknowledged
  receipts), verify all preservation gates and obtain reopening approval. Do not
  restore if later writes cannot be reconstructed safely.

## Decision

Only read-only preflight is recommended next. Blocking live execution: actual
published revision/routing, complete current schema and data gates, ability to
stage Development without losing detached mappings, backup/restore drill, approved
single-statement operator path, timed freeze with all providers covered, actual
managed diffs and preview validation, and explicit owner approvals. The package is
not an automatically deployable one-step migration.

References: [Publish](https://docs.replit.com/features/data-and-storage/publish-database-changes),
[SQL console](https://docs.replit.com/features/data-and-storage/work-with-your-data),
[recovery](https://docs.replit.com/features/data-and-storage/data-recovery),
[Razorpay delivery](https://razorpay.com/docs/webhooks/best-practices).
