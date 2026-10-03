---
name: Clerk component appearance overrides
description: Component-level Clerk appearance props can replace the provider's shared styling.
---

Treat a component-level Clerk `appearance` prop as the full appearance for that component: spread the shared provider appearance, then merge its `elements` before adding component-specific overrides. Avoid blanket non-submit-button rules inside Clerk; recovery screens can use non-submit buttons for both primary actions and secondary methods.

**Why:** A sign-in page passed only a footer override, and the recovery flow lost shared high-contrast styles. A blanket non-submit-button rule also flattened recovery actions into the same secondary style.

**How to apply:** Build component overrides from the shared theme object. Prefer supported appearance elements and semantic selectors over generic button selectors or undocumented internal Clerk classes.

On Clerk's password-recovery screen, keep “Reset your Password” blue with white text; keep the email-code alternative outlined and dark-text, without changing their order or arrow hover animation.

**Why:** The user chose the blue-filled reset action with a white label, while retaining the outlined alternative shown in the reference.

**How to apply:** Do not infer the visible label color from the button background or from a different auth step. Inspect the text-bearing element in the exact recovery-choice state and apply white to that element; scope dark text only to the email-code option. If Clerk's stable classes cannot distinguish the actions, use app-owned choice markup rather than guessing at internal classes. Verify the exact state's rendered/computed text color before claiming completion.

**Why:** The reset label stayed dark through repeated attempts because the preview showed another auth step and the overrides targeted the button/container rather than proving the effective label style.

The Clerk UI bundle is not a low-cost prerequisite for this scoped style change.

**Why:** Pinning `@clerk/ui` required additional SDK and Web3 dependencies, adding an unused wallet chunk to the production output.

**How to apply:** Prefer the narrow recovery-only selector over adding the full UI bundle solely to suppress Clerk's structural CSS warning.