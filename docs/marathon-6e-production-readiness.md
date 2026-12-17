# Marathon 6E — Production Readiness Runbook (Prepared Only — Not Executed)

> **Status:** Development-only release-readiness artifact recorded on 2026-12-17.  
> **Not executed:** No production database queries, production migrations, Publish, or deployments have been performed.

---

## 1. Required Production Environment Configuration Checklist

Verify all required secrets and environment variables in Replit Production before Publish. Never store secret values in code, logs, or documentation.

### Core platform & authentication
- [ ] `DATABASE_URL` — Managed Replit Production PostgreSQL connection string (distinct from Development `heliumdb`, OID `16384`).
- [ ] `PUBLIC_APP_ORIGIN=https://5-star.ai` — Canonical HTTPS origin used in QR codes, short links, and meta tags (enforced at startup in production).
- [ ] `CORS_ALLOWED_ORIGINS` — Exact comma-separated HTTPS frontend origins allowed for credentialed requests (`https://5-star.ai` and any approved alias; no wildcards).
- [ ] `CLERK_PUBLISHABLE_KEY`, `CLERK_SECRET_KEY`, `VITE_CLERK_PUBLISHABLE_KEY` — Production Clerk instance keys (with custom Google OAuth branding configured in the Replit Auth pane if needed).
- [ ] `SESSION_SECRET` — Strong production session secret.
- [ ] `SUPER_ADMIN_EMAILS` — Exact comma-separated platform Super Admin allowlist.

### Rate limiting & object storage
- [ ] `UPSTASH_REDIS_REST_URL` and `UPSTASH_REDIS_REST_TOKEN` — Required in production; server validates both at startup and fails closed (`503`) if unavailable.
- [ ] `DEFAULT_OBJECT_STORAGE_BUCKET_ID`, `PRIVATE_OBJECT_DIR`, `PUBLIC_OBJECT_SEARCH_PATHS` — App Storage configuration for private menu-import uploads and public published menu/Cafe assets.

### Integrations & AI providers (if activated)
- [ ] `CAFE_MENU_IMPORT_ENABLED=false` — Set to `false` during initial Phase 1 rollout to keep AI Menu Import (“Import with AI”) independently disabled through the existing `IMPORT_NOT_AVAILABLE` path without changing model defaults or affecting deterministic Excel/CSV/Google Sheets import.
- [ ] `AI_INTEGRATIONS_OPENROUTER_API_KEY` and `AI_INTEGRATIONS_OPENROUTER_BASE_URL` — Only required if AI features (Review Drafts, Surprise Me, AI Menu Import) are enabled in production.
- [ ] `GOOGLE_MAPS_API_KEY` — Server-side only (never exposed to frontend).
- [ ] `RAZORPAY_KEY_ID`, `RAZORPAY_KEY_SECRET`, `RAZORPAY_WEBHOOK_SECRET`, `RAZORPAY_OFFER_ID` — Unchanged existing product checkout configuration.
- [ ] `RESEND_WEBHOOK_SECRET` and connected Resend integration — Unchanged existing transactional email configuration.
- [ ] `BNDLE_SOCIAL_API` — Unchanged existing social/review provider configuration.

---

## 2. Additive Database Schema & Migration Inventory

All Cafe/Restaurant (Marathons 1–6) tables are additive. No schema changes or migrations were added by the Marathon 6D Structured Spreadsheet Menu Import.

### Existing Cafe/Restaurant tables (29 tables in Development `heliumdb`)
1. **Marathon 1 — Cafe Profile & Team Access** (`lib/db/src/schema/cafeRestaurantProfiles.ts`, `cafeRestaurantMemberships.ts`, `cafeRestaurantInvitations.ts`)
   - `cafe_restaurant_profiles`
   - `cafe_restaurant_memberships`
   - `cafe_restaurant_invitations`
2. **Marathon 2 — Digital Menu, Published Revisions & Chef’s Specials** (`lib/db/src/schema/cafeRestaurantMenus.ts`)
   - `cafe_restaurant_menu_settings`
   - `cafe_restaurant_menu_categories`
   - `cafe_restaurant_menu_items`
   - `cafe_restaurant_menu_variants`
   - `cafe_restaurant_chef_specials`
   - `cafe_restaurant_chef_special_items`
   - `cafe_restaurant_menu_revisions`
   - `cafe_restaurant_menu_revision_assets`
3. **Marathon 3 — AI Menu Import & Spend Ledger** (`lib/db/src/schema/cafeMenuImports.ts`)
   - `cafe_restaurant_menu_import_jobs`
   - `cafe_restaurant_menu_import_files`
   - `cafe_restaurant_menu_import_pages`
   - `cafe_restaurant_menu_import_categories`
   - `cafe_restaurant_menu_import_items`
   - `cafe_restaurant_menu_import_usage`
4. **Marathon 4 — Surprise Me** (`lib/db/src/schema/cafeRestaurantSurpriseMe.ts`)
   - `cafe_restaurant_surprise_me_settings`
   - `cafe_restaurant_surprise_me_category_metadata`
   - `cafe_restaurant_surprise_me_item_metadata`
   - `cafe_restaurant_surprise_me_reservations`
   - `cafe_restaurant_surprise_me_usage_periods`
5. **Marathon 5 — Engagement Utilities** (`lib/db/src/schema/cafeRestaurantEngagement.ts`)
   - `cafe_restaurant_wifi_settings`
   - `cafe_restaurant_game_settings`
   - `cafe_restaurant_review_settings`
   - `cafe_restaurant_review_keywords`
   - `cafe_restaurant_offer_settings`
   - `cafe_restaurant_offers`
6. **Marathon 6 — Guest Analytics** (`lib/db/src/schema/cafeRestaurantAnalytics.ts`)
   - `cafe_restaurant_analytics_settings`
   - `cafe_restaurant_analytics_daily`

### Pre-existing schema prerequisite (from `replit.md`)
- Core team tables (`business_memberships`, `team_invitations`, `team_audit_events`) and enum additions (`TEAM_MEMBER`, `CAFE_TEAM_MEMBER`) must be applied via the Replit Publish managed schema diff — **never** via `db:push` against production and **never** via startup DDL.
- Schema readiness probes (`cafeRestaurantSchemaReadiness`, `cafeMenuSchemaReadiness`, `cafeRestaurantEngagementSchemaReadiness`) isolate Cafe endpoints with safe `503` responses if additive tables are absent, keeping all non-Cafe routes operational.

---

## 3. Backup & Rollback Procedures

### Pre-deployment backup
1. Confirm an automatic Replit checkpoint exists immediately before Publish.
2. Take a managed PostgreSQL snapshot / backup from the Replit Database pane prior to applying any production schema diff.
3. Record the exact Git commit SHA and Publish deployment ID.

### Staged rollback (prefer non-destructive mitigation first)
1. **Feature-level disablement (zero data loss):**
   - Unpublish affected Cafe profiles (reverts public `/cafe/:slug` to hidden) or toggle individual utilities off (`menu`, `surpriseMe`, `wifi`, `games`, `reviews`, `offers`, `analytics`).
   - Disable AI Menu Import / Surprise Me activation if any provider anomaly occurs; deterministic Excel/CSV/Google Sheets import remains unaffected.
2. **Application rollback:**
   - Roll back the deployment to the previous known-good Replit checkpoint / Publish revision.
   - **Never automatically drop populated additive tables** during rollback. Retain all additive tables and rows intact so no tenant menu, special, or analytics data is lost.
3. **Database rollback (last resort):**
   - Restore the pre-deployment PostgreSQL snapshot only if data corruption is confirmed and approved by the owner.

---

## 4. Feature Activation Strategy & Independent AI Off Controls

| Phase | Capabilities Activated | Prerequisite Gate |
| --- | --- | --- |
| **Phase 1 — Core Cafe & Deterministic Menu** | Cafe profile, Digital Menu, Chef’s Specials, Excel/CSV/public Google Sheets import, Wi-Fi, Games, Offers, Guest Analytics, Cafe team roles (Owner/MANAGE/VIEW) | Owner approval of Marathon 6E + production schema diff applied & verified (authenticated Development browser walkthrough completed) |
| **Phase 2 — AI Review Drafts & Surprise Me** | Cafe Google Review AI draft generation, Surprise Me AI recommendations | Separate owner authorization and completion of bounded live-provider verification matrix (`$0.05` review drafts + `$0.08` Surprise Me) |
| **Phase 3 — AI Menu Import (“Import with AI”)** | Automated PDF/photo menu extraction via Claude Haiku 5.5 / Sonnet 5.5 | **Explicit release exception:** Independent held-out benchmark (10–15 unseen real menus, >= 400 price fields, >= 100 variant associations), human ground-truth freeze, separate spend authorization, and pass/waiver decision on the unverified 99% exact-price accuracy gate |

### Independent disablement controls for unverified AI features during Phase 1 rollout
1. **AI Menu Import (“Import with AI”):** Set `CAFE_MENU_IMPORT_ENABLED=false` in the server environment. `getMenuImportModelConfig()` returns `null`, causing `GET .../menu/imports/overview` to report `available: false` (`MODEL_NOT_CONFIGURED`) and `POST .../menu/imports` to fail closed (`IMPORT_NOT_AVAILABLE`), without changing model defaults (`anthropic/claude-haiku-5.5` / `anthropic/claude-sonnet-5.5`) or affecting Excel/CSV/Google Sheets import. Additionally, schema readiness (`isMenuImportSchemaReady()`) isolates AI Menu Import with `503 CAFE_MENU_IMPORT_UNAVAILABLE` if its 6 additive tables are absent.
2. **Surprise Me:** Defaults off per Cafe (`cafe_restaurant_surprise_me_settings.enabled = false`). Controlled independently in each Cafe workspace; public `/api/v1/public/cafe/:slug/surprise-me` returns `404` while disabled without affecting Menu, Wi-Fi, Games, Offers, Reviews, or Analytics.
3. **Cafe Google Reviews (AI drafts):** Defaults off per Cafe (`cafe_restaurant_review_settings.enabled = false`, and also requires an explicit linked campaign). Controlled independently in each Cafe workspace. Additionally, organization `aiQuota = 0` blocks AI draft generation (`429`) while preserving the manual “Write your own review on Google” guest path.

---

## 5. Staged Deployment Procedure (Do Not Execute Until Approved)

1. Confirm all Marathon 6E gates are approved or explicitly waived by the owner.
2. Verify `pnpm run typecheck`, API build, web production build (`verify:marketing` + `test:server`), and full isolated API/web suites pass on the exact release commit.
3. Confirm all production secrets and environment variables in Section 1 are set.
4. Review the Replit Publish database diff carefully: **approve only additive enum/table/index/constraint changes**; abort if any unexpected `DROP` or destructive `ALTER` appears.
5. Execute Publish through the Replit Publish pane.
6. Run read-only schema catalog verification (`verify-team-schema` and Cafe table presence check) from the Database pane against Production.
7. Proceed to Section 6 Post-Deployment Smoke Tests before announcing availability.

---

## 6. Post-Deployment Smoke-Test Checklist

Run against Production (`https://5-star.ai`) immediately after Publish using an authorized owner account and a disposable test Cafe (unpublished after verification):

- [ ] **Static & SPA routing:**
  - `GET /` returns 200 with prerendered marketing HTML.
  - `GET /downloads/5-STAR-AI-Menu-Template.xlsx` returns 200 with `application/vnd.openxmlformats-officedocument.spreadsheetml.sheet`.
  - `GET /cafe-restaurant` and `GET /cafe/<test-slug>` return 200 SPA shell (not 404).
  - `GET /cafe/<test-slug>/nonexistent-subroute` returns 404 `noindex`.
- [ ] **Auth & RBAC:**
  - Unauthenticated `POST /api/v1/cafe-restaurant/profiles/<id>/menu/spreadsheet/preview` returns `401`.
  - Sign-in as Owner opens `/cafe-restaurant` without redirect loop; sign-out returns cleanly to `/sign-in`.
  - VIEW teammate receives read-only UI and `403` on spreadsheet import endpoints; unrelated tenant receives `404`.
- [ ] **Spreadsheet Import & Published-Menu Protection:**
  - Download template -> upload `.xlsx` -> preview -> `MERGE` into draft -> confirm draft updated while published `/cafe/<test-slug>/menu` stays unchanged until explicit Publish.
  - Verify existing dish photo, dish ID, and Chef’s Special link remain intact after `MERGE`.
- [ ] **Public Guest Utilities (anonymous browser, mobile 390×844):**
  - Load `/cafe/<test-slug>`, Menu, Wi-Fi (copy feedback), Games (both Tic-tac-toe & Memory Match), Offers, and Google Reviews (“Write your own” path without submitting a real Google review).
  - Confirm zero console errors, zero horizontal overflow, and disabled utilities return unavailable state (not retry error).
- [ ] **Cleanup:** Unpublish the disposable test Cafe and remove test teammates.

---

## 7. Known Limitations & Unresolved Release Gates

1. **AI Menu Import 99% exact-price accuracy target — OPEN (Explicit Release Exception):** The independent held-out benchmark remains paused (`DRAFT`). Zero paid AI calls were made in 6D/6E. The 99% exact-price and variant-mapping target is **unverified and not passed**. Activation requires a separate explicit owner decision.
2. **Live-provider verification for Surprise Me & Cafe Review Drafts — OPEN:** Paused under the 6D testing plan with zero paid AI calls. All deterministic rules, quotas, reservations, fallbacks, and UI states are verified with fake providers; live OpenRouter provider behavior remains unverified.
3. **Authenticated live-browser E2E for Structured Spreadsheet Menu Import — VERIFIED IN DEVELOPMENT:** Completed via normal Clerk Owner sign-in (Takeover, zero auth bypass) on disposable Development Cafe `6D Synthetic Brew House` (`233ddf39-89d1-4c1c-84d9-2da58f2fcac4`), confirming official `.xlsx` template download & upload, CSV multi-variant upload, Merge & Replace preview/apply, dish ID and Chef’s Special preservation, published-menu protection across both Merge and Replace, inline CSV and Google Sheets error handling, mobile `390×844` zero horizontal overflow, and cleanup back to `DRAFT`. Combined with Express + real Development PostgreSQL RBAC/tenant isolation and image-preservation integration tests (`cafeSpreadsheetMenuImport.route.test.ts`). Note: Vite’s Development server serves `/downloads/5-STAR-AI-Menu-Template.xlsx` without an explicit `Content-Type` header; production `server.mjs` explicitly serves `application/vnd.openxmlformats-officedocument.spreadsheetml.sheet` (verified by `server.test.mjs` 14/14 and to be re-confirmed in Section 6 post-deployment smoke test).
4. **Mobile performance measurement environment limitation:** Cold/warm mobile metrics were captured in headless Chromium (`390×844`, `isMobile: true`) against the local production `server.mjs` bundle on loopback (unthrottled CPU/network), with mocked public Cafe API responses (since `6d-synthetic-brew-house` is `DRAFT` and Playwright `page.route` bypasses browser HTTP cache on intercepted pages). Real-network 4G mobile profiling should be confirmed during post-deployment smoke testing.
5. **Unrelated Development startup log (`abandoned_product_order_personal_data_retention_cleanup`, `errors: 1`):** Classified via read-only inspection as a single historical Development `product_orders` row (`309b888d-6ebd-48c8-9f3a-5343c710274e`, `FAILED`, created `2026-11-10`) whose Razorpay provider lookup fails closed without modifying or logging personal data. Unrelated to Cafe/Restaurant.
6. **Production team-schema rollout (`replit.md`):** Prior post-Publish catalog check noted missing team tables/enums in Production; these must be applied via the managed Publish diff before enabling teammate logins.
