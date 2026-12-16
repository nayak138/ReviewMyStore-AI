# Marathon 6D preparation (Development only)

Recorded 2026-12-16. No paid AI calls, authentication bypasses, production access, or deployments were made during this preparation. Automated tests created and removed disposable synthetic rows in the verified Development database; no manual product-data edits were made.

## Checkpoint and environment

- Final 6C checkpoint: `10412a690ba3c1a9352f1d47d0d6daf3c546bc1b` (`Update API server tests and implement cafe surprise me functionality`).
- Its parent is the accepted 6B checkpoint `b6102f70c6a5f21014347ed297be3960f65aea80`; Git confirms 6B is an ancestor of 6C.
- Worktree was clean at the start of 6D. Current branch is `main`, 118 commits ahead of its tracking branch; nothing was reset or rewritten.
- Read-only Development identity check: database `heliumdb`, OID `16384`, system identifier `7669936998506754068`, PostgreSQL `16.10`. These match the established Development database. SQL did not return an address; the connection host was previously verified as `helium`.
- The Development database currently has no Cafe profiles, no active team memberships, and no `TEAM_MEMBER` users. The requested walkthrough fixtures and role accounts are therefore not available yet.

## Surprise Me test-spending isolation

The production platform key remains `PLATFORM:{UTC day}` when no test namespace is set. The namespace setter is called only from the two Surprise Me test files, and it now rejects calls unless `NODE_ENV=test`. The API test command sets that value only for the test process. The API test preload still blocks paid AI hosts and routes OpenRouter to an unreachable local port.

Therefore normal development/production app processes cannot select a `PLATFORM-TEST:` key through the test setter; their reservation and settlement logic continues to use the genuine platform row and existing Cafe/platform limits. The test namespace affects only its isolated test process. After the tests, there were zero `PLATFORM-TEST:` usage rows, no current-day real platform row, and no Cafe fixtures left behind. The historical 2026-12-15 platform row remains unchanged.

## Independent benchmark intake and freeze protocol

The seven real menus already in the repository were used in Marathon 3 parser/outlier tuning and cannot be used as held-out data. The other saved menu benchmark files are synthetic and cannot substitute for real independent sources. No acceptable new source-menu corpus is currently available.

Required source set:

- 10–15 distinct, previously unseen, real restaurant menus in PDF, JPG, PNG, or WebP form; include page order and source URL or a note that the owner has permission for internal evaluation.
- Across the legible sources, at least 400 price fields and at least 100 explicit variant-to-price associations (for example, Small/Large or Half/Full).
- Include multi-column layouts, at least two scripts/languages, scanned or photographed pages, and variant-heavy menus. Keep degraded/illegible sources in a separate group rather than replacing the legible minimum.
- Prefer an authoritative typed menu or price list for each photographed/scanned source. If no independent source confirms an entry, mark the ground truth unresolved rather than guessing.

Before any model run, create a label pass from the source documents, have a second human or authoritative typed source verify every price and variant association, resolve disagreements, freeze the manifest and truth files, and record their SHA-256 hashes in a committed checkpoint. Do not inspect model outputs until that freeze. No result can be called held-out if a source or its labels have influenced parser, prompt, or rule choices.

## Configured models, pricing, reservations, and proposed matrix

The Development environment has no menu-model override variables, so the source defaults are active:

| Workstream | Configured model(s) | Current OpenRouter input/output price |
| --- | --- | --- |
| Menu import | `anthropic/claude-haiku-5.5` primary; `anthropic/claude-sonnet-5.5` fallback | Haiku $0.10 / $0.50 per million tokens; Sonnet $2 / $10 |
| Cafe Google-review drafts | `openai/gpt-4o-mini` | $0.15 / $0.60 per million tokens |
| Surprise Me | `google/gemini-3-flash-preview` primary; `anthropic/claude-haiku-5.5` fallback | Gemini $0.50 / $3; Haiku $0.10 / $0.50 per million tokens |

Price references checked 2026-12-16:

- [Claude Haiku 5.5](https://openrouter.ai/anthropic/claude-haiku-5.5)
- [Claude Sonnet 5.5](https://openrouter.ai/anthropic/claude-sonnet-5.5)
- [GPT-4o mini](https://openrouter.ai/openai/gpt-4o-mini)
- [Gemini 3 Flash Preview](https://openrouter.ai/google/gemini-3-flash-preview)

Menu import's current default ceilings are 50 pages/job, 3 jobs/restaurant/day, 1 active job/restaurant, 3 concurrent platform jobs, 3 attempts/page, $1/job, $3/restaurant/day, $10/platform/day, and $5 lifetime Development benchmark spend. Existing benchmark ledger usage is $1.953550; the default lifetime cap leaves $3.046450. The menu benchmark runner reserves estimated worst-case cost before each provider call using the page text, images, output-token ceiling, configured per-token prices, and 10% headroom. For illustration, a single vision page at Haiku's 32,000-output ceiling reserves about $0.01812; a one-page Sonnet truncation retry at the 32,000-output ceiling reserves about $0.36234. Actual reservation amounts depend on source pages and batching. The runner's existing global $5 cap does not itself provide a separate $1 incremental run cap; a run-specific preflight/stop guard must be in place before any future paid run.

Surprise Me's existing maximum reservation is $0.01 per recommendation, at most two provider calls, 400 output tokens per call, 200 requests/Cafe/day, $1/Cafe/day, and $10/platform/day. Cafe review sessions allow at most three generations per session; the shared review model allows up to 8,192 output tokens, with existing business/organization quota reservations. Neither usage control may be bypassed for verification.

| Proposed live workstream | Exact planned calls | Hard ceiling | Stop conditions |
| --- | --- | --- | --- |
| Menu import held-out read | One Haiku 5.5 and one Sonnet 5.5 evaluation per labeled page, batching up to 5 pages per request; maximum 44 HTTP provider requests for a corpus of at most 22 pages, including truncation splits. | $1.00 incremental; each created import job ≤$1, restaurant/day ≤$3, platform/day ≤$10, and lifetime benchmark ledger ≤$5. No tuning-set reruns. | First preflight the corpus page count and per-request reservations; do not start unless all calls fit the $1 ceiling and existing ledger cap. The current runner enforces the $5 lifetime cap, not the proposed $1 incremental cap, so add/verify a run-specific pre-call budget guard before live execution. Stop before any reservation would exceed a ceiling. If 22 pages do not satisfy label minimums, do not call models; obtain more sources and rescope. |
| Cafe review drafts | Five generations, one for each rating (1–5), one provider request each. Exercise “write your own” for each rating without AI or submitting a review. | $0.05 total. | Use only a dedicated disposable Development organization/Cafe with at least five available generation allowances. Current review code enforces usage quotas but does not reserve provider dollars; add/verify a test-only pre-call spend guard from the exact bounded prompts and 8,192-token output ceiling before live execution. Stop before a provider request if the next worst-case reservation exceeds the ceiling. |
| Surprise Me | Eight synthetic recommendations; primary first, fallback only under the existing fallback conditions; maximum 16 provider requests. | $0.08 total ($0.01/request maximum). | Use only a dedicated synthetic Development Cafe. Stop before the next request if request, Cafe/day, platform/day, deadline, or test ceiling would be exceeded. |

The prior ~96-call / ~$1.50 estimate mixed tuning-set repeats with only four new menus, so it is not a valid matrix for the requested 10–15-menu held-out cohort. The 44-request menu proposal is a strict ceiling, not a claim that the as-yet-unseen corpus will fit. Final call counts and worst-case reservations must be recalculated after source intake and label freeze; if the target corpus cannot fit, request a revised budget rather than borrowing unused Cafe-review or Surprise Me budget. **No spend is authorized by this proposal, and no paid calls have been made.**

## Browser verification plan and blocker

Actual application screenshots are required at 1280×900 and 390×844. Use only authorized Development sessions; do not forge sessions, bypass Clerk, or use component previews as substitutes. Use mocked provider responses for non-paid UI paths and label evidence accordingly. Do not submit a Google review.

The planned role/data matrix is Owner, assigned MANAGE teammate, assigned VIEW teammate, unrelated tenant, and anonymous customer. Cover all six utilities (published Menu, Surprise Me, Wi-Fi, Games, Google Reviews, Offers), menu edits/publication and published-snapshot isolation, disabled features, settings and error recovery, tenant/permission denials, and analytics totals against known synthetic interactions. For Google Reviews, exercise both “Generate a review draft” and “Write your own review” for each rating, clipboard failure, exhausted allowances, and direct Google access without submission.

**Supported owner-assisted session setup:** In the workspace Agent settings dropdown, open **Advanced settings** and enable **App Testing**. App Testing requires **Power Mode** or **Max Mode**; it is unavailable in Free Mode. Start the browser verification task. When the test pauses for sign-in, choose **Begin take over**, complete ordinary Clerk Development sign-in in the test preview, and return control to Agent. Never send passwords, cookies, or tokens in chat. The test's Clerk sign-in may establish an identity, but never inject OWNER or Cafe permissions: all roles must come from the app's existing authorization and invitation flows.

1. Sign in as a Development OWNER account. Through the app UI, create a uniquely named disposable business and Cafe profile; do not create records with direct SQL. Keep it unpublished until its menu/settings are ready, then publish only this synthetic Cafe for guest-flow checks.
2. From the Cafe's team section, invite two separate test identities using inboxes controlled by the owner. Set one invitation to **Manage this Cafe** and the other to **View only**. Invitations can send email, so use only test inboxes. Accept each through the normal Cafe join route while signed in to its matching Development Clerk identity.
3. Sign up or use a separate Development OWNER account for the unrelated tenant. Use its normal owner/organization provisioning path and verify it cannot open or mutate the first Cafe.
4. Use a fresh anonymous browser context with no Clerk session for customer journeys. Do not reuse the owner's cookies or session.
5. After evidence capture, revoke unused invitations, remove test teammates, and unpublish the disposable Cafe. Delete synthetic records only through existing application UI where safe; otherwise leave the Cafe isolated and unpublished for owner cleanup. Never delete rows directly in SQL.

## Browser verification results (completed in Development via App Testing)

Genuine application screenshots were captured via App Testing at 1280×900 (desktop) and 390×844 (mobile) with zero authentication bypasses and zero live paid AI provider calls. All five required roles, all six Cafe utilities, both approved games, the mocked Menu Import review workflow, all four targeted UX corrections, and Owner UI cleanup were verified end-to-end.

### Shared authentication fixes (carry forward to 6E regression audit)
- **Post-sign-in 403 infinite loop:** App Testing caught `/post-sign-in` firing `/api/v1/auth/me` 134 times on HTTP 403 (`INVITATION_REQUIRED`). Fixed in `artifacts/reviewmystore/src/auth/AuthenticatedApp.tsx` (single `useGetCurrentUser` observer + explicit **Invitation required** screen and **Sign out** button). Verified in unit tests (7/7), typecheck, and live browser (1 request, clean sign-out to `/sign-in`).
- **Cafe invitation sign-up token loss:** App Testing caught `SignUpPage` reading `cafe_invite` only from `window.location.search`, causing Clerk's `/sign-up/verify-email-address` step to drop the token and redirect new Cafe teammates to `/sign-in` mid-signup. Fixed in `artifacts/reviewmystore/src/auth/team-invitation-token.ts` and `AuthenticatedApp.tsx` by persisting `cafe_invite` in `sessionStorage` and redirecting back to `/cafe-team/join/:token` after sign-up. Verified live with `hello@5-star.ai` account creation and acceptance.

### Targeted UX corrections verified (unit tests + live browser)
- **Disabled utilities (404) vs. temporary errors (5xx):** Updated `CafeEngagementPages.tsx`, `CafeSurpriseMe.tsx`, and `CafeMenu.tsx` so intentional HTTP 404 disabled utilities display an unavailable message and **Back to Cafe** link (no retry), while genuine 5xx/network errors preserve `"This guest feature could not be loaded."` and **Try again**. Verified live on `/offers` (404 vs. 503).
- **Exhausted AI review allowance (429):** Updated `CafeReviewsPage` to display the server's allowance-exhausted message on HTTP 429 (`AI_QUOTA_EXHAUSTED` / `REGENERATION_LIMIT_REACHED` / `GENERATION_LIMIT_REACHED`) while keeping **Write your own review on Google** enabled and immediately accessible. Verified live with mocked 429 response.
- **Wi-Fi copy confirmation:** Updated `CafeWifiPage` to show a visible **Copied** button state, status line, and **Wi-Fi password copied** toast strictly after `navigator.clipboard.writeText` resolves, and manual-copy fallback with no Copied state on clipboard failure. Verified live for both paths.
- **Immediate Owner Wi-Fi saved-password indicator:** Updated `CafeEngagementManager.tsx` to update `hasSavedPassword` immediately from the save response without requiring a page reload. Verified live on `6D Synthetic Brew House` (Open network + Clear password -> `"No saved password is currently set."` without reload).

### Role walkthroughs and guest checks (PASS)
- **Owner (`bubunayak007@gmail.com`, desktop 1280×900 & mobile 390×844):** Created synthetic business `6D Synthetic Brew House` (`ChIJsynthetic6dBrewHouse001`, `[MOCKED Google Places lookup]`) and Cafe `233ddf39-89d1-4c1c-84d9-2da58f2fcac4` (`/cafe/6d-synthetic-brew-house`). Published menu revision 2, added `Unpublished Draft Tart` (₹299) without republishing, and verified published-menu protection. Enabled all six utilities and Guest Analytics, published the Cafe, and reconciled live Analytics counts against known synthetic interactions (Cafe opens = 3, Feature opens = 10: Menu 3 / Surprise Me 1 / Wi-Fi 1 / Games 1 / Google Reviews 3 / Offers 1, Review drafts = 0 confirming zero live AI calls, Google review clicks = 2).
- **Assigned MANAGE teammate (`odichatai@gmail.com`, desktop 1280×900 & mobile 390×844):** Accepted invitation via **Sign in to accept**; verified editing/saving Cafe settings (`Changes saved`), verified Team invite form absent (`Cafe manager access` notice shown), verified `/businesses` redirected to `/cafe-restaurant`, and verified zero mobile overflow. Completed `[MOCKED AI Menu Import]` browser walkthrough confirming source verification (`Edit and check source`), blocking price warning (`Check price & confirm`), and draft-only protection (`Import into draft menu` disabled while unconfirmed; zero live AI calls).
- **Assigned VIEW teammate (`hello@5-star.ai`, desktop 1280×900 & mobile 390×844):** Created account and accepted invitation; verified read-only workspace/menu/analytics (`VIEW ONLY` badges, disabled inputs, no Save/Publish/Unpublish buttons, no Team invite form, `/businesses` redirected to `/cafe-restaurant`, clean sign-out).
- **Unrelated-tenant Owner (`listindia92@gmail.com`, desktop 1280×900):** Verified empty `/businesses` and `/cafe-restaurant`, verified direct navigation to `/cafe-restaurant/233ddf39-89d1-4c1c-84d9-2da58f2fcac4` showed `"This Cafe workspace could not be opened"` with zero data exposure, and verified credentialed API probes (`/profiles/:id`, `/menu`, `/team`) returned HTTP `404 NOT_FOUND` JSON.
- **Anonymous guest (no Clerk session, desktop 1280×900 & mobile 390×844):** Verified all six utilities, published-menu protection, `[MOCKED AI Surprise Me]` 200 spread + 503 error recovery, `[MOCKED AI Review Draft]` across all 5 ratings (1–5) + custom note across all 5 ratings + clipboard failure fallback + 429 allowance-exhausted message + direct Google URL (`ChIJsynthetic6dBrewHouse001`, stubbed, never submitted), and full completion + reset of both Tic-tac-toe (`X wins` -> Reset) and 4×4 Memory Match (`All pairs found` -> Reset). Zero live AI calls.
- **Post-walkthrough UI cleanup (PASS):** Signed back in as Primary Owner, removed both `odichatai@gmail.com` and `hello@5-star.ai` (`0 / 5 seats`, `"Just you for now"`), unpublished `6D Synthetic Brew House` back to `DRAFT`, and signed out cleanly.

### Non-blocking observations — closed in 6D closure pass
- **VIEW teammate mobile horizontal overflow (375px & 390px) — FIXED:** Updated `CafeRestaurant.tsx` (`CafeOnlyLayout` horizontal overflow clipping + `min-w-0` / `grid-cols-1` / `flex-wrap` on VIEW cards), `CafeEngagementManager.tsx` (`flex-wrap` on the offer header row so `Offer N · drag to reorder` and move controls wrap cleanly at 375px/390px), and `CafeAnalyticsDashboard.tsx` (`min-w-0 grid-cols-1`). Desktop layout (`>= lg`) preserved unchanged.
- **Unresolved blocking price warnings in Menu Import — VERIFIED at both UI and server levels:**
  - Server: `reviewService.ts` rejects confirming any item with blocking warnings (`PRICE_REVIEW_REQUIRED`, etc.) with HTTP `422 ITEM_BLOCKED` and skips them in bulk confirm; `importService.ts` (`buildImportPlan` + `commitImport`) blocks actual import with HTTP `422 IMPORT_BLOCKED` whenever blocking or unconfirmed items remain.
  - UI: `ImportStep.tsx` keeps **Import into draft menu** disabled whenever `!preview || !preview.canImport`. Added a concise inline warning in `ReviewStep.tsx` when flagged dishes remain (`Flagged dishes cannot be imported until their price or review warning is fixed or excluded.`) while preserving all safeguards and existing wizard tests.
- **Initial 200 HTML SPA fallback during unrelated-tenant API probe — INVESTIGATED & CONFIRMED SAFE:** Verified from `artifacts/api-server/src/app.ts` and `artifacts/reviewmystore/vite.config.ts` that Express handles only `/api/*` and never serves SPA HTML, while Vite serves `index.html` (`200 text/html`, zero private data) only for non-`/api` paths. Direct unauthenticated `curl -i` probes against `/api/v1/cafe-restaurant/profiles/233ddf39-89d1-4c1c-84d9-2da58f2fcac4`, `.../menu`, and `.../team` returned HTTP `401 application/json` (`x-clerk-auth-status: signed-out`), and authenticated unrelated-tenant browser probes returned HTTP `404 application/json` (`NOT_FOUND`). No routing changes required.
- **Cafe invitation token (`cafe_invite`) cleanup — VERIFIED & HARDENED:** Cleared `cafe_invite` from `sessionStorage` on acceptance (`CafeTeamJoin.tsx`), on expired/invalid invite error (`CafeTeamJoin.tsx` and `AuthenticatedApp.tsx`), on unrelated `/sign-in` (`SignInPage`), and on unrelated `/sign-up` (`?invite=` / `?teamInvite=`). Covered by unit test in `AuthenticatedApp.test.tsx`.
- **Browser evidence archive:** Packaged all 123 Marathon 6D browser screenshots from 2026-12-16 into `generated-artifacts/marathon-6d-browser-evidence.zip` (excluded from Git via `.gitignore` and `.replitignore`).

### Remaining OPEN Marathon 6D gates
- **Independent held-out menu benchmark & exact-price / variant-mapping accuracy** — **OPEN** (awaiting owner-supplied source menus).
- **Live paid AI verification** — **OPEN** (zero paid AI calls made or authorized).
- **Production, Publish, deployment, Marathon 6E** — **NOT STARTED**.

## Current release gates

- 6C checkpoint lineage, clean worktree, Development database identity: **PASS**.
- Test-only Surprise Me key isolation and paid-provider preload: **PASS**; setter is now blocked outside `NODE_ENV=test`.
- Non-paid regression verification: **PASS** (API 407/407; workspace typecheck; API build; API health check 200).
- Independent held-out dataset with frozen, independently verified truth: **OPEN** (no new source menus).
- Live AI provider calls and spend: **OPEN / NOT AUTHORIZED**.
- Authenticated desktop/mobile browser walkthroughs and real screenshots: **OPEN** (session, fixtures, and team roles unavailable).
- Menu exact-price, variant-mapping, and independent held-out accuracy requirements: **OPEN**.
- Production access/migrations, Publish/deploy, and Marathon 6E: **NOT STARTED**.
