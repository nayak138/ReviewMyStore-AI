---
name: Razorpay eligible versus applied offers
description: Live response semantics for multiple Already Discounted offers and payment settlement.
---

Do not equate the complete configured offer set on a Razorpay order with the expanded applied-offer list on its payment.

**Why:** A genuine captured Live payment had all three configured offers on its paid order but only one in the payment's expanded offers collection. Requiring equality between those sets blocked confirmation, provisioning, and email despite the exact expected net amount having been captured.

**How to apply:** For Already Discounted orders, require the complete approved offer set on the server-fetched order (or complete payment evidence when order metadata is absent). Only tolerate external payment IDs for offers when the fetched order itself proves every configured offer, and the exact net, shipping, currency, identity and financial checks pass. Reject malformed or duplicate offers. Keep legacy Instant offers strict. Never subtract the configured discount from the net total again or fulfill without verified capture.

**Why:** Razorpay also returned an unrelated applied offer on a failed attempt at the exact net amount. Treating that ID as a change in price prevented the failure from being recorded.

Catalog-price changes must use a new order-terms version while retaining the previous terms' original-price interpretation.

**Why:** Pending Already Discounted orders can be paid after a new price is introduced. Reconstructing their original price from the current catalog would reject their legitimate stored net amount.

**How to apply:** Preserve old offer mappings and original totals, test old pending orders alongside new prices, and render confirmations from the saved order amount rather than hard-coded current prices.
