import assert from "node:assert/strict";
import { test } from "node:test";
import {
  AFFORDABILITY_TERMS_VERSION,
  RAZORPAY_AFFORDABILITY_OFFER,
} from "./productOfferPricing";
import { providerOrderAmountMatches, providerPaymentAmountMatches } from "./productPaymentAmounts";
import type { RazorpayOrder, RazorpayPayment } from "./razorpayService";

function fixture(productId: "QR_PDF" | "NFC_STANDEE") {
  const amount = productId === "QR_PDF" ? 99_900 : 189_900;
  const shippingAmount = productId === "QR_PDF" ? 0 : 10_000;
  const order = {
    id: "local-order", productId, amount, shippingAmount,
    termsVersion: AFFORDABILITY_TERMS_VERSION, currency: "INR", mode: "LIVE" as const,
  };
  const remote: RazorpayOrder = {
    id: "order_fixture", amount, currency: "INR", receipt: order.id, status: "paid",
    shipping_fee: shippingAmount, cod_fee: 0,
    ...(productId === "NFC_STANDEE" ? { line_items_total: amount - shippingAmount } : {}),
    offers: [RAZORPAY_AFFORDABILITY_OFFER.offerId],
  };
  const payment: RazorpayPayment = {
    id: "pay_fixture", order_id: remote.id, amount: amount - 10_000, currency: "INR",
    status: "captured", captured: true, amount_refunded: 0, email: "fixture@example.com",
    offers: { count: 1, items: [{ id: RAZORPAY_AFFORDABILITY_OFFER.offerId }] },
  };
  return { order, remote, payment };
}

for (const productId of ["QR_PDF", "NFC_STANDEE"] as const) {
  test(`${productId}: accepts the exact native Affordability discount at the standard price`, () => {
    const { order, remote, payment } = fixture(productId);
    assert.equal(payment.amount, productId === "QR_PDF" ? 89_900 : 179_900);
    assert.ok(providerPaymentAmountMatches(order, remote, payment));
  });

  test(`${productId}: accepts full price when the native offer is not applied`, () => {
    const { order, remote, payment } = fixture(productId);
    assert.ok(providerPaymentAmountMatches(order, remote, {
      ...payment, amount: order.amount, offers: undefined,
    }));
  });

  test(`${productId}: rejects unexpected discounts, offers, and mismatched payment details`, () => {
    const { order, remote, payment } = fixture(productId);
    assert.equal(providerPaymentAmountMatches(order, remote, { ...payment, amount: payment.amount - 1 }), false);
    assert.equal(providerPaymentAmountMatches(order, remote, { ...payment, offers: undefined }), false);
    assert.equal(providerPaymentAmountMatches(order, remote, {
      ...payment, offers: { count: 1, items: [{ id: "offer_unexpected" }] },
    }), false);
    assert.equal(providerPaymentAmountMatches(order, remote, {
      ...payment, offers: { count: 2, items: [{ id: RAZORPAY_AFFORDABILITY_OFFER.offerId }] },
    }), false);
    assert.equal(providerPaymentAmountMatches(order, { ...remote, promotions: [{
      code: "UNAPPROVED", type: "coupon", value: 20_000, reference_id: "unknown",
    }] }, payment), false);
    assert.equal(providerPaymentAmountMatches(order, { ...remote, shipping_fee: remote.shipping_fee! + 10_000 }, payment), false);
    assert.equal(providerPaymentAmountMatches(order, { ...remote, cod_fee: 100 }, payment), false);
    assert.equal(providerPaymentAmountMatches(order, { ...remote, currency: "USD" }, payment), false);
    assert.equal(providerPaymentAmountMatches(order, { ...remote, receipt: "somewhere-else" }, payment), false);
    assert.equal(providerPaymentAmountMatches(order, { ...remote, line_items_total: 1 }, payment), false);
  });
}

test("an existing pending order keeps the exact terms it was created with", () => {
  const { order, remote, payment } = fixture("NFC_STANDEE");
  order.amount = 209_900;
  order.termsVersion = "qr-offer-2026-11-save200-affordability-v1";
  remote.amount = 189_900;
  remote.line_items_total = 199_900;
  remote.promotions = [{
    code: "SAVE200", type: "coupon", value: 20_000,
    reference_id: "5star-save200-2027-01-15",
  }];
  payment.amount = 179_900;
  assert.ok(providerPaymentAmountMatches(order, remote, payment));
});

test("provider order must retain the configured native offer association", () => {
  const { order, remote } = fixture("NFC_STANDEE");
  assert.equal(providerOrderAmountMatches(order, { ...remote, offers: [] }), false);
  assert.ok(providerOrderAmountMatches(order, { ...remote, offers: undefined, offer_id: RAZORPAY_AFFORDABILITY_OFFER.offerId }));
});
