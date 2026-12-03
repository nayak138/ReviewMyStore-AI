---
name: Razorpay extra account offers on orders
description: Razorpay may attach dashboard-enabled offers to orders beyond the ones we request.
---
Razorpay can attach account-level offers (enabled in its dashboard) to an order in addition to the offer IDs we send. Payment validation must require only that our configured offers are present (subset), while keeping the net payment amount and applied payment offers strict.

**Why:** on 2026-12-03 an exact-set offer check rejected a correctly captured ₹799 payment because four extra offers appeared on the order, leaving the order stuck as PENDING.

**How to apply:** never reintroduce exact equality on provider-order offer lists; diagnose stuck captured orders by fetching the Razorpay order's offers first.
