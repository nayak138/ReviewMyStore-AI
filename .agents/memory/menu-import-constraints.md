---
name: AI menu import constraints
description: User-stated rules and the hosting constraint that shape the Cafe AI menu digitization importer.
---

User rules for the AI menu importer, stated 2026-12-14, in their words:

- "AI must extract only textual and factual information from uploaded physical or digital menus. Do not extract, crop, generate or associate dish photographs."
- "Reuse the existing Marathon 2 menu infrastructure, draft/published architecture, restaurant-specific permissions and management interface."
- "Submit the plan for approval before writing code." "Do not deploy to production or begin Marathon 4."

**Why:** the user asked.

**How to apply:** imported dishes never receive an image; a whole source page may be rendered privately for text reading or verification only. Publishing stays the separate existing menu action.

Hosting constraint: the published app is an autoscale deployment. Replit's documentation says autoscale gets processing power only while handling a request, and timers or background workers can stall or stop when the app is idle.

**Why:** an in-process import worker that looks fine in the always-running Development preview would silently stall in production once the manager closes the page.

**How to apply:** keep all import job state in the database (page status, attempts, expiring lease) so work can stop and resume at any point. Do not promise that an import continues after the page is closed in production until the user decides on hosting (Reserved VM or a scheduled trigger); changing the hosting type of a published app unpublishes it, so it is the user's decision.

Test isolation: the brief forbids production Redis or object storage in tests. The workspace Upstash variables point at shared live Redis and the project has a single storage bucket, so importer tests need the Upstash variables removed from the test process and a storage stand-in instead of the real bucket.
