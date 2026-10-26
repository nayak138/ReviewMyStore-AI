---
name: Unauthenticated AI cost boundaries
description: Security constraint for public AI generation endpoints that do not consume tenant quota.
---

Unauthenticated AI routes that bypass tenant quotas must enforce a shared global usage budget in addition to per-IP limits, and strictly cap prompt fields and generated tokens.

**Why:** Distributed requests can evade individual IP ceilings, while unbounded inputs and completions make each accepted call expensive.

**How to apply:** Use the shared fail-closed rate-limit store with an aggregate identity, a bounded request schema, and a route-specific output-token ceiling for every public provider call.
