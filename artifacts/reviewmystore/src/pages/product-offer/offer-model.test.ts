import { beforeEach, describe, expect, it, vi } from "vitest";
import type { PlaceDetails } from "@workspace/api-client-react";
import {
  applyPlace,
  attemptFor,
  emptyDraft,
  FALLBACK_PRODUCTS,
  formatInr,
  loadAttempt,
  saveAttempt,
  validateDraft,
  type CheckoutDraft,
} from "./offer-model";

const filled = (): CheckoutDraft => {
  const d = emptyDraft();
  d.buyerEmail = "owner@sharmasweets.in";
  d.business = { ...d.business, name: "Sharma Sweets", category: "Sweet shop", phone: "+91 98290 12345" };
  return d;
};

describe("totals", () => {
  it("shows final INR totals from paise", () => {
    const [qr, standee] = FALLBACK_PRODUCTS;
    expect(formatInr(qr.total)).toContain("999");
    expect(standee.price + standee.shipping).toBe(standee.total);
    expect(formatInr(standee.total)).toContain("1,879");
  });
});

describe("validateDraft", () => {
  it("requires name, category, phone and a valid email", () => {
    const d = emptyDraft();
    d.buyerEmail = "not-an-email";
    const { errors } = validateDraft(d, "QR_PDF");
    expect(Object.keys(errors).sort()).toEqual(["buyerEmail", "category", "name", "phone"]);
  });

  it("does not require shipping for the PDF", () => {
    const r = validateDraft(filled(), "QR_PDF");
    expect(r.errors).toEqual({});
    expect(r.shipping).toBeUndefined();
  });

  it("requires a separate shipping address for the standee and never copies the business address", () => {
    const d = filled();
    d.business.address = "Johari Bazaar, Jaipur";
    const r = validateDraft(d, "NFC_STANDEE");
    expect(r.errors["shipping.recipient"]).toBeTruthy();
    expect(r.errors["shipping.postalCode"]).toBeTruthy();
    d.shipping = { recipient: "Ravi Sharma", phone: "9829012345", line1: "12 Johari Bazaar", line2: "", city: "Jaipur", state: "Rajasthan", postalCode: "302003" };
    const ok = validateDraft(d, "NFC_STANDEE");
    expect(ok.errors).toEqual({});
    expect(ok.shipping?.country).toBe("IN");
  });

  it("rejects invalid PIN codes", () => {
    const d = filled();
    d.shipping = { recipient: "R", phone: "9829012345", line1: "12 Johari Bazaar", line2: "", city: "Jaipur", state: "RJ", postalCode: "012345" };
    expect(validateDraft(d, "NFC_STANDEE").errors["shipping.postalCode"]).toBeTruthy();
  });
});

describe("applyPlace", () => {
  const place = (id: string, extra: Partial<PlaceDetails> = {}): PlaceDetails => ({
    placeId: id, name: "Sharma Sweets", category: "Sweet shop", formattedAddress: "Jaipur", phone: null,
    website: null, latitude: 26.9, longitude: 75.8, rating: 4.6, userRatingCount: 812, photoName: null, ...extra,
  });
  it("clears stale derived and social fields when the place changes", () => {
    const first = applyPlace(emptyDraft().business, place("a", { phone: "+91 141 222 3333", website: "https://a.in" }));
    const withSocial = { ...first, instagramUrl: "https://instagram.com/a" };
    const second = applyPlace(withSocial, place("b"));
    expect(second.phone).toBe("");
    expect(second.website).toBe("");
    expect(second.instagramUrl).toBe("");
  });
});

describe("attempt persistence", () => {
  beforeEach(() => sessionStorage.clear());
  it("reuses IDs for identical input and mints new ones when details change", () => {
    const input = { productId: "QR_PDF" as const, buyerEmail: "a@b.in", business: { name: "X", category: "Y", phone: "+919829012345" }, acceptedTerms: true as const };
    const a = attemptFor(input, null);
    expect(a.accessToken).toMatch(/^[a-f0-9]{64}$/);
    saveAttempt({ ...a, orderId: "ord_1" });
    const restored = loadAttempt();
    expect(restored?.orderId).toBe("ord_1");
    expect(attemptFor(input, restored)).toBe(restored);
    const changed = attemptFor({ ...input, buyerEmail: "c@d.in" }, restored);
    expect(changed.requestId).not.toBe(a.requestId);
  });
});

describe("storage failure", () => {
  it("reports when the recovery token cannot be stored", () => {
    const spy = vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
      throw new Error("QuotaExceeded");
    });
    const input = { productId: "QR_PDF" as const, buyerEmail: "a@b.in", business: { name: "X", category: "Y", phone: "+919829012345" }, acceptedTerms: true as const };
    expect(saveAttempt(attemptFor(input, null))).toBe(false);
    spy.mockRestore();
  });
});
