import { beforeEach, describe, expect, it } from "vitest";
import { dispatchCheckoutInitiated } from "./checkout-analytics";

function eventLayer() {
  const events: Array<Record<string, unknown>> = [];
  return { events, layer: { push: (entry: Record<string, unknown>) => events.push(entry) } };
}

describe("attempt-scoped checkout-initiation analytics", () => {
  beforeEach(() => sessionStorage.clear());

  it("emits begin_checkout once per requestId with no PII and allows new sessions", () => {
    const { events, layer } = eventLayer();
    const firstAttempt = {
      requestId: "req-qr-1",
      productId: "QR_PDF" as const,
      productName: "QR Code PDF",
      amountPaise: 79_900,
    };

    expect(dispatchCheckoutInitiated(firstAttempt, sessionStorage, layer)).toBe(true);
    expect(dispatchCheckoutInitiated(firstAttempt, sessionStorage, layer)).toBe(false);
    expect(events).toEqual([{
      event: "begin_checkout",
      eventModel: {
        value: 799,
        currency: "INR",
        checkout_attempt_id: "req-qr-1",
        items: [{
          item_id: "QR_PDF",
          item_name: "QR Code PDF",
          price: 799,
          quantity: 1,
        }],
      },
    }]);

    // A new checkout session (different requestId) is never suppressed.
    expect(dispatchCheckoutInitiated({
      requestId: "req-nfc-2",
      productId: "NFC_STANDEE",
      productName: "NFC Standee",
      amountPaise: 129_900,
    }, sessionStorage, layer)).toBe(true);
    expect(events).toHaveLength(2);
    expect(events[1]).toMatchObject({
      event: "begin_checkout",
      eventModel: { value: 1299, checkout_attempt_id: "req-nfc-2" },
    });
  });

  it("rejects invalid amounts or missing attempt IDs", () => {
    const { events, layer } = eventLayer();
    expect(dispatchCheckoutInitiated({
      requestId: "",
      productId: "QR_PDF",
      productName: "QR Code PDF",
      amountPaise: 79_900,
    }, sessionStorage, layer)).toBe(false);
    expect(dispatchCheckoutInitiated({
      requestId: "req-zero",
      productId: "QR_PDF",
      productName: "QR Code PDF",
      amountPaise: 0,
    }, sessionStorage, layer)).toBe(false);
    expect(events).toHaveLength(0);
  });
});
