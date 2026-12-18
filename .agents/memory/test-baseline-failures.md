---
name: Test baseline and isolation rules
description: How to run the API/web suites with no paid calls, the matched baseline, and the shared-Development-database isolation rules that caused earlier "baseline" failures.
---

Historical green runs are not evidence for a later revision. For an isolated PostgreSQL test cluster, run initdb, pg_ctl, tests and shutdown in one shell with a private socket and no TCP listener. Use Drizzle's exported SQL in a single transaction with foreign keys after unique indexes, verifying all statements are retained.

**Why:** background PostgreSQL exits with its shell, and a fresh Drizzle push can exit zero despite SQLSTATE 42830 on the café composite key. Surprise Me tests pinned to the shared database system identifier will still refuse an isolated cluster; report those failures, never impersonate that cluster.

Isolation rules learned from those failures:
- SUPER_ADMIN fixtures must allowlist their own disposable emails in `SUPER_ADMIN_EMAILS` for the test process, or sign-in demotes and suspends them (403 / `USER_SUSPENDED`).
- The shared Development database holds genuine businesses and orders. Never assert an exact list of workspace businesses, never assume an admin queue fits on page one, and never let time-window jobs (abandoned-order cleanup, oldest-first with batch 1) see genuine rows: run them in an isolated historical window.
- Fixture provider IDs (email message IDs, webhook event IDs) must be unique per test; lookups by message ID use LIMIT 1.
- Surprise Me tests must route platform spending to a test-only platform row; the genuine `PLATFORM:{UTC day}` row is a real shared allowance.
- Web page tests that mock `@workspace/api-client-react` must include every generated hook the component calls.

**Why:** the user requires matched isolated comparisons and forbids tests from consuming genuine allowances or making paid provider calls.
**How to apply:** run the API suite as `env -u UPSTASH_REDIS_REST_URL -u UPSTASH_REDIS_REST_TOKEN pnpm exec tsx --import ./src/testSupport/blockPaidProviders.ts --test --test-concurrency=1 'src/**/*.test.ts'` from `artifacts/api-server` (the package `test` script refuses here because `REPLIT_ENVIRONMENT=production`). The preload blocks paid AI hosts. Web: `vitest run --maxWorkers=1 --no-file-parallelism`. Known flakes: shared-Redis rate-limit windows when Upstash is set, `marketing-prerender` under machine load, `publicReview` rate tests; rerun before calling them regressions.

Replit documentation clarifies that `REPLIT_ENVIRONMENT=production` in the workspace shell does not indicate a production database; a published app is marked with `REPLIT_DEPLOYMENT=1`, while the Project Editor uses Development. **Why:** schema setup once failed because it treated the shell's platform label as the database target. **How to apply:** use `REPLIT_DEPLOYMENT`/`NODE_ENV` to detect a deployed process and verify the connected database identity before any schema write; do not unset or override `REPLIT_ENVIRONMENT` as a workaround.
