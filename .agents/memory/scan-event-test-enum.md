---
name: Test database event enum alignment
description: Diagnose development API tests that reject a valid scan event enum.
---

The development API test database can lag the declared scan-event enum. Keep its setup aligned with newly added event types.

**Why:** A test failed on `CALL_CLICK` even though the application schema supports it; the local development database had an older enum.

**How to apply:** When a test database rejects a valid event type, run the development-only schema setup and compare its enum values with the application schema. Do not change production data or weaken analytics to fit a stale test database.
