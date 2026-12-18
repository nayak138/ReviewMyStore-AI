---
name: Menu import test and worker isolation
description: How menu import tests avoid real AI, storage, Redis, and a racing dev-server worker.
---

Tests inject a fake AI client, in-memory storage, and a model config, and drive the worker by calling the claim/run functions directly. They refuse to run unless the database is Development (name heliumdb, OID 16384).

**Why:** The dev API server runs its own import worker against the same database once a default model exists, so a test job can be claimed by it. Tests start jobs and claim immediately; do not rely on the server being stopped.

**How to apply:** Keep new import tests on the injected seams, never real providers. If a test sees an unexpected claimant, check the running API workflow before changing code. Several `publicReview` rate-limit tests are timing-sensitive and fail intermittently on different cases between runs; they are unrelated to menu import.

For invited synthetic Development owners use the testing browser's official Clerk login for the exact invited address and let the app assign the role. Do not seed accounts. Use the public Development origin for event checks.

**Why:** the app consumes valid pending invitations on authenticated access; the local screenshot origin can show a 403 even when guest reads work. A small document finishes in one batch, so mid-progress counters only show on a document of about ten pages.
