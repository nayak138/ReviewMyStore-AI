import { PlatformBusinessError } from "./platformBusinessAccess";
import { configuredPaymentMode, getRazorpayCredentials } from "./razorpayConfig";
import {
  getProductPrice, getRazorpayAffordabilityOffer, SINGLE_AFFORDABILITY_TERMS_VERSION,
  TEST_AFFORDABILITY_TERMS_VERSION,
} from "./productOfferPricing";
import { getProductOfferSettings } from "./productOfferSettingsService";

export const PRODUCTS = {
  QR_PDF: getProductPrice("QR_PDF"),
  NFC_STANDEE: getProductPrice("NFC_STANDEE"),
} as const;

export function paymentMode(env: NodeJS.ProcessEnv = process.env): "TEST" | "LIVE" | "UNAVAILABLE" {
  return configuredPaymentMode(env);
}

export function productOffer(env: NodeJS.ProcessEnv = process.env) {
  const mode = paymentMode(env);
  const credentials = getRazorpayCredentials(env);
  const razorpayKeyId = credentials?.keyId ?? null;
  // Test credentials must never turn a published storefront into fake sales.
  // Live enablement is a separate, explicit launch action.
  const checkoutEnabled = mode === "TEST"
    ? env.NODE_ENV !== "production"
    : mode === "LIVE" && env.RAZORPAY_CHECKOUT_ENABLED === "true";
  const affordabilityOffer = mode === "LIVE"
    ? getRazorpayAffordabilityOffer({ termsVersion: SINGLE_AFFORDABILITY_TERMS_VERSION, mode }, env)
    : mode === "TEST"
      ? getRazorpayAffordabilityOffer({ termsVersion: TEST_AFFORDABILITY_TERMS_VERSION, mode }, env)
      : null;
  return {
    products: [getProductPrice("QR_PDF"), getProductPrice("NFC_STANDEE")],
    currency: "INR", mode, checkoutEnabled,
    message: checkoutEnabled
      ? mode === "TEST" ? "Test checkout only. No real payment or shipment." : "Secure one-time payment through Razorpay."
      : "Purchases are not open yet. Please request a call.",
    shippingArea: "India only", deliveryEstimate: "7–10 days",
    razorpayKeyId,
    affordabilityOffer: checkoutEnabled && credentials ? affordabilityOffer : null,
  };
}

export async function publicProductOffer(env: NodeJS.ProcessEnv = process.env) {
  const settings = await getProductOfferSettings();
  return {
    ...productOffer(env),
    flashSaleEndsAt: settings.flashSaleEndsAt,
    serverNow: new Date().toISOString(),
  };
}

export function requireCheckout() {
  const offer = productOffer();
  if (!offer.checkoutEnabled) throw new PlatformBusinessError(503, "CHECKOUT_UNAVAILABLE", offer.message);
  return offer.mode as "TEST" | "LIVE";
}
