# Production SHIPPING_TOTAL_MISMATCH investigation

1. **Affected events:** The review found 8 webhook HTTP 400 mismatch responses, 3 guest reconciliation HTTP 400 failures, and 1 background reconciliation failure. All 12 validation failures involved one internal order and one Razorpay payment. The order remains **PENDING**.

2. **Payment outcome:** The order was attempted for **₹1,299** through UPI. The payment failed with insufficient funds, was not captured, and collected **₹0**. Another December 17 pending order had no payment attempts.

3. **Financial impact:** No customer was found to have paid while the internal order remained unpaid. No captured-payment alert was created for these events.

4. **Amount checks:** The expected total was correct: **₹1,499** list price minus a **₹200** configured discount, with **₹0** shipping. Amount, currency, identity, and shipping checks passed.

5. **Root cause:** The payment reported an unexpected applied offer ID, so `appliedOfferIdsValid` alone failed. The payment-level offer check rejects IDs outside the configured set, including on Already-Discounted orders where the exact net amount is already verified. That validation failure also prevented the failed payment from being settled as **FAILED**.

6. **Related activity:** Task #407 did not edit this payment code. No mismatches were logged from December 4 through the pre-Task #407 Publish window. A similar but distinct incident involving extra eligible offers occurred December 3. These events triggered no email, fulfillment, or Purchase conversion. A separate same-day paid order was **READY**, and its confirmation email was sent.

7. **Index reconciliation:** Development and Production matched at **91** total `pg_index` entries: 61 explicit indexes, 1 unique-constraint backing index, and 29 primary-key indexes. The unique constraint is `cafe_restaurant_invitations.token_hash`.

8. **Runtime, release, and proposed correction:** PID 17162 (`node --enable-source-maps ./dist/index.mjs`) owns port 8080 and was left running. Task #413 was reported merged at commit `fef5cafcf276542ecbc168eda7de009fefc691a`, but Production’s deployment status was not rechecked afterward; the last recorded successful build predates that merge. The proposed correction is to permit extra payment-level offer IDs for Already-Discounted orders only when the exact server-stored net amount and all other checks match, and to settle confirmed failed payments as **FAILED** without weakening captured-payment validation. No code, database, production-record, deployment, or process changes were made; implementation remains subject to explicit approval.
