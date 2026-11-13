---
name: Vite lazy-route dependency optimization
description: Avoid stale optimized chunks when previewing important lazy-loaded marketing routes.
---

When a critical Vite route is loaded lazily and preview requests repeatedly return 504s while the server keeps logging newly optimized dependencies and missing old `node_modules/.vite/deps/chunk-*.js` files, seed that route in `optimizeDeps.entries` alongside `index.html`. This lets Vite discover the route's dependencies before the browser starts requesting its chunks.

**Why:** The product-offer page and its checkout island are nested lazy routes; dynamic discovery repeatedly invalidated optimized chunks during preview loads.

**How to apply:** For similar Replit Vite apps, inspect optimizer logs before blaming application code. Add only the critical lazy entry points, restart once, and verify that the dependencies settle before taking another screenshot.
