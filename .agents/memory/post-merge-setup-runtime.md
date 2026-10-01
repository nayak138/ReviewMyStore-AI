---
name: Post-merge setup runtime
description: Timeout guidance for dependency synchronization and schema checks after task merges.
---

The post-merge pipeline runs dependency synchronization and several sequential development-schema checks before workflow reconciliation. A complete run took about 122 seconds on 2026-10-01. Keep the configured timeout at 300 seconds unless the pipeline is shortened and measured again.

**Why:** A 20-second limit and a 120-second limit both stopped the setup before its schema checks completed.

**How to apply:** When changing the post-merge commands or timeout, measure the full setup and retain enough buffer for dependency relinking and database checks.