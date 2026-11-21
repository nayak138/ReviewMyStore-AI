import { beforeEach, describe, expect, it, vi } from "vitest";
import { dispatchVerifiedMetaPurchase } from "./meta-purchase";

const validPurchase = (overrides: Record<string, unknown> = {}) => ({
  id: "order-1",
  productId: "QR_PDF" as const,
  productName: "Standard QR PDF",
  amount: 79_900,
  currency: "INR",
  mode: "LIVE" as const,
  paymentStatus: "PAID" as const,
  ...overrides,
});

function eventLayer() {
  const events: Array<Record<string, unknown>> = [];
  return { events, layer: { push: (event: Record<string, unknown>) => events.push(event) } };
}

describe("verified Meta Purchase data-layer event", () => {
  beforeEach(() => localStorage.clear());

  it("sends only the GTM template fields with confirmed INR value and order ID", () => {
    const { events, layer } = eventLayer();
    const status = validPurchase();

    expect(dispatchVerifiedMetaPurchase(status, localStorage, layer)).toBe(true);
    expect(events).toEqual([{
      event: "purchase",
      eventModel: {
        value: 799,
        currency: "INR",
        transaction_id: "order-1",
        items: [{
          item_id: "QR_PDF",
          item_name: "Standard QR PDF",
          price: 799,
          quantity: 1,
        }],
      },
    }]);
    expect(JSON.stringify(events)).not.toMatch(/email|phone|token|payment_id|razorpay/i);
  });

  it.each(["PENDING", "FAILED", "AUTHORIZED", "REFUNDED"])(
    "does not send an event for %s payment status",
    (paymentStatus) => {
      const { events, layer } = eventLayer();
      expect(dispatchVerifiedMetaPurchase(validPurchase({ paymentStatus }), localStorage, layer)).toBe(false);
      expect(events).toHaveLength(0);
    },
  );

  it("does not send test-mode, non-INR, or invalid-value events", () => {
    const { events, layer } = eventLayer();
    expect(dispatchVerifiedMetaPurchase(validPurchase({ mode: "TEST" }), localStorage, layer)).toBe(false);
    expect(dispatchVerifiedMetaPurchase(validPurchase({ id: "order-2", currency: "USD" }), localStorage, layer)).toBe(false);
    expect(dispatchVerifiedMetaPurchase(validPurchase({ id: "order-3", amount: 0 }), localStorage, layer)).toBe(false);
    expect(events).toHaveLength(0);
  });

  it("deduplicates repeated callbacks and a full module reload by stable order ID", async () => {
    const first = eventLayer();
    const purchase = validPurchase({ id: "order-deduplicated" });
    expect(dispatchVerifiedMetaPurchase(purchase, localStorage, first.layer)).toBe(true);
    expect(dispatchVerifiedMetaPurchase(purchase, localStorage, first.layer)).toBe(false);

    // A full refresh resets module memory and dataLayer but retains browser storage.
    vi.resetModules();
    const { dispatchVerifiedMetaPurchase: dispatchAfterRefresh } = await import("./meta-purchase");
    const afterRefresh = eventLayer();
    expect(dispatchAfterRefresh(purchase, localStorage, afterRefresh.layer)).toBe(false);
    expect(afterRefresh.events).toHaveLength(0);
    expect(first.events).toHaveLength(1);
  });

  it("allows a pending retry to emit once when the server later reports paid", () => {
    const { events, layer } = eventLayer();
    const purchase = validPurchase({ id: "order-retry" });
    expect(dispatchVerifiedMetaPurchase({ ...purchase, paymentStatus: "PENDING" }, localStorage, layer)).toBe(false);
    expect(dispatchVerifiedMetaPurchase(purchase, localStorage, layer)).toBe(true);
    expect(dispatchVerifiedMetaPurchase(purchase, localStorage, layer)).toBe(false);
    expect(events).toHaveLength(1);
  });
});
