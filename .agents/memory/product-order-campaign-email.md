---
name: Product-order campaign email
description: Provider and delivery timing for campaign links purchased through the product offer.
---

Use Resend for the app-generated email that gives a buyer their campaign link after payment and campaign setup are verified. This is separate from Razorpay's payment receipt; do not route it through Clerk or automatically send it for historical orders.

**Why:** The user chose Resend after confirming Razorpay's receipt cannot include the app-created campaign link.

**How to apply:** Keep product-offer campaign-link email changes on Resend and send only after the paid order is ready; preserve older deferred orders unless the user requests a backfill.
