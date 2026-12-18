---
name: Test baseline and isolation rules
description: How to run the API/web suites with no paid calls, the matched baseline, and the shared-Development-database isolation rules that caused earlier "baseline" failures.
---

Historical green runs are not evidence for a later revision. For an isolated PostgreSQL test cluster, run initdb, pg_ctl, tests and shutdown in one shell with a private socket and no TCP listener. Raw `drizzle-kit export` orders composite foreign keys before the unique indexes they reference; do not apply it unmodified. Keep every exported statement, apply base tables and indexes first, then the foreign keys in one fail-fast transaction.

**Why:** A fresh-cluster reproduction fails at the Chef's Special composite foreign key because its referenced unique index occurs later in the raw export. A failed `drizzle-kit push` can also exit zero despite SQLSTATE 42830. Never impersonate the shared database identifier to get tests to pass. Node 24 net.connect passes a normalized [options, callback] tuple to Socket.connect; a test network guard must inspect the nested options to avoid blocking the local Express server.

Isolation rules learned from those failures:
- SUPER_ADMIN fixtures must allowlist their own disposable emails in `SUPER_ADMIN_EMAILS` for the test process, or sign-in demotes and suspends them (403 / `USER_SUSPENDED`).
- The shared Development database holds genuine businesses and orders. Never assert an exact list of workspace businesses, never assume an admin queue fits on page one, and never let time-window jobs (abandoned-order cleanup, oldest-first with batch 1) see genuine rows: run them in an isolated historical window.
- Fixture provider IDs (email message IDs, webhook event IDs) must be unique per test; lookups by message ID use LIMIT 1.
- Surprise Me tests must route platform spending to a test-only platform row; the genuine `PLATFORM:{UTC day}` row is a real shared allowance.
- Web page tests that mock `@workspace/api-client-react` must include every generated hook the component calls.

**Why:** the user requires matched isolated comparisons and forbids tests from consuming genuine allowances or making paid provider calls.
**How to apply:** Run API tests through `pnpm --filter @workspace/api-server test`, never a direct test glob that could inherit the shared workspace database. Keep synthetic provider configuration in the isolated process: even mocked SDKs validate that keys exist before reaching fake adapters. Use the normal default frontend test runner for release evidence.

Replit documentation clarifies that `REPLIT_ENVIRONMENT=production` in the workspace shell does not indicate a production database; a published app is marked with `REPLIT_DEPLOYMENT=1`, while the Project Editor uses Development. **Why:** schema setup once failed because it treated the shell's platform label as the database target. **How to apply:** use `REPLIT_DEPLOYMENT`/`NODE_ENV` to detect a deployed process and verify the connected database identity before any schema write; do not unset or override `REPLIT_ENVIRONMENT` as a workaround.
