import assert from "node:assert/strict";
import { test } from "node:test";
import {
  AFFORDABILITY_TERMS_VERSION,
  STACKED_AFFORDABILITY_TERMS_VERSION,
  SINGLE_AFFORDABILITY_TERMS_VERSION,
  getProductPrice,
  originalOrderTotal,
  RAZORPAY_STACKED_AFFORDABILITY_OFFERS,
  RAZORPAY_SINGLE_AFFORDABILITY_OFFER,
  RAZORPAY_AFFORDABILITY_OFFER,
  getRazorpayAffordabilityOffer,
} from "./productOfferPricing";
import {
  providerOrderAmountMatches, providerPaymentAmountMatches, providerPaymentValidationChecks,
} from "./productPaymentAmounts";
import type { RazorpayOrder, RazorpayPayment } from "./razorpayService";

function fixture(productId: "QR_PDF" | "NFC_STANDEE") {
  const listAmount = productId === "QR_PDF" ? 99_900 : 199_900;
  const amount = listAmount - RAZORPAY_AFFORDABILITY_OFFER.discountAmount;
  const shippingAmount = 0;
  const order = {
    id: "local-order", productId, amount, shippingAmount,
    termsVersion: AFFORDABILITY_TERMS_VERSION, currency: "INR", mode: "LIVE" as const,
    razorpayOrderId: "order_fixture",
  };
  const remote: RazorpayOrder = {
    id: "order_fixture", amount, currency: "INR", receipt: order.id, status: "paid",
    shipping_fee: shippingAmount, cod_fee: 0,
    ...(productId === "NFC_STANDEE" ? { line_items_total: amount - shippingAmount } : {}),
    offers: [RAZORPAY_AFFORDABILITY_OFFER.offerId],
  };
  const payment: RazorpayPayment = {
    id: "pay_fixture", order_id: remote.id, amount, currency: "INR",
    status: "captured", captured: true, amount_refunded: 0, email: "fixture@example.com",
    offers: { count: 1, items: [{ id: RAZORPAY_AFFORDABILITY_OFFER.offerId }] },
  };
  return { order, remote, payment };
}

for (const productId of ["QR_PDF", "NFC_STANDEE"] as const) {
  test(`${productId}: accepts the already-discounted checkout amount`, () => {
    const { order, remote, payment } = fixture(productId);
    assert.equal(payment.amount, productId === "QR_PDF" ? 79_900 : 179_900);
    assert.ok(providerPaymentAmountMatches(order, remote, payment));
  });

  test(`${productId}: rejects unexpected discounts and mismatched payment details`, () => {
    const { order, remote, payment } = fixture(productId);
    assert.equal(providerPaymentAmountMatches(order, remote, { ...payment, amount: payment.amount - 1 }), false);
    assert.equal(providerPaymentAmountMatches(order, {
      ...remote, amount: order.amount + RAZORPAY_AFFORDABILITY_OFFER.discountAmount,
      ...(productId === "NFC_STANDEE"
        ? { line_items_total: order.amount + RAZORPAY_AFFORDABILITY_OFFER.discountAmount }
        : {}),
    }, payment), false);
    assert.ok(providerPaymentAmountMatches(order, remote, {
      ...payment, offers: { count: 1, items: [{ id: "offer_unexpected" }] },
    }), "external payment metadata is accepted only when the Already-Discounted net amount stays exact");
    assert.equal(providerPaymentAmountMatches(order, remote, {
      ...payment, amount: payment.amount - 5_000,
      offers: { count: 1, items: [{ id: "offer_unexpected" }] },
    }), false, "an external offer that changes the charged amount remains rejected");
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

for (const productId of ["QR_PDF", "NFC_STANDEE"] as const) {
  test(`${productId}: new single-offer Live orders confirm at the revised ₹200-discounted total`, () => {
    const { order, remote, payment } = fixture(productId);
    order.termsVersion = SINGLE_AFFORDABILITY_TERMS_VERSION;
    order.amount = getProductPrice(productId).total - 20_000;
    remote.amount = order.amount;
    payment.amount = order.amount;
    if (productId === "NFC_STANDEE") remote.line_items_total = order.amount;
    const id = RAZORPAY_SINGLE_AFFORDABILITY_OFFER.offerId;
    remote.offers = [id];
    payment.offers = { count: 1, items: [{ id }] };

    assert.equal(getRazorpayAffordabilityOffer(order)?.offerIds.length, 1);
    assert.equal(payment.amount, productId === "QR_PDF" ? 79_900 : 129_900);
    assert.ok(providerOrderAmountMatches(order, remote));
    assert.ok(providerPaymentAmountMatches(order, remote, payment));
    assert.equal(providerPaymentAmountMatches(order, remote, { ...payment, amount: payment.amount - 1 }), false);
    assert.ok(providerPaymentAmountMatches(order, { ...remote, offers: [] }, payment));
    assert.equal(providerPaymentAmountMatches(order, { ...remote, offers: [] }, {
      ...payment, offers: { count: 0, items: [] },
    }), false);
    assert.equal(providerPaymentAmountMatches(order, remote, {
      ...payment, offers: { count: 1, items: [{ id: "offer_old_stack" }] },
    }), false);
    assert.equal(providerPaymentAmountMatches(order, remote, { ...payment, currency: "USD" }), false);
  });
}

test("orders issued with the previous Instant-offer terms keep their original payment behavior", () => {
  const grossAmount = 199_900;
  const order = {
    id: "prior-instant-order", productId: "NFC_STANDEE" as const, amount: grossAmount,
    shippingAmount: 0, termsVersion: "qr-offer-2026-11-affordability-v2", currency: "INR", mode: "LIVE" as const,
  };
  const remote: RazorpayOrder = {
    id: "order_prior_instant", amount: grossAmount, currency: "INR", receipt: order.id, status: "paid",
    shipping_fee: 0, cod_fee: 0, line_items_total: grossAmount, offers: [RAZORPAY_AFFORDABILITY_OFFER.offerId],
  };
  const payment: RazorpayPayment = {
    id: "pay_prior_instant", order_id: remote.id,
    amount: grossAmount - RAZORPAY_AFFORDABILITY_OFFER.discountAmount, currency: "INR",
    status: "captured", captured: true, amount_refunded: 0, email: "fixture@example.com",
    offers: { count: 1, items: [{ id: RAZORPAY_AFFORDABILITY_OFFER.offerId }] },
  };
  assert.ok(providerPaymentAmountMatches(order, remote, payment));
  assert.equal(providerPaymentAmountMatches(order, remote, {
    ...payment, offers: { count: 1, items: [{ id: "offer_externalaccount" }] },
  }), false, "legacy Instant-discount orders still reject unconfigured applied offers");
});

test("new standee orders use ₹1,499 while pending old-price orders retain ₹1,999", () => {
  const newOrder = {
    id: "new-sale-order", productId: "NFC_STANDEE" as const, amount: 129_900,
    shippingAmount: 0, termsVersion: SINGLE_AFFORDABILITY_TERMS_VERSION,
    currency: "INR", mode: "LIVE" as const,
  };
  assert.equal(getProductPrice("NFC_STANDEE").price, 149_900);
  assert.equal(originalOrderTotal(newOrder), 149_900);
  const newRemote: RazorpayOrder = {
    id: "order_new_sale", amount: 129_900, currency: "INR", receipt: newOrder.id,
    status: "paid", shipping_fee: 0, cod_fee: 0, line_items_total: 129_900,
    offers: [RAZORPAY_SINGLE_AFFORDABILITY_OFFER.offerId],
  };
  const newPayment: RazorpayPayment = {
    id: "pay_new_sale", order_id: newRemote.id, amount: 129_900,
    currency: "INR", status: "captured", captured: true, amount_refunded: 0,
    email: "fixture@example.com",
    offers: { count: 1, items: [{ id: RAZORPAY_SINGLE_AFFORDABILITY_OFFER.offerId }] },
  };
  assert.ok(providerPaymentAmountMatches(newOrder, newRemote, newPayment));

  const pendingOldOrder = {
    ...newOrder,
    id: "pending-old-price-order",
    amount: 179_900,
    termsVersion: "qr-offer-2026-11-single-already-discounted-v1",
  };
  assert.equal(originalOrderTotal(pendingOldOrder), 199_900);
  const oldRemote: RazorpayOrder = {
    ...newRemote,
    id: "order_old_price",
    amount: 179_900,
    receipt: pendingOldOrder.id,
    line_items_total: 179_900,
  };
  const oldPayment: RazorpayPayment = {
    ...newPayment,
    id: "pay_old_price",
    order_id: oldRemote.id,
    amount: 179_900,
  };
  assert.ok(providerPaymentAmountMatches(pendingOldOrder, oldRemote, oldPayment));
});

test("an existing pending order keeps the exact terms it was created with", () => {
  const { order, remote, payment } = fixture("NFC_STANDEE");
  order.amount = 209_900;
  order.shippingAmount = 10_000;
  order.termsVersion = "qr-offer-2026-11-save200-affordability-v1";
  remote.amount = 189_900;
  remote.shipping_fee = 10_000;
  remote.line_items_total = 199_900;
  remote.offers = ["offer_TzpGGJk9UroV6x"];
  remote.promotions = [{
    code: "SAVE200", type: "coupon", value: 20_000,
    reference_id: "5star-save200-2027-01-15",
  }];
  payment.amount = 179_900;
  payment.offers = { count: 1, items: [{ id: "offer_TzpGGJk9UroV6x" }] };
  assert.ok(providerPaymentAmountMatches(order, remote, payment));
});

test("pending v1 live and test orders retain their original offer IDs and ₹100 discounts", () => {
  for (const { mode, termsVersion, offerId } of [
    { mode: "LIVE", termsVersion: "qr-offer-2026-11-affordability-v1", offerId: "offer_TzpGGJk9UroV6x" },
    { mode: "TEST", termsVersion: "qr-offer-2026-11-test-affordability-v1", offerId: "offer_TzqD938BC1n74A" },
  ] as const) {
    const offer = getRazorpayAffordabilityOffer({ mode, termsVersion });
    assert.deepEqual(offer, { offerId, offerIds: [offerId], discountAmount: 10_000 });
    const order = {
      id: `legacy-${mode.toLowerCase()}`, productId: "NFC_STANDEE" as const, amount: 189_900,
      shippingAmount: 10_000, termsVersion, currency: "INR", mode,
    };
    const remote: RazorpayOrder = {
      id: `order-${mode.toLowerCase()}`, amount: 189_900, currency: "INR", receipt: order.id, status: "paid",
      shipping_fee: 10_000, cod_fee: 0, line_items_total: 179_900, offers: [offerId],
    };
    const payment: RazorpayPayment = {
      id: `pay-${mode.toLowerCase()}`, order_id: remote.id, amount: 179_900, currency: "INR",
      status: "captured", captured: true, amount_refunded: 0, email: "legacy@example.com",
      offers: { count: 1, items: [{ id: offerId }] },
    };
    assert.ok(providerPaymentAmountMatches(order, remote, payment));
  }
});

test("payment diagnostics isolate identity, amount, currency, shipping, line items, and offer checks", () => {
  const { order, remote, payment } = fixture("NFC_STANDEE");
  const matching = providerPaymentValidationChecks(order, remote, payment, payment.id);
  assert.equal(matching.matches, true);
  assert.deepEqual(matching.orderIdentity, {
    providerOrderIdMatches: true,
    paymentOrderIdMatches: true,
    receiptMatches: true,
    paymentIdMatches: true,
  });
  assert.deepEqual(matching.netAmount, {
    providerOrderStoredNetAmountMatches: true,
    providerOrderQuotedAmountMatches: true,
    providerOrderUnquotedAmountMatches: true,
    paymentAmountMatches: true,
  });
  assert.deepEqual(matching.currency, { providerOrderMatches: true, paymentMatches: true });
  assert.deepEqual(matching.shipping, { shippingFeeMatches: true, codFeeIsZero: true });
  assert.deepEqual(matching.lineItems, { matches: true });
  assert.deepEqual(matching.offers, {
    eligibleOfferIds: [RAZORPAY_AFFORDABILITY_OFFER.offerId],
    providerOrderOfferIds: [RAZORPAY_AFFORDABILITY_OFFER.offerId],
    appliedOfferIds: [RAZORPAY_AFFORDABILITY_OFFER.offerId],
    eligibleOfferIdsMatch: true,
    eligibleOfferEvidence: "provider_order",
    appliedOfferCountMatches: true,
    appliedOfferIdsValid: true,
  });

  const wrongOrder = providerPaymentValidationChecks(order, {
    ...remote, id: "order_other", receipt: "different-order",
  }, { ...payment, order_id: "order_other" }, payment.id);
  assert.equal(wrongOrder.orderIdentity.providerOrderIdMatches, false);
  assert.equal(wrongOrder.orderIdentity.paymentOrderIdMatches, true);
  assert.equal(wrongOrder.orderIdentity.receiptMatches, false);

  const wrongPayment = providerPaymentValidationChecks(order, remote, {
    ...payment, amount: payment.amount - 1, currency: "USD",
  }, "pay_expected");
  assert.equal(wrongPayment.netAmount.paymentAmountMatches, false);
  assert.equal(wrongPayment.currency.paymentMatches, false);
  assert.equal(wrongPayment.orderIdentity.paymentIdMatches, false);

  const wrongShipping = providerPaymentValidationChecks(order, {
    ...remote, shipping_fee: 100, cod_fee: 10, line_items_total: 1,
  }, payment);
  assert.equal(wrongShipping.shipping.shippingFeeMatches, false);
  assert.equal(wrongShipping.shipping.codFeeIsZero, false);
  assert.equal(wrongShipping.lineItems.matches, false);

  const wrongOffers = providerPaymentValidationChecks(order, {
    ...remote, offers: ["offer_unknown"],
  }, { ...payment, offers: { count: 1, items: [{ id: "offer_unknown" }] } });
  assert.deepEqual(wrongOffers.offers.eligibleOfferIds, [RAZORPAY_AFFORDABILITY_OFFER.offerId]);
  assert.deepEqual(wrongOffers.offers.providerOrderOfferIds, ["offer_unknown"]);
  assert.deepEqual(wrongOffers.offers.appliedOfferIds, ["offer_unknown"]);
  assert.equal(wrongOffers.offers.eligibleOfferIdsMatch, false);
  assert.equal(wrongOffers.offers.appliedOfferIdsValid, false);
  assert.equal(wrongOffers.matches, false, "the configured merchant offer is still required on the provider order");
});

test("extra Razorpay account offers on the order do not block a correct captured payment", () => {
  for (const productId of ["QR_PDF", "NFC_STANDEE"] as const) {
    const { order: base, remote: baseRemote, payment: basePayment } = fixture(productId);
    const net = originalOrderTotal({ ...base, termsVersion: SINGLE_AFFORDABILITY_TERMS_VERSION }) -
      RAZORPAY_SINGLE_AFFORDABILITY_OFFER.discountAmount;
    const order = { ...base, amount: net, termsVersion: SINGLE_AFFORDABILITY_TERMS_VERSION };
    const extra = ["offer_Rv2PH0sIK8F3wD", "offer_QPEhahmXZYrNL4", "offer_Tk7vFcFHlDZxZI"];
    const remote = {
      ...baseRemote, amount: net,
      ...(productId === "NFC_STANDEE" ? { line_items_total: net } : {}),
      offers: [...extra, RAZORPAY_SINGLE_AFFORDABILITY_OFFER.offerId],
    };
    const { offers: _ignored, ...rest } = basePayment;
    const payment = { ...rest, amount: net };
    assert.ok(providerPaymentAmountMatches(order, remote, payment));
    // An extra offer that actually discounts the payment is still rejected.
    assert.equal(providerPaymentAmountMatches(order, remote, {
      ...payment, amount: payment.amount - 5_000, offers: { count: 1, items: [{ id: extra[0] }] },
    }), false);
    // Our own configured offer must still be present on the order.
    assert.equal(providerPaymentAmountMatches(order, { ...remote, offers: extra }, payment), false);
  }
});

test("Already-Discounted orders accept external payment offer metadata only with exact verified totals", () => {
  for (const productId of ["QR_PDF", "NFC_STANDEE"] as const) {
    const { order: baseOrder, remote: baseRemote, payment: basePayment } = fixture(productId);
    const order = {
      ...baseOrder,
      amount: originalOrderTotal({ ...baseOrder, termsVersion: SINGLE_AFFORDABILITY_TERMS_VERSION }) -
        RAZORPAY_SINGLE_AFFORDABILITY_OFFER.discountAmount,
      termsVersion: SINGLE_AFFORDABILITY_TERMS_VERSION,
    };
    const remote: RazorpayOrder = {
      ...baseRemote,
      amount: order.amount,
      ...(productId === "NFC_STANDEE" ? { line_items_total: order.amount } : {}),
      offers: [RAZORPAY_SINGLE_AFFORDABILITY_OFFER.offerId],
    };
    const payment: RazorpayPayment = {
      ...basePayment,
      amount: order.amount,
      offers: { count: 1, items: [{ id: "offer_externalaccount" }] },
    };

    assert.ok(providerPaymentAmountMatches(order, remote, payment));
    assert.equal(providerPaymentValidationChecks(order, remote, payment, "pay_other").matches, false);
    assert.equal(providerPaymentAmountMatches(order, remote, { ...payment, order_id: "order_other" }), false);
    assert.equal(providerPaymentAmountMatches(order, { ...remote, id: "order_other" },
      { ...payment, order_id: "order_other" }), false);
    assert.equal(providerPaymentAmountMatches(order, { ...remote, receipt: "other" }, payment), false);
    assert.equal(providerPaymentAmountMatches(order, { ...remote, offers: [] }, payment), false);
    assert.equal(providerPaymentAmountMatches(order, remote, { ...payment, amount: order.amount - 1 }), false);
    assert.equal(providerPaymentAmountMatches(order, remote, { ...payment, amount: order.amount + 1 }), false);
    assert.equal(providerPaymentAmountMatches(order, remote, { ...payment, currency: "USD" }), false);
    assert.equal(providerPaymentAmountMatches(order, { ...remote, shipping_fee: 1 }, payment), false);
    assert.equal(providerPaymentAmountMatches(order, {
      ...remote, offers: ["offer_externalaccount"],
    }, payment), false, "our configured merchant offer must remain on the provider order");
    assert.equal(providerPaymentAmountMatches(order, remote, {
      ...payment, offers: { count: 2, items: [{ id: "offer_externalaccount" }] },
    }), false);
    assert.equal(providerPaymentAmountMatches(order, remote, {
      ...payment, offers: { count: 2, items: [
        { id: "offer_externalaccount" }, { id: "offer_externalaccount" },
      ] },
    }), false, "duplicate external IDs must not pass validation");
  }
});

test("payment diagnostics omit customer details and unrecognized provider values", () => {
  const { order, remote, payment } = fixture("NFC_STANDEE");
  const result = providerPaymentValidationChecks(order, {
    ...remote,
    receipt: "private-receipt",
    currency: "private-currency",
    offers: ["private@example.com", "offer_safe"],
    customer_details: {
      email: "private@example.com",
      contact: "private-phone",
      shipping_address: {
        name: "Private Name", line1: "Private Address", city: "Private City",
      },
    },
  }, {
    ...payment,
    email: "private@example.com",
    offers: { count: 1, items: [{ id: "private-token" }] },
  });
  const serialized = JSON.stringify(result);
  for (const privateValue of [
    "private@example.com", "private-phone", "Private Name", "Private Address",
    "Private City", "private-receipt", "private-currency", "private-token",
  ]) {
    assert.equal(serialized.includes(privateValue), false);
  }
  assert.deepEqual(result.offers.providerOrderOfferIds, ["offer_safe"]);
  assert.deepEqual(result.offers.appliedOfferIds, []);
});

test("provider order must retain the configured native offer association", () => {
  const { order, remote } = fixture("NFC_STANDEE");
  assert.equal(providerOrderAmountMatches(order, { ...remote, offers: [] }), false);
  assert.ok(providerOrderAmountMatches(order, { ...remote, offers: undefined, offer_id: RAZORPAY_AFFORDABILITY_OFFER.offerId }));
});

for (const productId of ["QR_PDF", "NFC_STANDEE"] as const) {
  test(`${productId}: stacked net-price orders accept Razorpay's actual applied-offer subset`, () => {
    const { order, remote, payment } = fixture(productId);
    order.termsVersion = STACKED_AFFORDABILITY_TERMS_VERSION;
    const ids = RAZORPAY_STACKED_AFFORDABILITY_OFFERS.map(offer => offer.offerId);
    remote.offers = [...ids].reverse();
    // Shape observed on a real captured Live payment: all configured offers
    // on the order, but just one applied offer in the expanded payment.
    for (const applied of [[], [ids[2]], ids]) {
      const captured = { ...payment, offers: { count: applied.length, items: applied.map(id => ({ id })) } };
      assert.ok(providerPaymentAmountMatches(order, remote, captured));
      assert.ok(providerPaymentAmountMatches(order, remote, captured), "repeated confirmation stays valid");
      assert.equal(providerPaymentAmountMatches(order, remote, { ...captured, amount: order.amount - 1 }), false);
      assert.equal(providerPaymentAmountMatches(order, remote, { ...captured, amount: order.amount - 20_000 }), false);
      assert.equal(providerPaymentAmountMatches(order, remote, { ...captured, currency: "USD" }), false);
    }
    const singleApplied = { ...payment, offers: { count: 1, items: [{ id: ids[2] }] } };
    assert.equal(providerPaymentAmountMatches(order, { ...remote, offers: [] }, singleApplied), false);
    assert.equal(providerPaymentAmountMatches(order, { ...remote, offers: ids.slice(1) }, singleApplied), false);
    assert.ok(providerPaymentAmountMatches(order, remote, {
      ...singleApplied, offers: { count: 1, items: [{ id: "offer_unapproved" }] },
    }), "an external payment offer ID is acceptable at the exact stored net total");
    assert.equal(providerPaymentAmountMatches(order, remote, {
      ...singleApplied, amount: payment.amount - 100,
      offers: { count: 1, items: [{ id: "offer_unapproved" }] },
    }), false, "external offer metadata cannot justify a changed net amount");
    assert.equal(providerPaymentAmountMatches(order, remote, {
      ...singleApplied, offers: { count: 2, items: [{ id: ids[2] }, { id: ids[2] }] },
    }), false);
    assert.equal(providerPaymentAmountMatches(order, { ...remote, receipt: "wrong-order" }, singleApplied), false);
    assert.equal(providerPaymentAmountMatches(order, { ...remote, amount: remote.amount + 100 }, singleApplied), false);
    assert.equal(providerPaymentAmountMatches(order, { ...remote, shipping_fee: 100 }, singleApplied), false);
  });
}
