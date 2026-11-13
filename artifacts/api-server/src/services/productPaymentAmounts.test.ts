import assert from "node:assert/strict";
import { test } from "node:test";
import {
  SAVE200, SAVE200_TERMS_VERSION, SAVE200_AFFORDABILITY_TERMS_VERSION,
  RAZORPAY_AFFORDABILITY_OFFER, productPromotionEnabled, productPriceRevisionEnabled,
} from "./productOfferPricing";
import { providerOrderAmountMatches, providerPaymentAmountMatches } from "./productPaymentAmounts";
import type { RazorpayOrder, RazorpayPayment } from "./razorpayService";

function fixture(productId: "QR_PDF" | "NFC_STANDEE") {
  const amount = productId === "QR_PDF" ? 99900 : 209900;
  const shippingAmount = productId === "QR_PDF" ? 0 : 10000;
  const order = {
    id: "local-order", productId, amount, shippingAmount,
    termsVersion: SAVE200_AFFORDABILITY_TERMS_VERSION, currency: "INR", mode: "LIVE" as const,
  };
  const remote: RazorpayOrder = {
    id: "order_fixture", amount: amount - 20000, currency: "INR", receipt: order.id,
    status: "paid", shipping_fee: shippingAmount, cod_fee: 0,
    line_items_total: amount - shippingAmount,
    offers: [RAZORPAY_AFFORDABILITY_OFFER.offerId],
    promotions: [{ code: SAVE200.code, value: SAVE200.discountAmount, type: "coupon", reference_id: SAVE200.referenceId }],
  };
  const payment: RazorpayPayment = {
    id: "pay_fixture", order_id: remote.id, amount: amount - 30000, currency: "INR",
    status: "captured", captured: true, amount_refunded: 0, email: "fixture@example.com",
    offers: { count: 1, items: [{ id: RAZORPAY_AFFORDABILITY_OFFER.offerId }] },
  };
  return { order, remote, payment };
}

for (const productId of ["QR_PDF", "NFC_STANDEE"] as const) {
  test(`${productId}: accepts SAVE200 plus the exact ₹100 Instant Offer`, () => {
    const { order, remote, payment } = fixture(productId);
    assert.equal(payment.amount, productId === "QR_PDF" ? 69900 : 179900);
    assert.ok(providerPaymentAmountMatches(order, remote, payment));
    for (const amount of [order.amount, order.amount - 20000, payment.amount]) {
      assert.ok(providerPaymentAmountMatches(order, { ...remote, amount }, payment));
    }
  });
  test(`${productId}: accepts coupon only if the native offer is not applied, or native only without coupon`, () => {
    const { order, remote, payment } = fixture(productId);
    assert.ok(providerPaymentAmountMatches(order, remote, {
      ...payment, amount: order.amount - 20000, offers: { count: 0, items: [] },
    }));
    assert.ok(providerPaymentAmountMatches(order, { ...remote, promotions: [], amount: order.amount }, {
      ...payment, amount: order.amount - 10000,
    }));
  });
  test(`${productId}: rejects an unexplained or wrong discount`, () => {
    const { order, remote, payment } = fixture(productId);
    assert.equal(providerPaymentAmountMatches(order, remote, { ...payment, amount: payment.amount - 1 }), false);
    assert.equal(providerPaymentAmountMatches(order, remote, { ...payment, offers: undefined }), false);
    assert.equal(providerPaymentAmountMatches(order, remote, {
      ...payment, offers: { count: 1, items: [{ id: "offer_unexpected" }] },
    }), false);
    assert.equal(providerPaymentAmountMatches(order, remote, {
      ...payment, offers: { count: 2, items: [{ id: RAZORPAY_AFFORDABILITY_OFFER.offerId }] },
    }), false);
    assert.equal(providerPaymentAmountMatches(order, { ...remote, offers: ["offer_unexpected"] }, payment), false);
  });
  test(`${productId}: rejects wrong coupon, shipping, currency, and receipt`, () => {
    const { order, remote, payment } = fixture(productId);
    for (const patch of [
      { promotions: [{ ...remote.promotions![0], value: 30000 }] },
      { promotions: [...remote.promotions!, ...remote.promotions!] },
      { shipping_fee: remote.shipping_fee! + 10000 }, { cod_fee: 100 },
      { currency: "USD" }, { receipt: "somewhere-else" }, { line_items_total: 1 },
    ]) assert.equal(providerPaymentAmountMatches(order, { ...remote, ...patch }, payment), false);
  });
}

test("historical SAVE200 orders still accept exactly the coupon discount", () => {
  const { order, remote, payment } = fixture("QR_PDF");
  order.termsVersion = SAVE200_TERMS_VERSION;
  remote.offers = [];
  payment.offers = undefined;
  payment.amount = 79900;
  assert.ok(providerPaymentAmountMatches(order, remote, payment));
  payment.offers = { count: 1, items: [{ id: RAZORPAY_AFFORDABILITY_OFFER.offerId }] };
  payment.amount = 69900;
  assert.equal(providerPaymentAmountMatches(order, remote, payment), false);
});

test("provider order must retain the configured native offer association", () => {
  const { order, remote } = fixture("NFC_STANDEE");
  assert.equal(providerOrderAmountMatches(order, { ...remote, offers: [] }), false);
  assert.ok(providerOrderAmountMatches(order, { ...remote, offers: undefined, offer_id: RAZORPAY_AFFORDABILITY_OFFER.offerId }));
});

test("coupon expiry does not revert the revised list-price configuration", () => {
  const env = { RAZORPAY_PRODUCT_PROMOTIONS_ENABLED: "true" };
  assert.equal(productPriceRevisionEnabled(env), true);
  assert.equal(productPromotionEnabled(env, new Date("2027-01-16T00:00:00+05:30")), false);
});
