import type { ProductOrderStatus } from "@workspace/api-client-react";

type VerifiedPurchaseStatus = Pick<
  ProductOrderStatus,
  "id" | "productId" | "productName" | "amount" | "currency" | "mode" | "paymentStatus"
>;

type PurchaseDataLayerEntry = {
  event: "purchase";
  eventModel: {
    value: number;
    currency: "INR";
    transaction_id: string;
    items: Array<{
      item_id: string;
      item_name: string;
      price: number;
      quantity: 1;
    }>;
  };
};

type PurchaseDataLayer = {
  push: (entry: PurchaseDataLayerEntry) => unknown;
};

type PurchaseMarkerStorage = Pick<Storage, "getItem" | "setItem" | "removeItem">;

const PURCHASE_MARKER_PREFIX = "5star.meta-purchase.v1:";
const dispatchedInThisPage = new Set<string>();

/**
 * The active GTM Pixel template reads eventModel.value, currency,
 * transaction_id, and items, and maps the data-layer "purchase" event to
 * Meta's standard Purchase event.
 */
export function dispatchVerifiedMetaPurchase(
  status: VerifiedPurchaseStatus,
  storage: PurchaseMarkerStorage,
  dataLayer: PurchaseDataLayer,
): boolean {
  if (
    status.mode !== "LIVE" ||
    status.paymentStatus !== "PAID" ||
    status.currency !== "INR" ||
    !status.id ||
    !Number.isSafeInteger(status.amount) ||
    status.amount <= 0
  ) {
    return false;
  }

  const orderId = status.id;
  const marker = `${PURCHASE_MARKER_PREFIX}${orderId}`;
  if (dispatchedInThisPage.has(orderId)) return false;

  let persisted = false;
  try {
    if (storage.getItem(marker)) {
      dispatchedInThisPage.add(orderId);
      return false;
    }
    // Claim before enqueueing so duplicate callbacks/status responses cannot
    // enqueue the same order more than once, including after a page refresh.
    storage.setItem(marker, "1");
    persisted = true;
  } catch {
    // Storage can be restricted by the browser. Still deliver the first event;
    // the in-page set prevents repeats until this document is unloaded.
  }

  const value = status.amount / 100;
  const event: PurchaseDataLayerEntry = {
    event: "purchase",
    eventModel: {
      value,
      currency: "INR",
      transaction_id: orderId,
      items: [{
        item_id: status.productId,
        item_name: status.productName,
        price: value,
        quantity: 1,
      }],
    },
  };

  dispatchedInThisPage.add(orderId);
  try {
    dataLayer.push(event);
    return true;
  } catch {
    dispatchedInThisPage.delete(orderId);
    if (persisted) {
      try {
        storage.removeItem(marker);
      } catch {
        // Leave browser storage errors non-fatal to checkout status handling.
      }
    }
    return false;
  }
}

export function emitVerifiedMetaPurchase(status: VerifiedPurchaseStatus): boolean {
  if (typeof window === "undefined") return false;

  const gtmWindow = window as Window & { dataLayer?: PurchaseDataLayer };
  const dataLayer = (gtmWindow.dataLayer ??= []);
  try {
    return dispatchVerifiedMetaPurchase(status, window.localStorage, dataLayer);
  } catch {
    // If localStorage itself is unavailable, retain first-event delivery and
    // in-document dedupe using the module-level set.
    return dispatchVerifiedMetaPurchase(status, {
      getItem: () => null,
      setItem: () => { throw new Error("Storage unavailable"); },
      removeItem: () => undefined,
    }, dataLayer);
  }
}
