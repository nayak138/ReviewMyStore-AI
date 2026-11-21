/**
 * Keep Razorpay Magic Checkout's configured callback URLs responsive without
 * advertising or accepting an app-managed coupon. New discounts belong to
 * Razorpay's native Affordability offers.
 */
export function listProductOrderPromotions() {
  return { promotions: [] };
}

export function applyProductOrderPromotion() {
  return {
    failure_code: "INVALID_PROMOTION" as const,
    failure_reason: "This promotion is not available.",
  };
}
