---
name: Nullable dates with Orval coercion
description: Prevent cleared date settings from becoming the Unix epoch in generated Zod contracts.
---

When using the workspace's date-coercing Orval Zod generator, put the `null` branch before the date-time branch in nullable `anyOf` schemas.

**Why:** `z.coerce.date()` accepts `null` as the Unix epoch. A date-first union therefore converted a cleared deadline into a real 1970 timestamp, both when accepting the request and serializing the response.

**How to apply:** Regenerate contracts from OpenAPI rather than editing generated files. Cover the full API round trip for clearing a nullable date, not just a status-200 assertion or a direct database-service test.
