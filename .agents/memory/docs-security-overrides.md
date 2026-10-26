---
name: Docs security overrides
description: Why the stable docs framework uses a parent-scoped Vite major override
---

Keep the docs framework on its stable release rather than adopting an alpha
solely to remediate its Vite dependency. Use a parent-scoped patched Vite 6
override and verify the docs production build.

**Why:** The latest stable VitePress still depended on unpatched Vite 5 when
security remediation was needed. A patched Vite 6 build was compatible; moving
the whole docs framework to a prerelease would introduce unrelated risk.

**How to apply:** Revisit the override when stable VitePress adopts patched Vite
natively. Do not assume an override is compatible without building the docs.
