import type { RazorpayOrder } from "./razorpayService";

/**
 * Deliberately return only booleans. Never log provider payloads, notes,
 * customer fields, credentials, receipts, or unexpected provider values.
 */
export function productOrderSetupChecks(
  remote: Pick<RazorpayOrder, "id" | "amount" | "currency" | "receipt" | "offers" | "offer_id">,
  expected: { amount: number; currency: string; receipt: string; offerId: string | null },
) {
  return {
    providerOrderIdValid: /^order_[A-Za-z0-9]+$/.test(remote.id),
    amountMatches: remote.amount === expected.amount,
    currencyMatches: remote.currency === expected.currency,
    receiptMatches: remote.receipt === expected.receipt,
    offerRequired: expected.offerId !== null,
    offerInList: expected.offerId !== null && Array.isArray(remote.offers) && remote.offers.includes(expected.offerId),
    offerInSingleField: expected.offerId !== null && remote.offer_id === expected.offerId,
  };
}
