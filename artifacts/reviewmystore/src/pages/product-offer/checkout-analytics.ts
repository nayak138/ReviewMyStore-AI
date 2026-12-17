import type { ProductId } from "./offer-model";

export interface CheckoutInitiatedInput {
  requestId: string;
  productId: ProductId;
  productName: string;
  /** Net displayed checkout total in paise (e.g. 79900 for ₹799, 129900 for ₹1,299). */
  amountPaise: number;
  currency?: "INR";
}

export type BeginCheckoutDataLayerEntry = {
  event: "begin_checkout";
  eventModel: {
    value: number;
    currency: "INR";
    checkout_attempt_id: string;
    items: Array<{
      item_id: ProductId;
      item_name: string;
      price: number;
      quantity: 1;
    }>;
  };
};

type CheckoutDataLayer = {
  push: (entry: BeginCheckoutDataLayerEntry) => unknown;
};

type MarkerStorage = Pick<Storage, "getItem" | "setItem" | "removeItem">;

const BEGIN_CHECKOUT_MARKER_PREFIX = "5star.begin-checkout.v1:";
const dispatchedAttemptsInPage = new Set<string>();

/**
 * Emit a single GTM data-layer "begin_checkout" event once per checkout attempt
 * (requestId), only after client-side validation passes and checkout submission
 * begins. Never includes PII (email, phone, tokens).
 */
export function dispatchCheckoutInitiated(
  input: CheckoutInitiatedInput,
  storage: MarkerStorage,
  dataLayer: CheckoutDataLayer,
): boolean {
  const currency = input.currency ?? "INR";
  if (
    !input.requestId ||
    !input.productId ||
    !input.productName ||
    currency !== "INR" ||
    !Number.isSafeInteger(input.amountPaise) ||
    input.amountPaise <= 0
  ) {
    return false;
  }

  const attemptId = input.requestId;
  const marker = `${BEGIN_CHECKOUT_MARKER_PREFIX}${attemptId}`;
  if (dispatchedAttemptsInPage.has(attemptId)) return false;

  let persisted = false;
  try {
    if (storage.getItem(marker)) {
      dispatchedAttemptsInPage.add(attemptId);
      return false;
    }
    storage.setItem(marker, "1");
    persisted = true;
  } catch {
    // Storage can be restricted by in-app browsers; keep in-page deduplication.
  }

  const value = input.amountPaise / 100;
  const entry: BeginCheckoutDataLayerEntry = {
    event: "begin_checkout",
    eventModel: {
      value,
      currency: "INR",
      checkout_attempt_id: attemptId,
      items: [{
        item_id: input.productId,
        item_name: input.productName,
        price: value,
        quantity: 1,
      }],
    },
  };

  dispatchedAttemptsInPage.add(attemptId);
  try {
    dataLayer.push(entry);
    return true;
  } catch {
    dispatchedAttemptsInPage.delete(attemptId);
    if (persisted) {
      try {
        storage.removeItem(marker);
      } catch {
        // Non-fatal.
      }
    }
    return false;
  }
}

export function emitCheckoutInitiated(input: CheckoutInitiatedInput): boolean {
  if (typeof window === "undefined") return false;
  const gtmWindow = window as Window & { dataLayer?: CheckoutDataLayer };
  const dataLayer = (gtmWindow.dataLayer ??= []);
  try {
    return dispatchCheckoutInitiated(input, window.sessionStorage, dataLayer);
  } catch {
    return dispatchCheckoutInitiated(input, {
      getItem: () => null,
      setItem: () => { throw new Error("Storage unavailable"); },
      removeItem: () => undefined,
    }, dataLayer);
  }
}
