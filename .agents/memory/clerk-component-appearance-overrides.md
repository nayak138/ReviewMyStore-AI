---
name: Clerk component appearance overrides
description: Component-level Clerk appearance props can replace the provider's shared styling.
---

Treat a component-level Clerk `appearance` prop as the full appearance for that component: spread the shared provider appearance, then merge its `elements` before adding component-specific overrides. Avoid blanket non-submit-button rules inside Clerk; recovery screens can use non-submit buttons for both primary actions and secondary methods.

**Why:** A sign-in page passed only a footer override, and the recovery flow lost shared high-contrast styles. A blanket non-submit-button rule also flattened recovery actions into the same secondary style.

**How to apply:** Build component overrides from the shared theme object. Prefer supported appearance elements and semantic selectors over generic button selectors or undocumented internal Clerk classes.

On Clerk's forgot-password alternative-method screen, the blue reset action can contain a label using `cl-alternativeMethodsBlockButtonText`. A global black text override then wins over the button's inherited white color.

**Why:** A primary button's own white color does not override a nested label with its own explicit text color.

**How to apply:** When the reset label must be white but the email-code alternative black, scope the override to `.cl-formButtonPrimary .cl-alternativeMethodsBlockButtonText` rather than changing all alternative-method labels.