---
name: Razorpay eligible versus applied offers
description: Live response semantics for multiple Already Discounted offers and payment settlement.
---

Do not equate the complete configured offer set on a Razorpay order with the expanded applied-offer list on its payment.

**Why:** A genuine captured Live payment had all three configured offers on its paid order but only one in the payment's expanded offers collection. Requiring equality between those sets blocked confirmation, provisioning, and email despite the exact expected net amount having been captured.

**How to apply:** For Already Discounted orders, require the complete approved offer set on the server-fetched order (or complete payment evidence when order metadata is absent), reject unknown or duplicate applied offers, and enforce the exact server-stored net total, currency, identity, and captured status. Never subtract the configured discount from the net total again. Read-only checks of real provider responses complement mocked tests; neither justifies claiming end-to-end recovery until production records confirm it.

Catalog-price changes must use a new order-terms version while retaining the previous terms' original-price interpretation.

**Why:** Pending Already Discounted orders can be paid after a new price is introduced. Reconstructing their original price from the current catalog would reject their legitimate stored net amount.

**How to apply:** Preserve old offer mappings and original totals, test old pending orders alongside new prices, and render confirmations from the saved order amount rather than hard-coded current prices.
