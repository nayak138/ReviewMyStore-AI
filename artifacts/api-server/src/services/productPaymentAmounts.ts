import type { ProductOrder } from "@workspace/db";
import {
  getRazorpayAffordabilityOffer, isLegacyCouponOrder, isMagicCheckoutOrder,
  isRazorpayAffordabilityOrder, isAlreadyDiscountedAffordabilityOrder, originalOrderTotal,
  SINGLE_AFFORDABILITY_TERMS_VERSION,
} from "./productOfferPricing";
import type { RazorpayOrder, RazorpayPayment } from "./razorpayService";

type AmountOrder = Pick<ProductOrder, "productId" | "amount" | "shippingAmount" | "termsVersion" | "currency" | "id" | "mode">;

// Compatibility only: a single production order remains pending on the terms
// issued before the public coupon was retired. New orders cannot use this path.
const LEGACY_COUPON = {
  code: "SAVE200",
  referenceId: "5star-save200-2027-01-15",
  discountAmount: 20_000,
} as const;

function couponDiscount(order: AmountOrder, remote: RazorpayOrder): number | null {
  const applied = remote.promotions ?? [];
  if (applied.length === 0) return 0;
  if (applied.length !== 1) return null;
  const promo = applied[0];
  return isLegacyCouponOrder(order) && promo.code === LEGACY_COUPON.code &&
    promo.type === "coupon" && promo.value === LEGACY_COUPON.discountAmount &&
    promo.reference_id === LEGACY_COUPON.referenceId ? LEGACY_COUPON.discountAmount : null;
}

export function providerOrderAmountMatches(
  order: AmountOrder,
  remote: RazorpayOrder,
  verifiedPaymentOfferIds: string[] = [],
) {
  const discount = couponDiscount(order, remote);
  if (discount === null) return false;
  const offerIds = new Set([...(remote.offers ?? []), ...(remote.offer_id ? [remote.offer_id] : [])]);
  const nativeOffer = getRazorpayAffordabilityOffer(order);
  const nativeOrder = nativeOffer !== null;
  const nativeOfferIds = nativeOffer?.offerIds ?? (nativeOffer?.offerId ? [nativeOffer.offerId] : []);
  const matchesOfferSet = (actual: Set<string>) =>
    actual.size === nativeOfferIds.length && nativeOfferIds.every(id => actual.has(id));
  if (nativeOrder
    ? nativeOfferIds.length === 0 || (offerIds.size === 0
      ? !matchesOfferSet(new Set(verifiedPaymentOfferIds))
      : !matchesOfferSet(offerIds))
    : offerIds.size !== 0) return false;
  const originalBase = originalOrderTotal(order) - order.shippingAmount;
  const couponBase = originalBase - discount;
  const alreadyDiscounted = isAlreadyDiscountedAffordabilityOrder(order);
  const discountedBase = nativeOrder ? couponBase - nativeOffer!.discountAmount : couponBase;
  if (alreadyDiscounted && (!nativeOrder || order.amount !== discountedBase + order.shippingAmount)) return false;
  // Legacy Instant offers can still reduce payment at checkout. New
  // Already-Discounted orders carry the reduced amount from order creation.
  const bases = alreadyDiscounted
    ? [discountedBase]
    : nativeOrder
      ? [originalBase, couponBase, couponBase - nativeOffer!.discountAmount]
      : [couponBase];
  const quoted = bases.some(base => base > 0 && remote.amount === base + order.shippingAmount) &&
    (remote.shipping_fee ?? 0) === order.shippingAmount && (remote.cod_fee ?? 0) === 0;
  const unquoted = bases.some(base => base > 0 && remote.amount === base) &&
    (remote.shipping_fee ?? 0) === 0 && (remote.cod_fee ?? 0) === 0;
  const lineItemsMatch = isMagicCheckoutOrder(order)
    ? alreadyDiscounted
      ? remote.line_items_total === discountedBase
      : remote.line_items_total === originalBase || remote.line_items_total === couponBase
    : remote.line_items_total === undefined;
  return (remote.status === "paid" ? quoted : quoted || unquoted) &&
    lineItemsMatch && remote.currency === order.currency && remote.receipt === order.id;
}

export function providerPaymentAmountMatches(order: AmountOrder, remote: RazorpayOrder, payment: RazorpayPayment) {
  const discount = couponDiscount(order, remote)!;
  const offers = payment.offers;
  if (offers && offers.count !== offers.items.length) return false;
  const appliedOfferIds = offers?.items.map(item => item.id) ?? [];
  const nativeOffer = getRazorpayAffordabilityOffer(order);
  const expectedOfferIds = nativeOffer?.offerIds ?? (nativeOffer?.offerId ? [nativeOffer.offerId] : []);
  if (!providerOrderAmountMatches(order, remote, appliedOfferIds)) return false;
  // Order offers are the configured eligible offers, whereas payment.offers
  // reports only the offers Razorpay applied to this payment. For an
  // Already-Discounted order the merchant has already supplied the net amount;
  // requiring every eligible offer here rejects genuine captured payments.
  // providerOrderAmountMatches above still requires the complete configured
  // set on the fetched order (or the complete set on the fetched payment).
  if (appliedOfferIds.length &&
    (!isRazorpayAffordabilityOrder(order) ||
      new Set(appliedOfferIds).size !== appliedOfferIds.length ||
      appliedOfferIds.some(id => !expectedOfferIds.includes(id)) ||
      (!isAlreadyDiscountedAffordabilityOrder(order) &&
        expectedOfferIds.some(id => !appliedOfferIds.includes(id))))) return false;
  const expected = isAlreadyDiscountedAffordabilityOrder(order)
    ? (order.termsVersion === SINGLE_AFFORDABILITY_TERMS_VERSION ||
      order.termsVersion === "qr-offer-2026-11-stacked-already-discounted-v1"
      ? order.amount : order.amount - discount)
    : originalOrderTotal(order) - discount -
      (appliedOfferIds.length ? nativeOffer!.discountAmount : 0);
  return expected > 0 && payment.amount === expected && payment.currency === order.currency;
}
