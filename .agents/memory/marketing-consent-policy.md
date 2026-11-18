---
name: Marketing consent policy
description: User-approved boundary for marketing tracking and consent UI
---

Marketing tracking must remain opt-in and GTM must remain the sole Meta Pixel integration. The user approved adding a consent banner after confirming that no consent mechanism existed. Keep the banner on main marketing pages, not customer review or dashboard pages.

**Why:** the user explicitly prohibited bypassing consent or adding a second Pixel directly to React, and approved a visible consent banner as the necessary UI exception.

**How to apply:** coordinate application consent signals with GTM configuration. Never hardcode granted consent to make diagnostics pass, and never claim successful tracking without observing a real tracking request.
