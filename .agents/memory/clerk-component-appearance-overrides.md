---
name: Clerk component appearance overrides
description: Component-level Clerk appearance props can replace the provider's shared styling.
---

Treat a component-level Clerk `appearance` prop as the full appearance for that component: spread the shared provider appearance, then merge its `elements` before adding component-specific overrides. Partial appearance objects can cause forgot-password, verification, or other nested auth states to fall back to Clerk defaults.

**Why:** A sign-in page passed only a footer override, and the recovery flow lost the shared high-contrast button and field styles.

**How to apply:** Build component overrides from the shared theme object. Prefer supported appearance elements and semantic selectors over styling undocumented internal Clerk classes.