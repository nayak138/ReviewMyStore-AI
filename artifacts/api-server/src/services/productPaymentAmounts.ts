import type { ProductOrder } from "@workspace/db";
import {
  getRazorpayAffordabilityOffer, isLegacyCouponOrder, isMagicCheckoutOrder,
  isRazorpayAffordabilityOrder, isAlreadyDiscountedAffordabilityOrder, originalOrderTotal,
  SINGLE_AFFORDABILITY_TERMS_VERSION,
} from "./productOfferPricing";
import type { RazorpayOrder, RazorpayPayment } from "./razorpayService";

type AmountOrder = Pick<ProductOrder, "productId" | "amount" | "shippingAmount" | "termsVersion" | "currency" | "id" | "mode"> &
  Partial<Pick<ProductOrder, "razorpayOrderId">>;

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

function safeOfferIds(ids: unknown[]): string[] {
  return [...new Set(ids.filter((id): id is string =>
    typeof id === "string" && /^offer_[A-Za-z0-9]{1,64}$/.test(id)))].sort();
}

function orderOfferIds(remote: RazorpayOrder): string[] {
  return [
    ...(remote.offers ?? []),
    ...(remote.offer_id ? [remote.offer_id] : []),
  ];
}

function providerOrderChecks(
  order: AmountOrder,
  remote: RazorpayOrder,
  verifiedPaymentOfferIds: string[] = [],
) {
  const discount = couponDiscount(order, remote);
  const actualOfferIds = orderOfferIds(remote);
  const offerIds = new Set(actualOfferIds);
  const nativeOffer = getRazorpayAffordabilityOffer(order);
  const nativeOrder = nativeOffer !== null;
  const nativeOfferIds = nativeOffer?.offerIds ?? (nativeOffer?.offerId ? [nativeOffer.offerId] : []);
  const matchesOfferSet = (actual: Set<string>) =>
    actual.size === nativeOfferIds.length && nativeOfferIds.every(id => actual.has(id));
  // Razorpay can attach account-level offers enabled in its dashboard to an
  // order alongside the ones we requested. Those extra eligible offers are
  // harmless on their own: the net payment amount and the applied payment
  // offers below are still checked strictly, so any discount they actually
  // apply is rejected. Require only that every offer we configured is present.
  const eligibleOfferIdsMatch = nativeOrder
    ? nativeOfferIds.length > 0 && (offerIds.size === 0
      ? matchesOfferSet(new Set(verifiedPaymentOfferIds))
      : nativeOfferIds.every(id => offerIds.has(id)))
    : offerIds.size === 0;
  const eligibleOfferEvidence = offerIds.size > 0
    ? "provider_order" as const
    : verifiedPaymentOfferIds.length > 0
      ? "payment" as const
      : "none" as const;
  const originalBase = originalOrderTotal(order) - order.shippingAmount;
  const couponBase = discount === null ? -1 : originalBase - discount;
  const alreadyDiscounted = isAlreadyDiscountedAffordabilityOrder(order);
  const discountedBase = nativeOrder ? couponBase - nativeOffer!.discountAmount : couponBase;
  const storedNetAmountMatches = !alreadyDiscounted ||
    (nativeOrder && discount !== null && order.amount === discountedBase + order.shippingAmount);
  // Legacy Instant offers can still reduce payment at checkout. New
  // Already-Discounted orders carry the reduced amount from order creation.
  const bases = alreadyDiscounted
    ? [discountedBase]
    : nativeOrder
      ? [originalBase, couponBase, couponBase - nativeOffer!.discountAmount]
      : [couponBase];
  const quotedAmountMatches = discount !== null &&
    bases.some(base => base > 0 && remote.amount === base + order.shippingAmount);
  const unquotedAmountMatches = discount !== null &&
    bases.some(base => base > 0 && remote.amount === base);
  const shippingFeeMatches = (remote.shipping_fee ?? 0) === order.shippingAmount;
  const codFeeIsZero = (remote.cod_fee ?? 0) === 0;
  const quoted = quotedAmountMatches && shippingFeeMatches && codFeeIsZero;
  const unquoted = unquotedAmountMatches && (remote.shipping_fee ?? 0) === 0 && codFeeIsZero;
  const lineItemsMatch = isMagicCheckoutOrder(order)
    ? alreadyDiscounted
      ? remote.line_items_total === discountedBase
      : remote.line_items_total === originalBase || remote.line_items_total === couponBase
    : remote.line_items_total === undefined;
  const statusAllowsAmount = remote.status === "paid" ? quoted : quoted || unquoted;
  const promotionMatches = discount !== null;
  const currencyMatches = remote.currency === order.currency;
  const receiptMatches = remote.receipt === order.id;
  const matches = promotionMatches && eligibleOfferIdsMatch && storedNetAmountMatches &&
    statusAllowsAmount && lineItemsMatch && currencyMatches && receiptMatches;
  return {
    matches,
    promotionMatches,
    eligibleOfferIdsMatch,
    eligibleOfferEvidence,
    expectedEligibleOfferIds: nativeOfferIds,
    providerOrderOfferIds: actualOfferIds,
    storedNetAmountMatches,
    quotedAmountMatches,
    unquotedAmountMatches,
    currencyMatches,
    shippingFeeMatches,
    codFeeIsZero,
    lineItemsMatch,
    receiptMatches,
  };
}

export function providerOrderAmountMatches(
  order: AmountOrder,
  remote: RazorpayOrder,
  verifiedPaymentOfferIds: string[] = [],
) {
  return providerOrderChecks(order, remote, verifiedPaymentOfferIds).matches;
}

export function providerPaymentValidationChecks(
  order: AmountOrder,
  remote: RazorpayOrder | null,
  payment: RazorpayPayment,
  expectedPaymentId?: string,
) {
  const emptyOrderChecks = {
    matches: false,
    promotionMatches: false,
    eligibleOfferIdsMatch: false,
    eligibleOfferEvidence: "none" as const,
    expectedEligibleOfferIds: [] as string[],
    providerOrderOfferIds: [] as string[],
    storedNetAmountMatches: false,
    quotedAmountMatches: false,
    unquotedAmountMatches: false,
    currencyMatches: false,
    shippingFeeMatches: false,
    codFeeIsZero: false,
    lineItemsMatch: false,
    receiptMatches: false,
  };
  const offers = payment.offers;
  const appliedOfferIds = offers?.items.map(item => item.id) ?? [];
  const orderChecks = remote
    ? providerOrderChecks(order, remote, appliedOfferIds)
    : emptyOrderChecks;
  const nativeOffer = getRazorpayAffordabilityOffer(order);
  const expectedOfferIds = nativeOffer?.offerIds ?? (nativeOffer?.offerId ? [nativeOffer.offerId] : []);
  const appliedOfferIdsWellFormed = safeOfferIds(appliedOfferIds).length === appliedOfferIds.length;
  const externalOffer = appliedOfferIds.some(id => !expectedOfferIds.includes(id));
  // Order offers are the configured eligible offers, whereas payment.offers
  // reports only the offers Razorpay applied to this payment. For an
  // Already-Discounted order the merchant has already supplied the net amount;
  // account-level payment metadata may include other offers without changing
  // the amount charged. The provider-order check still requires our configured
  // offer, and the exact server-stored net amount is checked below.
  const appliedOfferIdsValid = (!offers || offers.count === offers.items.length) &&
    (!appliedOfferIds.length ||
      (isRazorpayAffordabilityOrder(order) &&
        appliedOfferIdsWellFormed &&
        (isAlreadyDiscountedAffordabilityOrder(order)
          ? !externalOffer || (orderChecks.eligibleOfferEvidence === "provider_order" &&
              orderChecks.eligibleOfferIdsMatch && orderChecks.shippingFeeMatches &&
              orderChecks.quotedAmountMatches && !!order.razorpayOrderId)
          : !externalOffer && expectedOfferIds.every(id => appliedOfferIds.includes(id)))));
  const discount = remote ? couponDiscount(order, remote) : null;
  const expectedPaymentAmount = remote && discount !== null && (!appliedOfferIds.length || nativeOffer)
    ? isAlreadyDiscountedAffordabilityOrder(order)
      ? (order.termsVersion === SINGLE_AFFORDABILITY_TERMS_VERSION ||
        order.termsVersion === "qr-offer-2026-11-stacked-already-discounted-v1"
        ? order.amount : order.amount - discount)
      : originalOrderTotal(order) - discount -
        (appliedOfferIds.length ? nativeOffer!.discountAmount : 0)
    : null;
  const paymentAmountMatches = expectedPaymentAmount !== null &&
    expectedPaymentAmount > 0 && payment.amount === expectedPaymentAmount;
  const paymentCurrencyMatches = payment.currency === order.currency;
  const paymentIdMatches = expectedPaymentId === undefined || payment.id === expectedPaymentId;
  // A local order can have more than one Razorpay order when an earlier
  // create-order response was lost. Receipt + the full amount/order checks
  // below safely bind any such provider order back to the same local order.
  const providerOrderIdMatches = remote !== null &&
    /^order_[A-Za-z0-9]+$/.test(remote.id) &&
    (!order.razorpayOrderId || remote.id === order.razorpayOrderId || remote.receipt === order.id);
  const paymentOrderIdMatches = remote !== null && payment.order_id === remote.id;

  const matches = providerOrderIdMatches && paymentOrderIdMatches && paymentIdMatches &&
    orderChecks.matches && appliedOfferIdsValid &&
    paymentAmountMatches && paymentCurrencyMatches;
  const appliedOfferCountMatches = !offers || offers.count === offers.items.length;
  const sanitizedEligibleOfferIds = safeOfferIds(expectedOfferIds);
  const sanitizedProviderOrderOfferIds = safeOfferIds(orderChecks.providerOrderOfferIds);
  const sanitizedAppliedOfferIds = safeOfferIds(appliedOfferIds);
  return {
    matches,
    orderIdentity: {
      providerOrderIdMatches,
      paymentOrderIdMatches,
      receiptMatches: orderChecks.receiptMatches,
      paymentIdMatches,
    },
    netAmount: {
      providerOrderStoredNetAmountMatches: orderChecks.storedNetAmountMatches,
      providerOrderQuotedAmountMatches: orderChecks.quotedAmountMatches,
      providerOrderUnquotedAmountMatches: orderChecks.unquotedAmountMatches,
      paymentAmountMatches,
    },
    currency: {
      providerOrderMatches: orderChecks.currencyMatches,
      paymentMatches: paymentCurrencyMatches,
    },
    shipping: {
      shippingFeeMatches: orderChecks.shippingFeeMatches,
      codFeeIsZero: orderChecks.codFeeIsZero,
    },
    lineItems: {
      matches: orderChecks.lineItemsMatch,
    },
    offers: {
      eligibleOfferIds: sanitizedEligibleOfferIds,
      providerOrderOfferIds: sanitizedProviderOrderOfferIds,
      appliedOfferIds: sanitizedAppliedOfferIds,
      eligibleOfferIdsMatch: orderChecks.eligibleOfferIdsMatch,
      eligibleOfferEvidence: orderChecks.eligibleOfferEvidence,
      appliedOfferCountMatches,
      appliedOfferIdsValid,
    },
    promotionMatches: orderChecks.promotionMatches,
  };
}

export function providerPaymentAmountMatches(order: AmountOrder, remote: RazorpayOrder, payment: RazorpayPayment) {
  const checks = providerPaymentValidationChecks(order, remote, payment);
  return checks.matches;
}
