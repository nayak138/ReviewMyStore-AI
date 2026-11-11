---
name: Product-order campaign email
description: Resend message content and product-specific PDF delivery for product-offer orders.
---

Use Resend for the app-generated order email after captured payment and campaign setup are verified. Both ₹999 QR_PDF and ₹1,799 NFC_STANDEE orders receive the same automatically generated standard-layout QR PDF, personalized with the business name and campaign link. Keep the two emails distinct: the PDF order says to print the attached file; the standee order confirms that the NFC standee will be dispatched soon. Include WhatsApp support in both. Do not promise custom design or team contact in these emails. The order confirmation page should tell buyers to check Spam, Promotions, Updates, and Junk folders. Razorpay's payment receipt remains separate. Do not automatically resend already-sent historical orders.

**Why:** The user clarified that both products use the current auto-generated PDF, requested separate order emails and WhatsApp support, and removed custom-design/team-contact promises.

**How to apply:** Generate the PDF from the paid buyer's actual business and campaign, never attach sample gallery images, and send only after the paid order is ready. Keep Resend separate from Razorpay's receipt and do not backfill already-sent orders. The standee dispatch wording must not imply a specific delivery date or promise a tracking email unless those workflows exist. Embed the brand logo and icon using absolute HTTPS URLs on the order's active environment origin. An inbox sender avatar is separate from email HTML; configure a mailbox profile photo or domain BIMI/DMARC for provider-supported branding.
