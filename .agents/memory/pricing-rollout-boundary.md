---
name: Pricing rollout boundary
description: User-approved limit between public pricing content and billing implementation.
---

The general public pricing section and matching Terms copy do not authorize subscription creation, automated renewal or overage billing. The user separately requested a planned Razorpay purchase flow at /product-offer for two one-time QR products; this is a narrow exception, not permission to enable unrelated billing.

**Why:** The earlier pricing work was display-only. The later purchase request explicitly covers two products and requires planning before building, with Super Admin business creation first.

**How to apply:** Keep general marketing CTAs on “Request a Call.” Scope payment and entitlement changes to the agreed product-offer plan and do not begin implementation merely because the plan exists.

The requested products are a Google Reviews QR PDF soft copy (print yourself) and a Google Reviews QR Code NFC Standee, including a free QR PDF. Current listed prices are ₹999 for the PDF and ₹1,799 for the standee, plus ₹100 shipping. The user retired the custom SAVE200 coupon and wants future coupons and offers handled through Razorpay Affordability. The user specified “No tax for now” and “No Refund once the Order is Confirmed.”

The earlier flat ₹100 Razorpay Instant Offer was superseded by the current flat ₹200 “Already Discounted” offer. The custom SAVE200 coupon is retired; use Razorpay Affordability for future coupons and offers. Show discount offers only in the widget, not financing promotions. Do not claim account-level settings were verified just from receiving an offer ID.

**Why:** The user replaced the earlier ₹100 offer, retired SAVE200, and confirmed the current offer type.

**How to apply:** Keep the native offer separate from unrelated pricing or shipping, and do not add an app-managed discount code without a new request.

The current ₹200 Razorpay offer is configured as “Already Discounted.” New orders must therefore carry the net amount (₹799 for PDF, ₹1,799 for standee) while product listings retain their ₹999/₹1,999 prices; do not subtract the offer again during payment verification.

**Why:** Razorpay says this offer type is applied before checkout and does not reduce the checkout amount again; the user confirmed this is the configured offer type.

**How to apply:** Keep prior pending orders on their original pricing semantics, and use the net price only for new orders created with the new terms version.

**Why:** These are the user's stated product definitions, one-time prices and confirmed commercial terms.

**How to apply:** Keep these offers separate from agency subscriptions. Show the shipping breakdown and refund terms before payment. Do not infer tax-exempt status from the instruction to add no tax, or treat a no-refund policy as overriding applicable consumer rights.

The one-time purchase includes lifetime hosting and AI with abuse protection, as well as lifetime customer support.

**Why:** The user explicitly confirmed lifetime hosting and AI when asked to distinguish these from lifetime support.

**How to apply:** Preserve abuse safeguards but do not silently apply recurring subscriptions or hidden monthly commercial quotas to these purchases.

Standee shipping is “India Only” with a delivery estimate of “7-10 days.”

**Why:** The user confirmed these delivery terms when checkout work began.

**How to apply:** Use calendar days as stated; do not change the estimate to business days or add an unapproved start condition. Keep shipping details separate from the Google business address.

For NFC standees, use Razorpay Magic Checkout with its direct Shiprocket integration for PIN-code serviceability and delivery details; the confirmed flat fee is ₹100 and COD is disabled in Razorpay. The QR PDF uses its prior standard checkout flow; do not change it to Magic Checkout solely for the retired custom coupon. Save the paid standee Magic order's shipping address for team fulfilment.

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