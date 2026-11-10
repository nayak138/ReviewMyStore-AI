---
name: Product-order campaign email
description: Resend message content and product-specific PDF delivery for product-offer orders.
---

Use Resend for the app-generated order email after captured payment and campaign setup are verified. The ₹999 QR_PDF order gets a buyer-specific standard, print-ready QR PDF attachment with its campaign link; it is not a custom design. Only the ₹1,799 NFC_STANDEE includes custom QR artwork and a matching PDF after the team confirms the design. Razorpay's payment receipt remains separate. Do not automatically resend already-sent historical orders.

**Why:** The user explicitly limited custom design to the standee and chose the standard buyer-specific PDF as the ₹999 email attachment.

**How to apply:** Generate the PDF from the paid buyer's actual business and campaign, never attach sample gallery images, and send only after the paid order is ready. Keep Resend separate from Razorpay's receipt and do not backfill already-sent orders.
