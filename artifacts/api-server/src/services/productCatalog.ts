import { PlatformBusinessError } from "./platformBusinessAccess";
import { configuredPaymentMode } from "./razorpayConfig";
import { getProductPrice, productPromotionEnabled, SAVE200 } from "./productOfferPricing";

export const PRODUCTS = {
  QR_PDF: getProductPrice("QR_PDF", false),
  NFC_STANDEE: getProductPrice("NFC_STANDEE", false),
} as const;

export function paymentMode(env: NodeJS.ProcessEnv = process.env): "TEST" | "LIVE" | "UNAVAILABLE" {
  return configuredPaymentMode(env);
}

export function productOffer(env: NodeJS.ProcessEnv = process.env) {
  const mode = paymentMode(env);
  const promotionEnabled = productPromotionEnabled(env);
  // Test credentials must never turn a published storefront into fake sales.
  // Live enablement is a separate, explicit launch action.
  const checkoutEnabled = mode === "TEST"
    ? env.NODE_ENV !== "production"
    : mode === "LIVE" && env.RAZORPAY_CHECKOUT_ENABLED === "true";
  return {
    products: [
      getProductPrice("QR_PDF", promotionEnabled),
      getProductPrice("NFC_STANDEE", promotionEnabled),
    ],
    currency: "INR", mode, checkoutEnabled,
    message: checkoutEnabled
      ? mode === "TEST" ? "Test checkout only. No real payment or shipment." : "Secure one-time payment through Razorpay."
      : "Purchases are not open yet. Please request a call.",
    shippingArea: "India only", deliveryEstimate: "7–10 days",
    promotion: promotionEnabled ? {
      code: SAVE200.code,
      discountAmount: SAVE200.discountAmount,
      expiresAt: SAVE200.expiresAtIso,
    } : null,
  };
}

export function requireCheckout() {
  const offer = productOffer();
  if (!offer.checkoutEnabled) throw new PlatformBusinessError(503, "CHECKOUT_UNAVAILABLE", offer.message);
  return offer.mode as "TEST" | "LIVE";
}
