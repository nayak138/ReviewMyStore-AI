---
name: Clerk component appearance overrides
description: Component-level Clerk appearance props can replace the provider's shared styling.
---

Treat a component-level Clerk `appearance` prop as the full appearance for that component: spread the shared provider appearance, then merge its `elements` before adding component-specific overrides. Avoid blanket non-submit-button rules inside Clerk; recovery screens can use non-submit buttons for both primary actions and secondary methods.

**Why:** A sign-in page passed only a footer override, and the recovery flow lost shared high-contrast styles. A blanket non-submit-button rule also flattened recovery actions into the same secondary style.

**How to apply:** Build component overrides from the shared theme object. Prefer supported appearance elements and semantic selectors over generic button selectors or undocumented internal Clerk classes.

On Clerk's password-recovery screen, keep the reset and email-code actions visually matched; the reset action should use the same outlined treatment as the email-code alternative.

**Why:** The recovery screen presents both actions as peer choices, so leaving the reset action in the app's normal filled-primary style makes the pair inconsistent.

**How to apply:** Scope recovery-only styling and ordering to the form containing `.cl-alternativeMethodsBlockButton`; do not change primary buttons on other auth screens. Keep the email-code divider with its action group.

When Clerk appearance CSS must depend on DOM relationships, pin the matching `@clerk/react` and `@clerk/ui` versions and pass Clerk's exported `ui` object to the provider.

**Why:** Clerk components otherwise update independently from the React SDK, and the structural-CSS detector warns that unpinned DOM relationships can break when the hosted UI changes.

**How to apply:** Keep the package versions exact and aligned to the same `@clerk/shared` generation; verify the provider's `ui` prop type before changing either package.