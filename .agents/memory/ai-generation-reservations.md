---
name: AI generation reservation accounting
description: Durable concurrency rule for public AI generation quota and session caps.
---

Public AI generation must reserve quota and session capacity with a unique durable request record before calling the provider. On success, save the review, mark the attempt successful, and settle business usage in one database transaction; on failure, roll back those writes and compensate only that request's pending reservations with guarded SQL arithmetic.

**Why:** Provider calls happen outside the database transaction, while review state and two separate usage ledgers must still commit as one durable outcome. A separate business-usage settlement could fail after the review/session attempt was already committed.

**How to apply:** Preserve the campaign binding and atomic `< max`/`> 0` guards, settle all success ledgers using the caller's transaction, use request-specific state for compensation, and keep counter updates relative (`+ 1`, `- 1`, `GREATEST`) rather than writing stale read values.

Lock the shared review period before organization quota and session counters in reservation, settlement and recovery. **Why:** reversing that order during finalization deadlocked simultaneous drafts and could prevent compensation. **How to apply:** contention tests should race both generation and settlement, not just simultaneous inserts.

Legacy public review requests and their Business usage holds have independently generated IDs. **Why:** there is no reliable one-to-one key for open holds in those historical rows. **How to apply:** stop old writers and drain or reconcile both ledgers before switching to the shared account model. Never guess pairings by timestamp.