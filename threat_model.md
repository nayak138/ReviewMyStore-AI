# Threat Model

## Project Overview

5-STAR.AI is a multi-tenant SaaS (monorepo, pnpm workspaces) that helps local
businesses collect Google Reviews via AI-assisted review drafting, QR codes, and
shareable short links. Tech stack: Express 5 API server
(`artifacts/api-server`, mounted under `/api`, versioned under `/v1`), React +
Vite web app (`artifacts/reviewmystore`), PostgreSQL + Drizzle ORM. Auth is
Replit-managed Clerk (cookie sessions) bridged to a local `users` table;
authorization is custom in Postgres (`SUPER_ADMIN`, `OWNER`, `TEAM_MEMBER`).
Deployed publicly (autoscale) at https://5-star.ai — all endpoints are
internet-reachable. Assume `NODE_ENV=production`.

## Assets

- **User/org accounts & sessions** — Clerk identities bridged to local users; app
  roles and tenant scoping. Compromise enables impersonation and cross-tenant access.
- **Tenant business data** — businesses, campaigns, managed reviews, private
  customer feedback (PII), analytics, social media accounts and OAuth tokens.
- **Application secrets** — `CLERK_SECRET_KEY`, `DATABASE_URL`,
  `GOOGLE_MAPS_API_KEY` (server-only), OpenRouter/AI provider key, Upstash Redis
  token, object-storage credentials.
- **AI generation budget** — paid third-party AI calls; cost is an asset.

## Trust Boundaries

- **Public / unauthenticated** — publicReview, publicDemoReview, publicRedirect
  (`/r/{code}`), Google Places proxy, demoRequests, feedback (customer submit),
  qr, `storage/public-objects/*`, `storage/public-assets/*`.
- **Authenticated tenant** — businesses, campaigns, reviewManagement, socialMedia,
  teams, storage uploads/objects. Enforced by `requireAuth`/`requireTenantAuth`
  + `businessAccessService` (deny-by-default, org + membership + feature grant).
- **Admin (SUPER_ADMIN)** — `routes/admin.ts`, gated by `requireRole('SUPER_ADMIN')`.
- **Client / Server** — the React bundle is public; only the Clerk *publishable*
  key and `PUBLIC_APP_ORIGIN` may be client-visible. `GOOGLE_MAPS_API_KEY` and
  all secret keys must stay server-side.

## Scan Anchors

- Entry points: `artifacts/api-server/src/routes/*`, mounted in `routes/index.ts`.
- Authorization core: `middlewares/requireAuth.ts`,
  `services/businessAccessService.ts` (reviewed — model is sound; verify every
  route calls it with correct feature+level).
- Auth/JIT provisioning: `services/authService.ts` (`getOrCreateUserForClerkId`,
  `touchLastLogin`, `SUPER_ADMIN_EMAILS` allowlist).
- Object storage: `lib/objectStorage.ts`, `lib/objectAcl.ts`, `routes/storage.ts`
  — content-type is NOT constrained on upload and is reflected on download; no
  CSP/helmet/nosniff in `app.ts`.
- Rate limiting: `middlewares/rateLimit.ts` (Upstash-backed, fails closed, uses
  trusted `req.ip`), origin protection: `middlewares/originProtection.ts`.
- SSRF-relevant: `services/googleBusinessService.ts`, `socialMediaService.ts`,
  `businessUrlValidation.ts`, `routes/places.ts` — destinations reviewed as fixed
  (Google/provider endpoints), no user-controlled SSRF path confirmed.
- Dev-only / ignore unless proven reachable: `artifacts/mockup-sandbox`
  (`/__mockup`), `artifacts/reviewmystore-video`, `reviewmystore-product-video`.

## Threat Categories

### Elevation of Privilege

Authorization is Postgres-based. The `SUPER_ADMIN` role is assigned at JIT
provisioning from `SUPER_ADMIN_EMAILS` but is never revoked when an email leaves
the allowlist — a persisted grant outlives the configuration (see
access-control findings). Team routes correctly restrict to OWNER and only grant
feature permissions (no role escalation to OWNER/SUPER_ADMIN found). Admin routes
consistently apply `requireRole('SUPER_ADMIN')`. Guarantee: role revocation must
track the allowlist; privileged grants must be re-evaluated on each login.

### Tampering / Stored XSS

Object uploads do not constrain the stored `Content-Type`, and public assets are
served from the application origin with the attacker-chosen content type and no
`X-Content-Type-Options: nosniff` or CSP. Since registration is open (any user
becomes an OWNER), an attacker can host HTML/JS on the 5-star.ai origin (see
storage-xss findings). Guarantee: uploaded content served to browsers must have a
safe, server-enforced content type, `nosniff`, and ideally an attachment
disposition / CSP; never reflect client-chosen content type for active content.

### Denial of Service / Cost Abuse

The unauthenticated demo review endpoint calls the paid AI provider with no
tenant quota and only per-IP rate limiting, with large allowed prompt sizes (see
public-endpoints findings). Guarantee: unauthenticated paid operations need a
global cap / budget guard independent of per-IP limits and bounded input sizes.

### Information Disclosure

Public endpoints return only fixed internal redirect targets and do not leak
cross-tenant data in the reviewed scope. `GOOGLE_MAPS_API_KEY` is used only
server-side. Guarantee: keep provider keys server-side; keep public responses
scoped and minimal.

### Spoofing

Clerk owns authentication; the app must never trust Clerk claims for app
authorization (it uses the local `users` table). Rate limiting uses trusted
`req.ip`, not raw `X-Forwarded-For`. No webhook signature bypass found in scope.
