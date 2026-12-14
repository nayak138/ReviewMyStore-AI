# 5-STAR.AI

Multi-tenant SaaS that helps local businesses collect more Google Reviews using AI-assisted review drafting, QR codes, and shareable short links.

## Run & Operate

- `pnpm --filter @workspace/api-server run dev` — run the API server
- `pnpm --filter @workspace/api-server run cleanup:business-images` — dry-run the legacy business-image cleanup; see `docs/business-image-cleanup.md` before using `--apply`
- `pnpm --filter @workspace/reviewmystore run dev` — run the web app
- `pnpm run typecheck` — full typecheck across all packages
- `pnpm run build` — typecheck + build all packages
- `pnpm --filter @workspace/api-spec run codegen` — regenerate API hooks and Zod schemas from the OpenAPI spec
- `pnpm --filter @workspace/db run push` — push DB schema changes (dev only)
- `pnpm --filter @workspace/scripts run ensure-team-schema` — apply the additive team enums/tables/indexes to development (never production)
- `pnpm --filter @workspace/scripts run ensure-business-subscription-schema` — add per-business subscription settings and private agency notes to development (never production)
- `pnpm --filter @workspace/scripts run verify-team-schema` — fail-fast readiness check for the development database
- Required env: `DATABASE_URL` — Postgres connection string
- Required secrets: `CLERK_SECRET_KEY`, `CLERK_PUBLISHABLE_KEY`, `VITE_CLERK_PUBLISHABLE_KEY` (Replit-managed Clerk)
- Required in production: `PUBLIC_APP_ORIGIN=https://5-star.ai` — canonical HTTPS origin used in downloaded campaign QR codes; local development may omit it
- Optional env: `SUPER_ADMIN_EMAILS` — comma-separated emails that get provisioned as platform SUPER_ADMIN on first sign-in instead of getting their own Organization
- Optional env: `DEMO_ALERT_EMAILS` — comma-separated recipients for demo-request alerts
- Clerk handles authentication and application email delivery through its configured sender (`notifications@5-star.ai`)
- Product-order confirmation emails use the connected Resend integration. Optional `RESEND_WEBHOOK_SECRET` enables signed hard-bounce updates at `/api/v1/product-orders/email/webhook`; configure the corresponding Resend webhook for `email.bounced` before expecting automatic bounce recognition.
- Optional env: `CORS_ALLOWED_ORIGINS` — comma-separated exact frontend origins allowed to make credentialed cross-origin requests; same-origin requests remain supported, and unknown browser origins are rejected for preflight/state-changing requests
- Required for object storage: `PRIVATE_OBJECT_DIR` and `PUBLIC_OBJECT_SEARCH_PATHS` — authenticated uploads are finalized with an ACL; public-asset delivery continues to require an explicit public ACL

## Public Google Places proxy

- The unauthenticated autocomplete, details, and photo routes are limited per resolved client IP to 30, 20, and 30 requests per 60 seconds, respectively. All API rate limits use the shared Upstash Redis counter described in [`docs/rate-limiting.md`](docs/rate-limiting.md).
- Provider calls have a 10-second timeout. Successful autocomplete results are cached for 30 seconds, place details for 10 minutes, and photo bytes for up to 1 hour in bounded process-local caches. Photo responses retain a one-day browser cache header.
- `GOOGLE_MAPS_API_KEY` is used only by the API server and must never be added to frontend configuration or client-visible URLs.

## API rate limiting

- Production requires Upstash Redis REST configuration (`UPSTASH_REDIS_REST_URL` and `UPSTASH_REDIS_REST_TOKEN`). The server validates both at startup and fails closed with a safe `503` if rate-limit storage becomes unavailable.
- Local development can omit both variables and uses a capped, expiring in-memory store; it is for single-process development only and does not coordinate across instances.
- Endpoint budgets and outage behavior are documented in [`docs/rate-limiting.md`](docs/rate-limiting.md).

## Stack

- pnpm workspaces, Node.js 24, TypeScript 5.9
- API: Express 5
- DB: PostgreSQL + Drizzle ORM
- Auth: Replit-managed Clerk (cookie-based sessions on web), bridged to a local `users` table for app-level roles/RBAC
- Validation: Zod v4 (`zod/v4`), `drizzle-zod`
- API codegen: Orval (from OpenAPI spec)
- Frontend: React + Vite, Tailwind v4, shadcn/ui, wouter, TanStack Query
- Build: esbuild (CJS bundle)

## Where things live

- `lib/api-spec/openapi.yaml` — API contract source of truth; run codegen after editing
- `lib/api-zod/src/generated`, `lib/api-client-react/src/generated` — generated Zod schemas + React Query hooks, never hand-edited
- `lib/db/src/schema/` — Drizzle table definitions (`organizations.ts`, `users.ts`)
- `artifacts/api-server/src/routes/` — Express routes, mounted under `/api` (versioned routes like `/v1/auth/me` live under that)
- `artifacts/api-server/src/services/` — business logic (JIT user/org provisioning, admin queries)
- `artifacts/api-server/src/middlewares/requireAuth.ts` — `requireAuth` (Clerk session -> local `appUser`) and `requireRole` (RBAC) middleware
- `artifacts/reviewmystore/` — main web app (public marketing site + authenticated dashboard)

## Architecture decisions

- **Auth is Clerk, authorization is ours.** Clerk owns login/session; on first authenticated request we JIT-provision a local `users` row bridged by `clerkUserId`. App roles (`SUPER_ADMIN`, `OWNER`) and org-scoping live only in Postgres, enforced by `requireAuth`/`requireRole` — never trust Clerk claims for authorization.
- **Teams are business-scoped.** `TEAM_MEMBER` accounts never receive agency-owner privileges; every business request resolves membership and feature/action grants server-side. Owners retain agency settings, business lifecycle, provider authorization, and team management.
- **Team schema readiness is additive.** Before publishing a release that enables team login, apply and verify the additive `business_memberships`, `team_invitations`, `team_audit_events`, permission enums, and `TEAM_MEMBER` changes in the target database. Do not use destructive schema reconciliation; confirm the tables and columns exist in the published database before enabling invitations.
- **Team schema release gate.** The post-merge setup applies the additive team schema to development and runs `verify-team-schema`. Before Publish, run that check again and review the Publish diff for only enum/table/index/constraint additions. After Publish, run the same catalog check against the published database from the Database pane before enabling invitations or TEAM_MEMBER login. If the rollout fails, do not run `db:push` against production or add startup DDL: leave invitations disabled, fix the development schema/bootstrap, rerun the development check, and retry Publish. If a bad change has already merged, use the prior checkpoint to restore the application code before retrying.
- **Team schema release checklist (recorded 2026-09-23).** Development verification must pass before Publish. The post-Publish production catalog check currently **FAILED**: `user_role` is still `SUPER_ADMIN, OWNER` (missing `TEAM_MEMBER`); `team_permission`, `analytics_permission`, and `team_invitation_status` are missing; all 42 team-table columns, 10 indexes, 3 primary keys, and 10 foreign keys are missing. The 1 existing `users.role` column check passed. Invitations and TEAM_MEMBER access remain disabled. Recovery is to apply the additive change through the user-approved Publish flow, never `db:push` against production or startup DDL, then rerun `pnpm --filter @workspace/scripts run verify-team-schema` against the published database from the Database pane and record a passing result here before enabling invitations.
- **SUPER_ADMIN bootstrapping** is via an allowlist env var (`SUPER_ADMIN_EMAILS`), checked only at JIT-provisioning time. Anyone else who signs up becomes an `OWNER` with a freshly created Organization (registration is open, no gating in the MVP).
- **Organizations carry future-billing fields** (`plan`, `subscriptionStatus`, `aiQuota`, `businessesLimit`, `startDate`/`renewalDate`/`expiryDate`) even though there's no payment integration yet — a Super Admin manages these manually until Stripe (or similar) is wired up later. `aiQuota` is a lifetime remaining-generation allowance until a billing-period ledger is introduced.
- **`organizationId` is nullable on `users`** — SUPER_ADMIN accounts are platform-wide and not scoped to a tenant; every OWNER must have exactly one Organization.

## Product

Sprints 1–4 (built): project scaffolding, Clerk authentication, Organization/User data model, RBAC (SUPER_ADMIN vs OWNER), public marketing page, branded sign-in/sign-up, authenticated dashboard; Businesses & Campaigns CRUD with Google Places lookup; public customer review page with AI review generation (keyword-driven, generation limits); QR code system (PNG/SVG/print-ready 4×6" PDF per campaign, dynamic short links `/r/{code}`); analytics foundation (append-only `scan_events` logging QR scans, generated reviews, Google click-throughs, calls, and saved contacts with UA/geo/referrer); dashboard with real metrics (scans, review actions, redirects, top campaigns, recent activity). Future sprints: Advanced Analytics/charts, Orders, Billing/Stripe, Teams, Notifications, Super Admin.

- Cafe menu requirements approved for Marathon 2: restaurant timezone defaults to `Asia/Kolkata` and is editable per restaurant; Chef’s Specials use one-time start/end schedules only, with recurring schedules deferred. Menu photos must be optimized WebP, target 10 KB (preferred 8–12 KB), and never exceed 20,000 bytes. Missing or failed dish photos must not display placeholders or reserve empty image space. Preserve Marathon 1 Cafe profile and restaurant-specific teammate permissions.

## User preferences

- **Strict sprint-by-sprint approval process.** Build only the current sprint's scope (per the project's milestone breakdown). After finishing a sprint: run the app, fix all TS/build errors, verify it works, then STOP and wait for explicit user approval before starting the next sprint. Never auto-continue past a sprint boundary.
- No Stripe/payment integration in the MVP. Registration is open — any signed-up user gets full access immediately, no plan gating.
- AI review generation must go through an `AIService` abstraction with a dedicated prompt/template module — never call the AI provider directly from routes/controllers/frontend.

## Gotchas

- The Orval-generated Zod schemas use zod v4 top-level validators (`z.uuid()`, `z.email()`, `z.int()`) — the workspace `zod` catalog version must stay on v4, not v3, or `typecheck:libs` fails.
- After changing `lib/db/src/schema/*` or anything else under `lib/`, run `pnpm -w run typecheck:libs` before typechecking an artifact that depends on it — composite project references need rebuilding first.

## Pointers

- See the `pnpm-workspace` skill for workspace structure, TypeScript setup, and package details
