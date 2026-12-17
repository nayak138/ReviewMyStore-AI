# Threat Model

## Project Overview

5-STAR.AI is a multi-tenant SaaS that helps local businesses collect Google Reviews using AI-assisted review drafting, QR codes, and shareable short links. The production API is Express 5 (`artifacts/api-server`, mounted under `/api`, versioned under `/v1`); the web app is React + Vite (`artifacts/reviewmystore`); data is stored in PostgreSQL via Drizzle. Clerk authenticates users and sessions; local Postgres roles and tenant relationships authorize application actions. The app is publicly deployed at https://5-star.ai and assumes `NODE_ENV=production`.

## Assets

- **User/org accounts and sessions** — Clerk identities bridged to local users, roles, and tenant relationships; compromise can permit impersonation or cross-tenant access.
- **Tenant business data** — businesses, campaigns, managed reviews, private customer feedback and contact details, analytics, social accounts, and OAuth tokens.
- **Application secrets** — Clerk secret, database URL, Google Maps key, AI provider key, Upstash Redis token, and object-storage credentials.
- **Provider usage and business state** — paid AI and Google Places calls, order/payment records, entitlements, and owner-configured feature permissions.

## Trust Boundaries

- **Public / unauthenticated** — public review and demo routes, short redirects, Google Places proxy, demo requests, customer feedback submission, QR endpoints, public product-order endpoints, and explicitly public object routes.
- **Authenticated tenant** — business, campaign, review, feedback, social, team, Cafe, and private storage operations. These require a Clerk-authenticated local user plus organization/membership/feature authorization at the server.
- **Platform administration** — Super Admin and separately granted platform-business staff operations; elevated actions must check the local Postgres authorization state.
- **Client / server** — browser bundles and frontend environment are public. Clerk publishable key and public origins are client configuration; provider and database credentials remain server-side.
- **Server / database and external services** — the API has privileged database access and makes authenticated requests to Clerk, Google, AI, Meta, payment, email, Redis, and object-storage services.

## Scan Anchors

- Production entrypoints: `artifacts/api-server/src/app.ts`, `routes/index.ts`, and `artifacts/api-server/src/routes/*`.
- Identity and authorization: `middlewares/requireAuth.ts`, `services/authService.ts`, `services/businessAccessService.ts`, `services/platformBusinessAccess.ts`, `services/teamService.ts`, and Cafe services/routes.
- Provider/storage boundaries: `services/googleBusinessService.ts`, `services/socialMediaService.ts`, `routes/*Webhook.ts`, `routes/places.ts`, `routes/storage.ts`, `lib/objectStorage.ts`, and `lib/objectAcl.ts`.
- Rate limits are Upstash-backed, fail closed, and use resolved `req.ip`; individual route budgets are not necessarily aggregate spend budgets.
- Dev-only unless production reachability is shown: `artifacts/mockup-sandbox`, `artifacts/reviewmystore-video`, and `artifacts/reviewmystore-product-video`.

## Threat Categories

### Spoofing

Clerk establishes user identity, but app roles and tenant access must come from local database state, not client input or untrusted Clerk claims. Invitations and payment/email webhooks must be bound to intended recipients or verified with provider signatures. Role changes must be re-evaluated against the current allowlist: `authService.touchLastLogin` promotes currently allowlisted users and suspends a persisted SUPER_ADMIN whose email is no longer allowlisted.

### Elevation of Privilege and Tenant Isolation

Every read and mutation must enforce the specific user's organization, business membership, and feature grant on the server. Owners are scoped to their organization; team members require active business membership and the requested feature/action grant. Scan review identified a gap in `GET /v1/feedback`: the list query is membership- and organization-scoped, but does not enforce `feedbackPermission`, so a teammate lacking that grant can read private customer feedback and contact details. This is an authorization requirement for every list/read path as well as writes. Admin and platform-business operations must likewise check server-side roles/grants rather than rely on frontend visibility.

### Information Disclosure

Private feedback, customer contact details, social tokens, and tenant records must not cross user/tenant boundaries. Business object queries should be scoped to both object and authorized organization/membership before disclosure. Public redirect targets should remain internal paths; provider secrets must never be returned to clients. Object storage uploads are authenticated and finalized against their initiating user; public asset delivery is ACL-gated for private storage, and shared-bucket assets are downloads by default, with inline treatment limited to a safe raster-image MIME allowlist and `nosniff` on object responses.

### Tampering

Client-supplied roles, organization IDs, business IDs, prices, status fields, and upload metadata are untrusted. Mutations must validate allowed fields and enforce authorization before writing. Webhook-driven payment/order transitions require signature verification and provider-side payment confirmation.

### Denial of Service / Cost Abuse

Public endpoints can consume paid external services. Public AI generation has global usage controls in addition to per-IP limits, but Google Places proxy routes have per-IP rate limits without an application-wide request or spend ceiling; distributed callers can create paid autocomplete requests and exhaust provider quota. Unauthenticated or public paid operations require bounded input, per-client controls, and aggregate provider-usage budgets/alerts. All request bodies, uploads, and provider operations must remain bounded and have timeouts.

### SSRF and Injection

User-controlled business content and uploaded documents must not select arbitrary server-side network destinations or filesystem paths. Provider destinations should remain fixed/allowlisted, parsers and import pipelines must constrain input size and format, and database access must use parameterized ORM/query APIs. Production responses must not interpret attacker-supplied text as HTML.
