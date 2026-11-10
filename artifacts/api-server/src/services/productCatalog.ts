import { PlatformBusinessError } from "./platformBusinessAccess";
import { configuredPaymentMode } from "./razorpayConfig";

export const PRODUCTS = {
  QR_PDF: { id: "QR_PDF", name: "5-STAR.AI Standard Google Reviews QR PDF", price: 99900, shipping: 0, total: 99900 },
  NFC_STANDEE: { id: "NFC_STANDEE", name: "5-STAR.AI Google Reviews QR Code NFC Standee", price: 179900, shipping: 10000, total: 189900 },
} as const;

export function paymentMode(env: NodeJS.ProcessEnv = process.env): "TEST" | "LIVE" | "UNAVAILABLE" {
  return configuredPaymentMode(env);
}

export function productOffer(env: NodeJS.ProcessEnv = process.env) {
  const mode = paymentMode(env);
  // Test credentials must never turn a published storefront into fake sales.
  // Live enablement is a separate, explicit launch action.
  const checkoutEnabled = mode === "TEST"
    ? env.NODE_ENV !== "production"
    : mode === "LIVE" && env.RAZORPAY_CHECKOUT_ENABLED === "true";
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
