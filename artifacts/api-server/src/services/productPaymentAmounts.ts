import type { ProductOrder } from "@workspace/db";
import {
  getRazorpayAffordabilityOfferId, isMagicCheckoutOrder, isRazorpayAffordabilityOrder, isSave200Order,
  originalOrderTotal, RAZORPAY_AFFORDABILITY_OFFER, SAVE200,
} from "./productOfferPricing";
import type { RazorpayOrder, RazorpayPayment } from "./razorpayService";

type AmountOrder = Pick<ProductOrder, "productId" | "amount" | "shippingAmount" | "termsVersion" | "currency" | "id" | "mode">;

function couponDiscount(order: AmountOrder, remote: RazorpayOrder): number | null {
  const applied = remote.promotions ?? [];
  if (applied.length === 0) return 0;
  if (applied.length !== 1) return null;
  const promo = applied[0];
  return isSave200Order(order) && promo.code === SAVE200.code &&
    promo.type === "coupon" && promo.value === SAVE200.discountAmount &&
    promo.reference_id === SAVE200.referenceId ? SAVE200.discountAmount : null;
}

export function providerOrderAmountMatches(order: AmountOrder, remote: RazorpayOrder) {
  const discount = couponDiscount(order, remote);
  if (discount === null) return false;
  const offerIds = new Set([...(remote.offers ?? []), ...(remote.offer_id ? [remote.offer_id] : [])]);
  const nativeOrder = isRazorpayAffordabilityOrder(order);
  const nativeOfferId = getRazorpayAffordabilityOfferId(order);
  if (nativeOrder
    ? !nativeOfferId || offerIds.size !== 1 || !offerIds.has(nativeOfferId)
    : offerIds.size !== 0) return false;
  const originalBase = originalOrderTotal(order) - order.shippingAmount;
  const couponBase = originalBase - discount;
  // Magic Checkout may retain the gross order amount while the payment records
  // an Instant Offer discount. The actual payment must still match exactly below.
  const bases = nativeOrder
    ? [originalBase, couponBase, couponBase - RAZORPAY_AFFORDABILITY_OFFER.discountAmount]
    : [couponBase];
  const quoted = bases.some(base => base > 0 && remote.amount === base + order.shippingAmount) &&
    (remote.shipping_fee ?? 0) === order.shippingAmount && (remote.cod_fee ?? 0) === 0;
  const unquoted = bases.some(base => base > 0 && remote.amount === base) &&
    (remote.shipping_fee ?? 0) === 0 && (remote.cod_fee ?? 0) === 0;
  const lineItemsMatch = isMagicCheckoutOrder(order)
    ? remote.line_items_total === originalBase || remote.line_items_total === couponBase
    : remote.line_items_total === undefined;
  return (remote.status === "paid" ? quoted : quoted || unquoted) &&
    lineItemsMatch && remote.currency === order.currency && remote.receipt === order.id;
}

export function providerPaymentAmountMatches(order: AmountOrder, remote: RazorpayOrder, payment: RazorpayPayment) {
  if (!providerOrderAmountMatches(order, remote)) return false;
  const discount = couponDiscount(order, remote)!;
  const offers = payment.offers;
  if (offers && (offers.count !== offers.items.length || offers.items.length > 1)) return false;
  const appliedOfferId = offers?.items[0]?.id;
  const expectedOfferId = getRazorpayAffordabilityOfferId(order);
  if (appliedOfferId && (!isRazorpayAffordabilityOrder(order) ||
    appliedOfferId !== expectedOfferId)) return false;
  const expected = originalOrderTotal(order) - discount -
    (appliedOfferId ? RAZORPAY_AFFORDABILITY_OFFER.discountAmount : 0);
  return expected > 0 && payment.amount === expected && payment.currency === order.currency;
}
