---
name: Marketing route code splitting
description: Keep the public app entry small without breaking marketing prerendered HTML.
---

**Rule:** marketing pages can be lazy-loaded in the browser to keep unrelated page code out of public routes, but build-time marketing prerendering must render the route components directly. `renderToString` over the app router sees React.lazy as a Suspense fallback and cannot generate the required page body.

**Why:** the shared app router is optimized for client-side route loading, while crawlers require complete route markup in the production HTML.

**How to apply:** when adding a public marketing route, add its component to the browser route map and the build-time direct-render map; keep the prerender verifier passing for all indexed routes.
