export type ProductId = "QR_PDF" | "NFC_STANDEE";

export const MAGIC_CHECKOUT_TERMS_VERSION = "qr-offer-2026-11-magic-v1";
export const AFFORDABILITY_TERMS_VERSION = "qr-offer-2026-11-affordability-v1";
export const TEST_AFFORDABILITY_TERMS_VERSION = "qr-offer-2026-11-test-affordability-v1";

// Keep the original terms and amount snapshots for orders already created
// before the retired coupon was removed. New orders never use these versions.
const LEGACY_COUPON_TERMS = "qr-offer-2026-11-save200-v1";
const LEGACY_LIVE_AFFORDABILITY_TERMS = "qr-offer-2026-11-save200-affordability-v1";
const LEGACY_TEST_AFFORDABILITY_TERMS = "qr-offer-2026-11-test-save200-affordability-v1";

export const RAZORPAY_AFFORDABILITY_OFFER = {
  offerId: "offer_TzpGGJk9UroV6x",
  discountAmount: 10_000,
} as const;

const LEGACY_LIVE_TERMS = new Set([
  LEGACY_COUPON_TERMS,
  LEGACY_LIVE_AFFORDABILITY_TERMS,
]);
const LEGACY_TEST_TERMS = new Set([LEGACY_TEST_AFFORDABILITY_TERMS]);

export function getRazorpayAffordabilityOfferId(
  order: { termsVersion: string; mode?: string },
  env: NodeJS.ProcessEnv = process.env,
): string | null {
  if (order.mode === "LIVE" &&
      (order.termsVersion === AFFORDABILITY_TERMS_VERSION || LEGACY_LIVE_TERMS.has(order.termsVersion))) {
    return RAZORPAY_AFFORDABILITY_OFFER.offerId;
  }
  if (order.mode === "TEST" &&
      (order.termsVersion === TEST_AFFORDABILITY_TERMS_VERSION || LEGACY_TEST_TERMS.has(order.termsVersion))) {
    const testId = env.RAZORPAY_TEST_AFFORDABILITY_OFFER_ID?.trim();
    return testId && /^offer_[A-Za-z0-9]+$/.test(testId) ? testId : null;
  }
  return null;
}

const STANDARD_PRODUCTS = {
  QR_PDF: { id: "QR_PDF", name: "5-STAR.AI Standard Google Reviews QR PDF", price: 99_900, shipping: 0, total: 99_900 },
  NFC_STANDEE: { id: "NFC_STANDEE", name: "5-STAR.AI Google Reviews QR Code NFC Standee", price: 179_900, shipping: 10_000, total: 189_900 },
} as const;

const LEGACY_COUPON_PRODUCTS = {
  QR_PDF: { id: "QR_PDF", name: "5-STAR.AI Standard Google Reviews QR PDF", price: 99_900, shipping: 0, total: 99_900 },
  NFC_STANDEE: { id: "NFC_STANDEE", name: "5-STAR.AI Google Reviews QR Code NFC Standee", price: 199_900, shipping: 10_000, total: 209_900 },
} as const;

export function getProductPrice(productId: ProductId, legacyCouponOrder = false) {
  return legacyCouponOrder ? LEGACY_COUPON_PRODUCTS[productId] : STANDARD_PRODUCTS[productId];
}

export function isLegacyCouponOrder(order: { termsVersion: string }) {
  return order.termsVersion === LEGACY_COUPON_TERMS ||
    order.termsVersion === LEGACY_LIVE_AFFORDABILITY_TERMS ||
    order.termsVersion === LEGACY_TEST_AFFORDABILITY_TERMS;
}

export function originalOrderTotal(order: {
  productId: ProductId;
  amount: number;
  shippingAmount: number;
  termsVersion: string;
}) {
  return isLegacyCouponOrder(order)
    ? LEGACY_COUPON_PRODUCTS[order.productId].total
    : order.amount;
}

export function isRazorpayAffordabilityOrder(order: { termsVersion: string; mode?: string }) {
  return getRazorpayAffordabilityOfferId(order) !== null;
}

export function isMagicCheckoutOrder(order: { productId: ProductId; termsVersion: string }) {
  return order.productId === "NFC_STANDEE" ||
    order.termsVersion === MAGIC_CHECKOUT_TERMS_VERSION ||
    isLegacyCouponOrder(order);
}
