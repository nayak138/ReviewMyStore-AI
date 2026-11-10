import { PlatformBusinessError } from "./platformBusinessAccess";

export const PRODUCTS = {
  QR_PDF: { id: "QR_PDF", name: "5-STAR.AI Google Reviews QR Code — PDF", price: 99900, shipping: 0, total: 99900 },
  NFC_STANDEE: { id: "NFC_STANDEE", name: "5-STAR.AI Google Reviews QR Code NFC Standee", price: 179900, shipping: 10000, total: 189900 },
} as const;

export function paymentMode(): "TEST" | "LIVE" | "UNAVAILABLE" {
  const id = process.env.RAZORPAY_KEY_ID ?? "";
  if (!process.env.RAZORPAY_KEY_SECRET || !process.env.RAZORPAY_WEBHOOK_SECRET) return "UNAVAILABLE";
  return id.startsWith("rzp_test_") ? "TEST" : id.startsWith("rzp_live_") ? "LIVE" : "UNAVAILABLE";
}

export function productOffer() {
  const mode = paymentMode();
  // Test credentials must never turn a published storefront into fake sales.
  // Live enablement is a separate, explicit launch action.
  const checkoutEnabled = mode === "TEST"
    ? process.env.NODE_ENV !== "production"
    : mode === "LIVE" && process.env.RAZORPAY_CHECKOUT_ENABLED === "true";
  return {
    products: Object.values(PRODUCTS), currency: "INR", mode, checkoutEnabled,
    message: checkoutEnabled
      ? mode === "TEST" ? "Test checkout only. No real payment or shipment." : "Secure one-time payment through Razorpay."
      : "Purchases are not open yet. Please request a call.",
    shippingArea: "India only", deliveryEstimate: "7–10 days",
  };
}

export function requireCheckout() {
  const offer = productOffer();
  if (!offer.checkoutEnabled) throw new PlatformBusinessError(503, "CHECKOUT_UNAVAILABLE", offer.message);
  return offer.mode as "TEST" | "LIVE";
}
