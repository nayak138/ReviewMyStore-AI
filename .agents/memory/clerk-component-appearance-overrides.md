---
name: Clerk component appearance overrides
description: Component-level Clerk appearance props can replace the provider's shared styling.
---

Treat a component-level Clerk `appearance` prop as the full appearance for that component: spread the shared provider appearance, then merge its `elements` before adding component-specific overrides. Avoid blanket non-submit-button rules inside Clerk; recovery screens can use non-submit buttons for both primary actions and secondary methods.

**Why:** A sign-in page passed only a footer override, and the recovery flow lost shared high-contrast styles. A blanket non-submit-button rule also flattened recovery actions into the same secondary style.

**How to apply:** Build component overrides from the shared theme object. Prefer supported appearance elements and semantic selectors over generic button selectors or undocumented internal Clerk classes.

On Clerk's password-recovery screen, keep the existing action order and style “Reset your Password” to match “Email Code to,” including its border, text color, and arrow hover animation.

**Why:** The requested change is visual only; the actions should stay in Clerk's current order, and the normal sign-in primary action should remain filled blue.

**How to apply:** Scope styling to the form containing `.cl-alternativeMethodsBlockButton`. Do not add layout or ordering rules; avoid changing primary buttons on other auth screens.

The Clerk UI bundle is not a low-cost prerequisite for this scoped style change.

**Why:** Pinning `@clerk/ui` required additional SDK and Web3 dependencies, adding an unused wallet chunk to the production output.

**How to apply:** Prefer the narrow recovery-only selector over adding the full UI bundle solely to suppress Clerk's structural CSS warning.