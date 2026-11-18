---
name: Marketing consent policy
description: User-approved boundary for marketing tracking and consent UI
---

Marketing tracking must remain opt-in and GTM must remain the sole Meta Pixel integration. The user approved adding a consent banner after confirming that no consent mechanism existed. Keep the banner on main marketing pages, not customer review or dashboard pages.

**Why:** the user explicitly prohibited bypassing consent or adding a second Pixel directly to React, and approved a visible consent banner as the necessary UI exception.

**How to apply:** coordinate application consent signals with GTM configuration. Never hardcode granted consent to make diagnostics pass, and never claim successful tracking without observing a real tracking request.

For cookie inventories, separate app-created cookies and storage from hosting-layer cookies and from tags that merely exist in GTM. Replit's serving infrastructure sets the `GAESA` cookie for request routing; the app cannot read or change it. A configured GTM tag does not prove that it fired or set cookies.

**Why:** GTM configuration can change independently, and consent events do not prove a vendor request occurred.

**How to apply:** describe runtime observations as a dated snapshot, qualify untested payment or vendor flows, and verify requests before stating that a third party tracked a visitor.

On 2026-11-18, the published Meta template tag with `Consent Granted=false` still loaded `fbevents.js` before a visitor chose, while `fbq.getState().pixels` stayed empty and no `/tr` request occurred. A revoke setting is not a guarantee that the vendor script will not load.

**Why:** a fresh, no-choice browser session observed the script request despite denied consent.

**How to apply:** gate the Meta tag's firing trigger on explicit granted consent; check the script request and the Pixel event request separately.
