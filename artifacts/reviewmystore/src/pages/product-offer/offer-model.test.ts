import { beforeEach, describe, expect, it, vi } from "vitest";
import type { PlaceDetails } from "@workspace/api-client-react";
import {
  applyPlace,
  apiErrorMessage,
  attemptFor,
  checkoutErrorMessage,
  emptyDraft,
  FALLBACK_PRODUCTS,
  fingerprintOf,
  formatInr,
  loadAttempt,
  isNetworkError,
  missingFromPlace,
  normalizeCheckoutEmail,
  saveAttempt,
  validateBusinessStep,
  validateDraft,
  type CheckoutDraft,
} from "./offer-model";

const filled = (): CheckoutDraft => {
  const d = emptyDraft();
  d.buyerEmail = "owner@sharmasweets.in";
  d.buyerPhone = "+91 98123 45678";
  d.business = {
    ...d.business,
    name: "Sharma Sweets",
    category: "Sweet shop",
    phone: "+91 98290 12345",
    googlePlaceId: "place-123",
    address: "Jaipur",
    businessCategory: "Food and Beverage",
    businessSubcategory: "Cafe",
    productKeywords: ["Espresso", "Cappuccino"],
    experienceKeywords: ["Drink taste", "Seating comfort"],
  };
  return d;
};

describe("checkout error diagnostics", () => {
  it.each([502, 503, 504, 500])("does not mislabel HTTP %s as a network outage", (status) => {
    const error = Object.assign(new Error("HTTP failure"), {
      status, data: { message: "The payment provider could not complete this request." },
    });
    expect(isNetworkError(error)).toBe(false);
    expect(checkoutErrorMessage(error)).toBe(error.data.message);
    expect(apiErrorMessage(error, "fallback")).toBe(error.data.message);
  });

  it.each(["PAYMENT_ORDER_MISMATCH", "PAYMENT_OFFER_MISMATCH"])("shows the safe server message and %s reference", (code) => {
    expect(checkoutErrorMessage({
      status: 502, data: { code, message: "The payment order could not be confirmed." },
    })).toBe(`The payment order could not be confirmed. Reference: ${code}.`);
  });

  it("keeps the same-order retry guidance for actual network failures", () => {
    for (const error of [new TypeError("Failed to fetch"), { status: 0 }, null]) {
      expect(isNetworkError(error)).toBe(true);
      expect(checkoutErrorMessage(error)).toContain("safely continues the same order");
    }
  });

  it("preserves SDK failures and uses a safe fallback for unstructured HTTP errors", () => {
    expect(checkoutErrorMessage(new Error("The payment window could not load."))).toBe("The payment window could not load.");
    expect(checkoutErrorMessage({ status: 502, data: "<html>Bad gateway</html>" })).not.toContain("could not reach");
    expect(checkoutErrorMessage({ status: 500, data: { code: "private-token" } })).not.toContain("private-token");
  });
});

describe("totals", () => {
  it("shows final INR totals from paise", () => {
    const [qr, standee] = FALLBACK_PRODUCTS;
    expect(formatInr(qr.total)).toContain("999");
    expect(standee.price + standee.shipping).toBe(standee.total);
    expect(standee.shipping).toBe(0);
    expect(formatInr(standee.total)).toContain("1,499");
  });
});

describe("validateDraft", () => {
  it("requires buyer email and phone, but accepts blank optional business fields after a Google selection", () => {
    const d = filled();
    d.buyerEmail = "";
    d.buyerPhone = "";
    const { errors } = validateDraft(d);
    expect(Object.keys(errors).sort()).toEqual(["buyerEmail", "buyerPhone"]);
    const valid = filled();
    valid.business.name = "";
    valid.business.category = "";
    const result = validateDraft(valid);
    expect(result.errors).toEqual({});
    expect(result.business).toMatchObject({
      name: "Google Maps business",
      category: "Cafe",
    });
  });

  it("requires a formatted selected-listing address and a valid category pair", () => {
    const draft = filled();
    draft.business.address = "";
    draft.business.businessSubcategory = "Gym";
    expect(validateDraft(draft).errors).toMatchObject({
      address: expect.any(String),
      businessSubcategory: expect.any(String),
    });
  });

  it("accepts buyer contacts while leaving business phone blank", () => {
    const draft = filled();
    draft.business.phone = "";
    const r = validateDraft(draft);
    expect(r.errors).toEqual({});
    expect(r.buyerEmail).toBe("owner@sharmasweets.in");
    expect(r.buyerPhone).toBe("+919812345678");
    expect(r.business?.phone).toBeNull();
  });

  it("rejects an invalid buyer phone but accepts a missing business phone", () => {
    const draft = filled();
    draft.buyerPhone = "not a phone";
    draft.business.phone = "";
    expect(validateDraft(draft).errors).toMatchObject({
      buyerPhone: expect.any(String),
    });
    expect(validateDraft(emptyDraft()).errors.phone).toBeUndefined();
  });

  it("accepts an HTTP website URL", () => {
    const draft = filled();
    draft.business.website = "http://sharmasweets.example";
    const result = validateDraft(draft);
    expect(result.errors.website).toBeUndefined();
    expect(result.business?.website).toBe("http://sharmasweets.example/");
  });

  it("rejects Razorpay's empty-email placeholder", () => {
    const draft = filled();
    draft.buyerEmail = "void@razorpay.com";
    expect(validateDraft(draft).errors.buyerEmail).toBe("Enter a valid email address");
  });

  it("normalizes Indian mobile formats and mobile autofill Unicode characters for buyer phone, business phone, and WhatsApp", () => {
    const indianInputs = [
      "9876543210",
      "09876543210",
      "919876543210",
      "+91 98765 43210",
      "(+91) 98765–43210",
      "\u202A+91\u00A098765\u202F43210\u202C",
      "\u200B0\u00A098765\u201443210\uFEFF",
      "+91 09876543210",
      "0091 98765 43210",
    ];
    for (const raw of indianInputs) {
      const draft = filled();
      draft.buyerPhone = raw;
      draft.business.phone = raw;
      draft.business.whatsappNumber = raw;
      const result = validateDraft(draft);
      expect(result.errors, `failed for ${JSON.stringify(raw)}`).toEqual({});
      expect(result.buyerPhone).toBe("+919876543210");
      expect(result.business?.phone).toBe("+919876543210");
      expect(result.business?.whatsappNumber).toBe("+919876543210");
    }
  });

  it("accepts international + WhatsApp numbers and rejects non-Indian numbers without +", () => {
    const intl = filled();
    intl.business.whatsappNumber = "+1 (415) 555–0123";
    const ok = validateDraft(intl);
    expect(ok.errors).toEqual({});
    expect(ok.business?.whatsappNumber).toBe("+14155550123");

    const nonIndianNoPlus = filled();
    nonIndianNoPlus.business.whatsappNumber = "4155550123";
    expect(validateDraft(nonIndianNoPlus).errors.whatsappNumber).toMatch(/10-digit Indian mobile/i);
  });

  it("strips harmless autofill chars from email without silently rewriting malformed addresses", () => {
    expect(normalizeCheckoutEmail("\u200B\u00A0Owner@SharmaSweets.IN\u202F\uFEFF")).toBe("owner@sharmasweets.in");
    for (const malformed of [
      "owner @sharmasweets.in",
      "a..b@example.com",
      "a@b.c",
      ".a@example.com",
      "owner.@example.com",
      "owner@-example.com",
      "void@razorpay.com",
      "not-an-email",
    ]) {
      expect(normalizeCheckoutEmail(malformed), malformed).toBeNull();
      const draft = filled();
      draft.buyerEmail = malformed;
      expect(validateDraft(draft).errors.buyerEmail).toBe("Enter a valid email address");
    }
  });

  it("treats empty or invisible-only optional business fields as null and flags populated invalid ones on Step 1", () => {
    const emptyOpts = filled();
    emptyOpts.business.phone = " \u00A0\u200B ";
    emptyOpts.business.website = "\uFEFF";
    emptyOpts.business.whatsappNumber = "   ";
    emptyOpts.business.instagramUrl = "";
    emptyOpts.business.facebookUrl = "";
    emptyOpts.business.name = "";
    const ok = validateBusinessStep(emptyOpts.business);
    expect(ok.errors).toEqual({});
    expect(ok.business).toMatchObject({
      name: "Google Maps business",
      phone: null,
      website: null,
      whatsappNumber: null,
      instagramUrl: null,
      facebookUrl: null,
    });

    const badOpts = filled();
    badOpts.business.phone = "abc";
    badOpts.business.website = "http://";
    badOpts.business.whatsappNumber = "12345";
    badOpts.business.instagramUrl = "https://not-instagram.example/shop";
    badOpts.business.facebookUrl = "https://not-facebook.example/shop";
    badOpts.business.name = "A".repeat(201);
    const bad = validateBusinessStep(badOpts.business);
    expect(Object.keys(bad.errors).sort()).toEqual([
      "facebookUrl",
      "instagramUrl",
      "name",
      "phone",
      "website",
      "whatsappNumber",
    ]);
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
    expect(second.businessCategory).toBe("");
    expect(second.businessSubcategory).toBe("");
    expect(second.productKeywords).toEqual([]);
    expect(second.experienceKeywords).toEqual([]);
  });
  it("does not require Google Places to return a business phone", () => {
    expect(missingFromPlace(place("a"))).toEqual([]);
  });
});

describe("attempt persistence", () => {
  beforeEach(() => sessionStorage.clear());
  it("reuses IDs for identical input and mints new ones when details change", () => {
    const input = { productId: "QR_PDF" as const, buyerEmail: "buyer@example.com", business: { name: "X", category: "Y", phone: "+919829012345" }, acceptedTerms: true as const };
    const a = attemptFor(input, null, "+91911112222");
    expect(a.accessToken).toMatch(/^[a-f0-9]{64}$/);
    saveAttempt({ ...a, orderId: "ord_1" });
    const restored = loadAttempt();
    expect(restored?.orderId).toBe("ord_1");
    expect(attemptFor(input, restored)).toBe(restored);
    const contactUpdated = attemptFor(input, restored, "+91933334444");
    expect(contactUpdated.requestId).toBe(a.requestId);
    expect(contactUpdated.buyerPhone).toBe("+91933334444");
    const changed = attemptFor({ ...input, business: { ...input.business, phone: "+91911112222" } }, restored);
    expect(changed.requestId).not.toBe(a.requestId);
  });

  it("migrates a saved pre-Razorpay email only for an existing order", () => {
    const oldInput = {
      productId: "QR_PDF" as const,
      buyerEmail: "owner@sharmasweets.in",
      business: { name: "Sharma Sweets", category: "Sweet shop", phone: "+919829012345" },
      acceptedTerms: true as const,
    };
    const old = {
      requestId: "request-old",
      accessToken: "a".repeat(64),
      fingerprint: fingerprintOf(oldInput),
      orderId: "order-old",
      input: oldInput,
    };
    saveAttempt(old);

    const restored = loadAttempt();
    expect(restored?.legacyBuyerEmail).toBe("owner@sharmasweets.in");
    expect(restored?.input).not.toHaveProperty("buyerEmail");
    expect(restored?.fingerprint).toBe(fingerprintOf({
      productId: oldInput.productId,
      business: oldInput.business,
      acceptedTerms: oldInput.acceptedTerms,
    }));
    expect(attemptFor(restored!.input, restored)).toBe(restored);
  });
});

describe("storage failure", () => {
  it("reports when the recovery token cannot be stored", () => {
    const spy = vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
      throw new Error("QuotaExceeded");
    });
    const input = { productId: "QR_PDF" as const, business: { name: "X", category: "Y", phone: "+919829012345" }, acceptedTerms: true as const };
    expect(saveAttempt(attemptFor(input, null))).toBe(false);
    spy.mockRestore();
  });
});
