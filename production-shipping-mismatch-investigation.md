# Production SHIPPING_TOTAL_MISMATCH investigation

The read-only investigation found 8 webhook mismatch responses, 3 guest reconciliation failures, and 1 background reconciliation failure. All 12 validation failures involved one internal order and one Razorpay payment. The order remains **PENDING**.

The attempted payment was **₹1,299**, but it failed with insufficient funds, was not captured, and collected **₹0**. No customer was found to have paid while the internal order remained unpaid, and no captured-payment alert was created for these events. A separate paid order from the same day was ready, and its confirmation email was sent.

The expected total was correct: **₹1,499** list price minus a **₹200** configured discount, with **₹0** shipping. Amount, currency, identity, and shipping checks passed. Validation failed because the payment reported an offer ID outside the configured set. That offer check also prevented the failed payment from being recorded as **FAILED**.

Task #407 did not edit this payment-validation code. No mismatches were logged from December 4 through the pre-Task #407 Publish window. The index counts matched between Development and Production: **91 total** entries, comprising 61 explicit indexes, 1 unique-constraint index, and 29 primary-key indexes. PID 17162 owns port 8080; it was left running.

Task #413 was reported merged at commit `fef5cafcf276542ecbc168eda7de009fefc691a`. Production’s deployment status was not rechecked after that merge; the last recorded successful build predates it.

**No code, database, production-record, deployment, or process changes were made.** The proposed correction is to allow extra payment-level offer IDs for Already-Discounted orders only when the exact server-stored net amount and all other checks match, while recording confirmed failed payments as **FAILED** without weakening captured-payment validation. Implementation and testing still require your explicit approval.
