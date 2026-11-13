export type ProductId = "QR_PDF" | "NFC_STANDEE";

export const SAVE200 = {
  code: "SAVE200",
  referenceId: "5star-save200-2027-01-15",
  discountAmount: 20_000,
  expiresAt: new Date("2027-01-15T23:59:59+05:30"),
  expiresAtIso: "2027-01-15T23:59:59+05:30",
} as const;

/** Immutable snapshot identifier for orders created under this offer. */
export const SAVE200_TERMS_VERSION = "qr-offer-2026-11-save200-v1";
/** New orders use Magic Checkout so customers can enter SAVE200 in Razorpay. */
export const MAGIC_CHECKOUT_TERMS_VERSION = "qr-offer-2026-11-magic-v1";
/** Orders under this version also carry the configured Razorpay ₹100 offer. */
export const SAVE200_AFFORDABILITY_TERMS_VERSION = "qr-offer-2026-11-save200-affordability-v1";
/** Separate order snapshot for the sandbox account's separately-created offer. */
export const TEST_AFFORDABILITY_TERMS_VERSION = "qr-offer-2026-11-test-save200-affordability-v1";
export const RAZORPAY_AFFORDABILITY_OFFER = {
  offerId: "offer_TzpGGJk9UroV6x",
  discountAmount: 10_000,
} as const;

export function getRazorpayAffordabilityOfferId(
  order: { termsVersion: string; mode?: string },
  env: NodeJS.ProcessEnv = process.env,
): string | null {
  if (order.termsVersion === SAVE200_AFFORDABILITY_TERMS_VERSION && order.mode === "LIVE") {
    return RAZORPAY_AFFORDABILITY_OFFER.offerId;
  }
  if (order.termsVersion === TEST_AFFORDABILITY_TERMS_VERSION && order.mode === "TEST") {
    const testId = env.RAZORPAY_TEST_AFFORDABILITY_OFFER_ID?.trim();
    return testId && /^offer_[A-Za-z0-9]+$/.test(testId) ? testId : null;
  }
  return null;
}

const STANDARD_PRODUCTS = {
  QR_PDF: { id: "QR_PDF", name: "5-STAR.AI Standard Google Reviews QR PDF", price: 99_900, shipping: 0, total: 99_900 },
  NFC_STANDEE: { id: "NFC_STANDEE", name: "5-STAR.AI Google Reviews QR Code NFC Standee", price: 179_900, shipping: 10_000, total: 189_900 },
} as const;

const SAVE200_PRODUCTS = {
  QR_PDF: { id: "QR_PDF", name: "5-STAR.AI Standard Google Reviews QR PDF", price: 99_900, shipping: 0, total: 99_900 },
  NFC_STANDEE: { id: "NFC_STANDEE", name: "5-STAR.AI Google Reviews QR Code NFC Standee", price: 199_900, shipping: 10_000, total: 209_900 },
} as const;

export function productPromotionEnabled(
  env: NodeJS.ProcessEnv = process.env,
  now = new Date(),
): boolean {
  return productPriceRevisionEnabled(env) && now <= SAVE200.expiresAt;
}

export function productPriceRevisionEnabled(env: NodeJS.ProcessEnv = process.env): boolean {
  return env.RAZORPAY_PRODUCT_PROMOTIONS_ENABLED === "true";
}

export function getProductPrice(productId: ProductId, promotionPricing: boolean) {
  return promotionPricing ? SAVE200_PRODUCTS[productId] : STANDARD_PRODUCTS[productId];
}

export function originalOrderTotal(order: {
  productId: ProductId;
  amount: number;
  shippingAmount: number;
  termsVersion: string;
}) {
  if (!isSave200Order(order)) return order.amount;
  return SAVE200_PRODUCTS[order.productId].total;
}

export function isSave200Order(order: { termsVersion: string }) {
  return order.termsVersion === SAVE200_TERMS_VERSION ||
    order.termsVersion === SAVE200_AFFORDABILITY_TERMS_VERSION ||
    order.termsVersion === TEST_AFFORDABILITY_TERMS_VERSION;
}

export function isRazorpayAffordabilityOrder(order: { termsVersion: string; mode?: string }) {
  return getRazorpayAffordabilityOfferId(order) !== null;
}

export function isMagicCheckoutOrder(order: { productId: ProductId; termsVersion: string }) {
  return order.productId === "NFC_STANDEE" ||
    order.termsVersion === MAGIC_CHECKOUT_TERMS_VERSION ||
    isSave200Order(order);
}
