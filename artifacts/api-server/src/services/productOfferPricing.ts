import { STANDARD_PRODUCTS, type ProductId } from "@workspace/product-catalog";
export type { ProductId } from "@workspace/product-catalog";

export const MAGIC_CHECKOUT_TERMS_VERSION = "qr-offer-2026-11-magic-v3";
export const AFFORDABILITY_TERMS_VERSION = "qr-offer-2026-11-already-discounted-v1";
export const TEST_AFFORDABILITY_TERMS_VERSION = "qr-offer-2026-11-test-already-discounted-v2";
export const STACKED_AFFORDABILITY_TERMS_VERSION = "qr-offer-2026-11-stacked-already-discounted-v1";
export const SINGLE_AFFORDABILITY_TERMS_VERSION = "qr-offer-2026-11-single-already-discounted-v2";

// Keep the original terms and amount snapshots for orders already created
// before the retired coupon was removed. New orders never use these versions.
const LEGACY_COUPON_TERMS = "qr-offer-2026-11-save200-v1";
const LEGACY_LIVE_AFFORDABILITY_TERMS = "qr-offer-2026-11-save200-affordability-v1";
const LEGACY_TEST_AFFORDABILITY_TERMS = "qr-offer-2026-11-test-save200-affordability-v1";
const PRIOR_LIVE_AFFORDABILITY_TERMS = "qr-offer-2026-11-affordability-v1";
const PRIOR_TEST_AFFORDABILITY_TERMS = "qr-offer-2026-11-test-affordability-v1";
const PRIOR_LIVE_INSTANT_AFFORDABILITY_TERMS = "qr-offer-2026-11-affordability-v2";
const PRIOR_TEST_INSTANT_AFFORDABILITY_TERMS = "qr-offer-2026-11-test-affordability-v2";
const PRIOR_TEST_ALREADY_DISCOUNTED_TERMS = "qr-offer-2026-11-test-already-discounted-v1";
const PRIOR_SINGLE_ALREADY_DISCOUNTED_TERMS = "qr-offer-2026-11-single-already-discounted-v1";
const PRIOR_STACKED_ALREADY_DISCOUNTED_TERMS = "qr-offer-2026-11-stacked-already-discounted-v1";

export const RAZORPAY_AFFORDABILITY_OFFER = {
  offerId: "offer_U1PFuMK3lGkSE9",
  discountAmount: 20_000,
} as const;

export const RAZORPAY_STACKED_AFFORDABILITY_OFFERS = [
  { offerId: "offer_U2m20JwenI0xgf", discountAmount: 5_000 },
  { offerId: "offer_U2lzh47uDlQjNO", discountAmount: 5_000 },
  { offerId: "offer_U2lqxLtyf8j6cW", discountAmount: 10_000 },
] as const;
export const RAZORPAY_SINGLE_AFFORDABILITY_OFFER = {
  offerId: "offer_U2muEsRyFfU1R4",
  discountAmount: 20_000,
} as const;

const LEGACY_LIVE_OFFER_TERMS = new Set([
  PRIOR_LIVE_AFFORDABILITY_TERMS,
  LEGACY_COUPON_TERMS,
  LEGACY_LIVE_AFFORDABILITY_TERMS,
]);
const LEGACY_TEST_OFFER_TERMS = new Set([
  PRIOR_TEST_AFFORDABILITY_TERMS,
  LEGACY_TEST_AFFORDABILITY_TERMS,
]);
const LEGACY_COUPON_ORDER_TERMS = new Set([
  LEGACY_COUPON_TERMS,
  LEGACY_LIVE_AFFORDABILITY_TERMS,
  LEGACY_TEST_AFFORDABILITY_TERMS,
]);
const LEGACY_LIVE_OFFER = { offerId: "offer_TzpGGJk9UroV6x", discountAmount: 10_000 } as const;
const LEGACY_TEST_OFFER = { offerId: "offer_TzqD938BC1n74A", discountAmount: 10_000 } as const;

export type RazorpayAffordabilityOffer = { offerId: string; offerIds: string[]; discountAmount: number };

export function getRazorpayAffordabilityOffer(
  order: { termsVersion: string; mode?: string },
  env: NodeJS.ProcessEnv = process.env,
): RazorpayAffordabilityOffer | null {
  if (order.mode === "LIVE") {
    if (order.termsVersion === SINGLE_AFFORDABILITY_TERMS_VERSION ||
        order.termsVersion === PRIOR_SINGLE_ALREADY_DISCOUNTED_TERMS) {
      return {
        ...RAZORPAY_SINGLE_AFFORDABILITY_OFFER,
        offerIds: [RAZORPAY_SINGLE_AFFORDABILITY_OFFER.offerId],
      };
    }
    if (order.termsVersion === STACKED_AFFORDABILITY_TERMS_VERSION ||
        order.termsVersion === PRIOR_STACKED_ALREADY_DISCOUNTED_TERMS) {
      return {
        offerId: RAZORPAY_STACKED_AFFORDABILITY_OFFERS[0].offerId,
        offerIds: RAZORPAY_STACKED_AFFORDABILITY_OFFERS.map(offer => offer.offerId),
        discountAmount: RAZORPAY_STACKED_AFFORDABILITY_OFFERS.reduce((sum, offer) => sum + offer.discountAmount, 0),
      };
    }
    if (order.termsVersion === AFFORDABILITY_TERMS_VERSION ||
        order.termsVersion === PRIOR_LIVE_INSTANT_AFFORDABILITY_TERMS) {
      return { ...RAZORPAY_AFFORDABILITY_OFFER, offerIds: [RAZORPAY_AFFORDABILITY_OFFER.offerId] };
    }
    if (LEGACY_LIVE_OFFER_TERMS.has(order.termsVersion)) return { ...LEGACY_LIVE_OFFER, offerIds: [LEGACY_LIVE_OFFER.offerId] };
  }
  if (order.mode === "TEST") {
    if (order.termsVersion === TEST_AFFORDABILITY_TERMS_VERSION ||
        order.termsVersion === PRIOR_TEST_ALREADY_DISCOUNTED_TERMS ||
        order.termsVersion === PRIOR_TEST_INSTANT_AFFORDABILITY_TERMS) {
      const testId = env.RAZORPAY_TEST_AFFORDABILITY_OFFER_ID?.trim();
      return testId && /^offer_[A-Za-z0-9]+$/.test(testId)
        ? { offerId: testId, offerIds: [testId], discountAmount: RAZORPAY_AFFORDABILITY_OFFER.discountAmount }
        : null;
    }
    if (LEGACY_TEST_OFFER_TERMS.has(order.termsVersion)) return { ...LEGACY_TEST_OFFER, offerIds: [LEGACY_TEST_OFFER.offerId] };
  }
  return null;
}

export function getRazorpayAffordabilityOfferId(
  order: { termsVersion: string; mode?: string },
  env: NodeJS.ProcessEnv = process.env,
): string | null {
  return getRazorpayAffordabilityOffer(order, env)?.offerId ?? null;
}

const LEGACY_COUPON_PRODUCTS = {
  QR_PDF: { id: "QR_PDF", name: "5-STAR.AI Standard Google Reviews QR PDF", price: 99_900, shipping: 0, total: 99_900 },
  NFC_STANDEE: { id: "NFC_STANDEE", name: "5-STAR.AI Google Reviews QR Code NFC Standee", price: 199_900, shipping: 10_000, total: 209_900 },
} as const;

export function getProductPrice(productId: ProductId, legacyCouponOrder = false) {
  return legacyCouponOrder ? LEGACY_COUPON_PRODUCTS[productId] : STANDARD_PRODUCTS[productId];
}

export function isAlreadyDiscountedAffordabilityOrder(order: { termsVersion: string; mode?: string }) {
  return (order.mode === "LIVE" && (order.termsVersion === AFFORDABILITY_TERMS_VERSION ||
    order.termsVersion === STACKED_AFFORDABILITY_TERMS_VERSION ||
    order.termsVersion === SINGLE_AFFORDABILITY_TERMS_VERSION ||
    order.termsVersion === PRIOR_SINGLE_ALREADY_DISCOUNTED_TERMS ||
    order.termsVersion === PRIOR_STACKED_ALREADY_DISCOUNTED_TERMS)) ||
    (order.mode === "TEST" && (
      order.termsVersion === TEST_AFFORDABILITY_TERMS_VERSION ||
      order.termsVersion === PRIOR_TEST_ALREADY_DISCOUNTED_TERMS
    ));
}

export function isLegacyCouponOrder(order: { termsVersion: string }) {
  return LEGACY_COUPON_ORDER_TERMS.has(order.termsVersion);
}

export function originalOrderTotal(order: {
  productId: ProductId;
  amount: number;
  shippingAmount: number;
  termsVersion: string;
  mode?: string;
}) {
  if (isLegacyCouponOrder(order)) return LEGACY_COUPON_PRODUCTS[order.productId].total;
  if (isAlreadyDiscountedAffordabilityOrder(order)) {
    const historicalStandeePrice = order.productId === "NFC_STANDEE" && (
      order.termsVersion === AFFORDABILITY_TERMS_VERSION ||
      order.termsVersion === PRIOR_SINGLE_ALREADY_DISCOUNTED_TERMS ||
      order.termsVersion === PRIOR_STACKED_ALREADY_DISCOUNTED_TERMS ||
      order.termsVersion === PRIOR_TEST_ALREADY_DISCOUNTED_TERMS
    );
    return (historicalStandeePrice ? 199_900 : STANDARD_PRODUCTS[order.productId].price) +
      order.shippingAmount;
  }
  return order.amount;
}

export function isRazorpayAffordabilityOrder(order: { termsVersion: string; mode?: string }) {
  return getRazorpayAffordabilityOfferId(order) !== null;
}

export function isMagicCheckoutOrder(order: { productId: ProductId; termsVersion: string }) {
  return order.productId === "NFC_STANDEE" ||
    order.termsVersion === MAGIC_CHECKOUT_TERMS_VERSION ||
    isLegacyCouponOrder(order);
}
