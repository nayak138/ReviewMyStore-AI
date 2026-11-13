---
name: Pricing rollout boundary
description: User-approved limit between public pricing content and billing implementation.
---

The general public pricing section and matching Terms copy do not authorize subscription creation, automated renewal or overage billing. The user separately requested a planned Razorpay purchase flow at /product-offer for two one-time QR products; this is a narrow exception, not permission to enable unrelated billing.

**Why:** The earlier pricing work was display-only. The later purchase request explicitly covers two products and requires planning before building, with Super Admin business creation first.

**How to apply:** Keep general marketing CTAs on “Request a Call.” Scope payment and entitlement changes to the agreed product-offer plan and do not begin implementation merely because the plan exists.

The requested products are a Google Reviews QR PDF soft copy (print yourself) and a Google Reviews QR Code NFC Standee, including a free QR PDF. The user revised the listed item prices to ₹999 and ₹1,999, with a customer-applied SAVE200 coupon for flat ₹200 off through 15 January 2027. The item prices after the coupon are ₹799 and ₹1,799. Shipping is ₹100 extra for the standee, as set in Magic Checkout, so its total after the coupon is ₹1,899. The user specified “No tax for now” and “No Refund once the Order is Confirmed.”

The user also created an additional flat ₹100 Razorpay Instant Offer for new purchases, chose the native Razorpay Offer Widget for trust, and explicitly confirmed that it should stack with SAVE200. With both applied, the PDF total is ₹699 and the standee item is ₹1,699 plus ₹100 shipping, ₹1,799 total. Show discount offers only in the widget, not financing promotions. Razorpay controls the Instant Offer's payment-method eligibility and validity; do not claim its account-level settings were verified just from receiving an offer ID.

**Why:** The user requested keeping both offers, answered “Yes, stack both discounts,” and supplied the new offer as an Instant offer.

**How to apply:** Keep SAVE200 customer-applied inside Razorpay Checkout. Advertise the additional native offer separately and distinguish combined totals from the SAVE200-only prices.

**Why:** These are the user's stated product definitions, one-time prices and confirmed commercial terms.

**How to apply:** Keep these offers separate from agency subscriptions. Show the shipping breakdown and refund terms before payment. Do not infer tax-exempt status from the instruction to add no tax, or treat a no-refund policy as overriding applicable consumer rights.

The one-time purchase includes lifetime hosting and AI with abuse protection, as well as lifetime customer support.

**Why:** The user explicitly confirmed lifetime hosting and AI when asked to distinguish these from lifetime support.

**How to apply:** Preserve abuse safeguards but do not silently apply recurring subscriptions or hidden monthly commercial quotas to these purchases.

Standee shipping is “India Only” with a delivery estimate of “7-10 days.”

**Why:** The user confirmed these delivery terms when checkout work began.

**How to apply:** Use calendar days as stated; do not change the estimate to business days or add an unapproved start condition. Keep shipping details separate from the Google business address.

For NFC standees, use Razorpay Magic Checkout with its direct Shiprocket integration for PIN-code serviceability and delivery details; the confirmed flat fee is ₹100 and COD is disabled in Razorpay. The later SAVE200 request applies to both products in Razorpay Checkout, so the digital PDF now also uses Magic Checkout when the offer integration is enabled, with zero shipping even if checkout requests an address. Save the paid standee Magic order's shipping address for team fulfilment.

**Why:** The user said Magic Checkout has Shiprocket PIN checking, requested Razorpay to handle shipping, and later confirmed the Shiprocket Checkout delivery fee is ₹100 and it is connected to Magic Checkout. Razorpay documents Shiprocket serviceability and flat-charge settings in its Magic Checkout dashboard.

**How to apply:** Do not add a parallel PIN-code API or collect the standee address in the business form. For TEST acceptance, use a PIN known to be serviceable in the connected Shiprocket account; an arbitrary Indian PIN may be excluded. Verify the final Razorpay amount and retrieve the address from the paid order before marking a standee shipped.

Do not assume that viewing shipping settings in LIVE mode explains a TEST checkout's serviceability rejection.

**Why:** Razorpay's Magic Checkout Web FAQ says the URL configured in live mode is used for testing, and account-specific test merchant mapping may require its account representative. This does not establish whether Shiprocket serviceability is correctly mapped for a particular test merchant.

**How to apply:** Keep TEST keys until live use is explicitly approved. If known-serviceable PINs fail, obtain the provider's actual failure details or ask Razorpay to confirm the TEST merchant's Shiprocket mapping rather than repeatedly trying PINs or claiming separate TEST settings must exist. Reference: https://razorpay.com/docs/build/llm-docs/payments/magic-checkout/troubleshooting-faqs.md

Purchased businesses are managed only by the Super Admin and their team, not by buyer dashboards or agency owners. Initially provide only the campaign link; the team later configures and custom-designs the QR code. Do not automatically deliver a QR PDF at purchase.

**Why:** The user stated “Yes only the Super Admin and his Team” and “only send a Campaign link. The team will later configure and custom design a QR Code.”

**How to apply:** Require explicit platform-team authorization rather than granting access to every agency teammate. Keep the campaign URL stable through later QR/NFC configuration and keep fulfilment under the team's control.

Use “Private Feedback Management” rather than “Negative Review Blocker.” Discuss and build order-email automation later; no replacement email provider is approved yet.

**Why:** The user approved the private-feedback label and deferred the email-delivery decision.

**How to apply:** Do not restrict access to Google reviewing by rating, automatically deliver order emails through Clerk or Resend, or represent an email as sent while automation remains deferred.

Operational insights/trends and team access/aggregate analytics are basic features included in both business plans, but not in the Agency base.

**Why:** the user confirmed these two capabilities should be included in both business tiers as basic features.

**How to apply:** show both as included in Reviews + Feedback and All Features, and unavailable in Agency base unless the agency offer is separately approved.