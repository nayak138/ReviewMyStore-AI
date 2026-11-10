---
name: Payment key isolation
description: Keep development checkouts from using credentials that can charge real customers.
---

Development checkout must use isolated test credentials and ignore shared live credentials. Keep production credentials intact; never switch a shared live secret to test values just to exercise development checkout.

**Why:** The user requested test checkout while live credentials were active in development, so opening checkout without isolation could have caused real charges.

**How to apply:** Before enabling payment checkout outside production, confirm the app reports TEST mode from test credentials; leave production checkout disabled until the user explicitly authorizes live launch.
