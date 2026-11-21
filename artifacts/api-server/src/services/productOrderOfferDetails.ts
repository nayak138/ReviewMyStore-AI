import type { RazorpayOrder } from "./razorpayService";
import { PlatformBusinessError } from "./platformBusinessAccess";

/** A collection/create response is not the final authority on offer details. */
export async function resolveOrderOfferDetails(
  order: RazorpayOrder,
  offerId: string | null,
  fetchOrder: (id: string) => Promise<RazorpayOrder>,
): Promise<RazorpayOrder> {
  if (!offerId || order.offers?.includes(offerId) || order.offer_id === offerId) return order;
  if (!/^order_[A-Za-z0-9]+$/.test(order.id)) return order;
  const detail = await fetchOrder(order.id);
  if (detail.id !== order.id) {
    throw new PlatformBusinessError(502, "PAYMENT_ORDER_MISMATCH", "The payment order could not be confirmed. Contact the team.");
  }
  // The caller must still validate amount, currency, receipt and offer.
  // Never merge partial responses or treat a successful fetch as proof of payment.
  return detail;
}
