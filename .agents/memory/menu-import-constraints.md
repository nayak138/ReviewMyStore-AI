---
name: AI menu import constraints
description: User-stated rules and the hosting constraint that shape the Cafe AI menu digitization importer.
---

User rules for the AI menu importer, stated 2026-12-14, in their words:

- "AI must extract only textual and factual information from uploaded physical or digital menus. Do not extract, crop, generate or associate dish photographs."
- "Reuse the existing Marathon 2 menu infrastructure, draft/published architecture, restaurant-specific permissions and management interface."
- "Submit the plan for approval before writing code." "Do not deploy to production or begin Marathon 4."
- Preserve autoscale; accurately show waiting, paused and resumed work, and never promise background processing while the server is inactive.
- Keep retryable source pages for retries within seven days; delete temporary files on success, cancellation, terminal failure or expiry. Retries process failed pages only.
- Enforce Cafe-import-only limits: 50 pages / 50 MB per import; 3 jobs per restaurant per day; 1 active job per restaurant; 3 concurrent jobs platform-wide; 3 AI attempts per page including fallback; $1 per import, $3 daily per restaurant, $10 daily platform-wide, and $5 total live Development benchmark spend.
- Do not hardcode unverified AI model IDs; verify availability, price, vision and structured-output support through the existing integration. Do not change review AI settings or limits.
- Protect imports from concurrent manual edits and item insertions. If protection requires changing Marathon 2 services, explain and request approval first.
- Verify Development connection identity using multiple independent identifiers before writes; baseline and feature tests must use equivalent isolated conditions.

**Why:** the user asked.

**How to apply:** imported dishes never receive an image; a whole source page may be rendered privately for text reading or verification only. Publishing stays the separate existing menu action.

Hosting constraint: the published app is an autoscale deployment. Replit's documentation says autoscale gets processing power only while handling a request, and timers or background workers can stall or stop when the app is idle.

**Why:** an in-process import worker that looks fine in the always-running Development preview would silently stall in production once the manager closes the page.

**How to apply:** keep all import job state in the database (page status, attempts, expiring lease) so work can stop and resume at any point. Do not promise that an import continues after the page is closed in production until the user decides on hosting (Reserved VM or a scheduled trigger); changing the hosting type of a published app unpublishes it, so it is the user's decision.

**How to apply:** retain the existing autoscale configuration. Persist job/page state and accurately show Processing, Waiting, Paused and Resumed; do not claim an inactive server continues work. Keep retryable sources only within the 7-day window; remove temporary files on successful import, cancellation, terminal failure or expiry. Failed-page retries must not rerun successful pages.

Usage caps and model selection are importer-specific. Reserve maximum possible spend before concurrent requests, count all retries/fallbacks toward the three-attempt page limit, and retain ambiguous charges conservatively. Verify candidate model IDs, prices, vision support and structured outputs through the existing integration before configuring them. Do not alter review AI limits.

**Why:** hard caps and verification rules prevent concurrent jobs, retries, or outdated model assumptions from exceeding the user's approved spend.

**How to apply:** limits are 50 pages / 50 MB per job, 3 jobs per restaurant per day, 1 active job per restaurant, 3 platform-wide active jobs, 3 AI attempts per page, $1 per job, $3 daily per restaurant, $10 daily platform-wide and $5 total live Development benchmark expenditure.

Development writes require verification of the actual connected database using multiple independent identity fields, not just its name. Establish a pre-change Marathon 2 baseline and compare it with Marathon 3 using equivalent isolated test conditions. Protect concurrent manual item edits/inserts during import; if safe protection requires modifying Marathon 2 services, ask the user first.

Test isolation: the brief forbids production Redis or object storage in tests. The workspace Upstash variables point at shared live Redis and the project has a single storage bucket, so importer tests need the Upstash variables removed from the test process and a storage stand-in instead of the real bucket.

Human approval rule, stated by the user 2026-12-15: "flagged or unconfirmed dishes cannot be imported without required human approval. Enforce server-side across all import modes."

**Why:** the user asked; model prices on photos are not reliable enough to import unchecked.

**How to apply:** every staged dish needs an explicit confirm or exclude by a person, whether or not it carries a warning, and a dish with a blocking warning cannot be confirmed until it is fixed. Merge, selected-only and replace must all refuse on the server; a disabled button alone is not enforcement. Photographed pages show the quoted source line beside the page, not a box drawn on the image (the model returns no coordinates for images).
