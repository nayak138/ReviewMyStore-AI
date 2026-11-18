---
name: Marketing route code splitting
description: Keep the public app entry small without breaking marketing prerendered HTML.
---

**Rule:** build-time marketing prerendering must use the same app/router tree as browser hydration and wait for lazy routes with a streaming React renderer. Do not directly render a route component and then hydrate it through a different lazy/Suspense tree.

**Why:** direct component prerendering creates complete crawler-visible HTML, but the browser hydrates through lazy route boundaries; the tree mismatch triggers React hydration error #418. Streaming can wait for those boundaries while retaining route-level code splitting.

**How to apply:** when adding an indexable marketing route, add it to the app router and metadata map. Render the app tree for the route during build, then verify complete route content and browser hydration on a production build.
