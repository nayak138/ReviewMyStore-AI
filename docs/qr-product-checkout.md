# QR product checkout operations

## Routes and commercial terms

- Public offer and same-tab guest confirmation: `/product-offer`.
- Platform team: `/admin/product-orders` and `/admin/businesses`.
- PDF: ₹999. Standee: ₹1,799 + ₹80 India-only shipping = ₹1,879, including PDF.
- Delivery estimate: 7–10 days. No added tax; no tax-exemption claim.
- No refund once confirmed, subject to applicable legal rights.
- Team configures/designs QR and fulfils orders manually. After payment is
  verified and the campaign is ready, Resend emails the buyer the campaign link.
  This is a separate message from Razorpay's receipt; it does not attach or alter
  Razorpay's confirmation email. No finished QR PDF is sent automatically.
- The product form collects business details only. Razorpay collects the buyer's
  checkout email and standee address; configure Razorpay to require the buyer
  email so Resend can deliver the campaign link. The server uses the email from
  Razorpay's verified payment record, not a browser-supplied address.
- New order emails are idempotent and visible in `/admin/product-orders`.
  Failed sends can be retried there. Earlier orders stay marked as deferred and
  are not automatically emailed retroactively.
- The Resend integration is used for application email. The default sender is
  `hello@5-star.ai`; verify that sender domain in Resend or set
  `RESEND_FROM_EMAIL` to another verified sender before relying on delivery.

## Published checkout funnel analytics

The product-offer page uses the existing Replit-injected Umami tracker. Events
are best-effort and are emitted only when the server catalog or order response
is in `LIVE` mode; `TEST` and unavailable modes are excluded.

| Event | When it fires | Properties |
| --- | --- | --- |
| `qr_product_selected` | A buyer changes the selected format | `product_id` |
| `qr_checkout_opened` | A buyer opens the checkout form | `product_id` |
| `qr_payment_window_cancelled` | A LIVE Razorpay window is dismissed without a payment result callback | `product_id` |
| `qr_order_ready` | The server confirms a LIVE order is `PAID` and provisioning is `READY` | `product_id` |

Analytics contains only the fixed product ID. It never includes guest access
tokens, order or payment IDs, email addresses, phone numbers, Places IDs,
shipping data, or business details. A boolean in the existing same-tab
`sessionStorage` attempt prevents the ready event from being repeated after a
reload. Tracker errors are swallowed and do not interrupt checkout.

## Secure configuration and launch boundary

Production reads `RAZORPAY_KEY_ID`, `RAZORPAY_KEY_SECRET` and
`RAZORPAY_WEBHOOK_SECRET`. Development reads the isolated
`RAZORPAY_TEST_KEY_ID`, `RAZORPAY_TEST_KEY_SECRET` and
`RAZORPAY_TEST_WEBHOOK_SECRET`, or legacy canonical variables only when their
key ID is a Razorpay test key. Development ignores shared live credentials.
Never put credentials into source, screenshots or logs.
Test keys enable checkout only outside production. Live keys alone do not open
checkout: `RAZORPAY_CHECKOUT_ENABLED=true` is a separate production launch action
requiring approval. Keep it unset until the remaining launch checks are done.

Before enabling live purchases:

1. Confirm the final offer terms and fulfilment capacity.
2. Configure Razorpay **automatic payment capture** in the correct mode.
   Merely authorized payments do not create businesses. Uncaptured payments can
   be automatically refunded by Razorpay.
3. Publish the application and additive database changes through the normal
   publishing flow. No startup or production schema scripts are provided.
4. Obtain the verified public deployment origin. Configure Razorpay's webhook at
   `{public-origin}/api/v1/product-orders/razorpay/webhook`, using the corresponding
   mode's webhook signing secret. Do not assume the workspace URL is publicly
   reachable. Subscribe to `payment.captured`, `payment.authorized`,
   `payment.failed`, `order.paid`, `refund.processed` and the payment dispute events.
5. Prove authenticated webhook delivery, duplicate replay and delayed payment
   reconciliation on the deployed endpoint. Development tests use raw-byte HMAC
   validation and provider test-mode APIs; they do not prove live webhook setup.
6. Switch to live credentials securely, enable purchases only with explicit
   approval, and perform a live smoke payment only if separately authorized.

Razorpay's API references:
- https://razorpay.com/docs/payments/payment-gateway/web-integration/standard/integration-steps/
- https://razorpay.com/docs/webhooks/validate-test/
- https://razorpay.com/docs/api/orders/create/
- https://razorpay.com/docs/api/orders/fetch-all/
- https://razorpay.com/docs/api/payments/fetch-with-id/

## Recovery and privacy

- The browser stores a 256-bit confirmation credential in sessionStorage before
  submitting. The server stores only its SHA-256 hash. Neither URLs nor request
  logs contain it. Guest status access expires 30 days after order creation.
  Buyers should save their order reference and ready review link; clearing the
  tab/browser session removes private order access. Staff can recover the order.
- Local order creation uses a stable request ID, a server-owned receipt, immutable
  server-priced snapshots and an expiring provider-setup lease. Repeating an
  ambiguous request reuses the same receipt/order, not a new payment.
- Verification checks HMAC, exact order ID, amount and INR currency against the
  current provider payment, and requires captured status. A webhook's JSON
  snapshot alone never authorizes fulfilment.
- Captured payment is committed before provisioning. A provisioning failure stays
  paid and visible for team retry. Business, campaign and lifetime entitlement
  creation then commit together. Conflicting Places listings never transfer
  ownership or expose an agency's business.
- Super Admin may explicitly approve a separate business after reviewing a
  conflict. Scoped platform staff can retry ordinary setup and manage fulfilment,
  but cannot approve this override or grant permissions.
- Reconciliation recovers missed browser callbacks. Admin retry also rechecks
  current provider state. Signed refund/dispute events flag the payment for
  review; they do not issue refunds or silently delete/revoke a business.
- No card, bank-account, raw webhook or full payment-provider payload is stored.
- The buyer, business-contact, guest-access and standee-shipping snapshot is
  removed from unpaid attempts after 30 days. A daily job examines at most 20
  attempts per run and checks the current Razorpay order and payment state first.
  Active authorizations and unclear provider states retain the snapshot. An
  authorization is eligible only after Razorpay reports it fully refunded with
  `captured: false`; the cleanup records that confirmation, rechecks current
  payment state, and then removes only the personal checkout snapshot. A capture
  that wins the race is applied before the final cleanup check and prevents
  scrubbing. Provider errors and inconsistent records fail closed.
- Payment references, amounts, payment-event and audit history, businesses and
  entitlements are retained. Reconciliation may update the local payment status
  to match Razorpay; cleanup does not remove or scrub financial or business
  records. A refund of a captured payment is not authorization expiry.
- If a payment is captured after an abandoned attempt's details were removed,
  the payment remains recorded as paid, the order is flagged `ORDER_DETAILS_EXPIRED`
  for team review, and no business is created without verified checkout details.
  Replays of the original request cannot restore guest access or recreate a
  second checkout.
- Operator preview (read-only; provider state is still checked):
  `pnpm --filter @workspace/api-server run cleanup:abandoned-product-orders`
  Apply one bounded batch only after reviewing the preview:
  `pnpm --filter @workspace/api-server run cleanup:abandoned-product-orders -- --apply --confirm-abandoned-order-retention`
  Optional `--batch-size N` is capped at 20. The daily job uses the same limits
  and reconciliation checks.

## Lifetime service

Paid entitlements have no renewal date or monthly commercial AI ceiling.
They do not grant agency subscription features. Test entitlements are not honored
by a production server. Existing request/session limits, a shared aggregate safety
budget and bounded AI output remain in force (see `rate-limiting.md`).

## Development checks

Development additive setup:
`pnpm --filter @workspace/scripts run ensure-platform-business-schema`

Focused backend tests:
`pnpm --filter @workspace/api-server exec tsx --test src/services/productOrderService.test.ts src/services/publicReviewSecurity.test.ts src/routes/platformBusinesses.test.ts`

The payment service tests use synthetic credentials and mocked provider responses;
they must never perform real charges. Browser tests must confirm `mode=TEST`
before opening any payment flow.
