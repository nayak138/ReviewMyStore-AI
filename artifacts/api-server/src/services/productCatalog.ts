import { PlatformBusinessError } from "./platformBusinessAccess";
import { configuredPaymentMode, getRazorpayCredentials } from "./razorpayConfig";
import {
  getProductPrice, getRazorpayAffordabilityOfferId, productPromotionEnabled, productPriceRevisionEnabled,
  RAZORPAY_AFFORDABILITY_OFFER, SAVE200, TEST_AFFORDABILITY_TERMS_VERSION,
} from "./productOfferPricing";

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
  const revisedPricing = productPriceRevisionEnabled(env);
  const credentials = getRazorpayCredentials(env);
  const razorpayKeyId = credentials?.keyId ?? null;
  // Test credentials must never turn a published storefront into fake sales.
  // Live enablement is a separate, explicit launch action.
  const checkoutEnabled = mode === "TEST"
    ? env.NODE_ENV !== "production"
    : mode === "LIVE" && env.RAZORPAY_CHECKOUT_ENABLED === "true";
  const testOfferId = mode === "TEST"
    ? getRazorpayAffordabilityOfferId({ termsVersion: TEST_AFFORDABILITY_TERMS_VERSION, mode }, env)
    : null;
  return {
    products: [
      getProductPrice("QR_PDF", revisedPricing),
      getProductPrice("NFC_STANDEE", revisedPricing),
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
    razorpayKeyId,
    affordabilityOffer: !checkoutEnabled || !revisedPricing || !credentials
      ? null
      : mode === "LIVE"
        ? RAZORPAY_AFFORDABILITY_OFFER
        : testOfferId
          ? { offerId: testOfferId, discountAmount: RAZORPAY_AFFORDABILITY_OFFER.discountAmount }
          : null,
  };
}

export function requireCheckout() {
  const offer = productOffer();
  if (!offer.checkoutEnabled) throw new PlatformBusinessError(503, "CHECKOUT_UNAVAILABLE", offer.message);
  return offer.mode as "TEST" | "LIVE";
}
