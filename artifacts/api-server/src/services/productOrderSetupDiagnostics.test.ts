import assert from "node:assert/strict";
import { test } from "node:test";
import { productOrderSetupChecks } from "./productOrderSetupDiagnostics";

const expected = { amount: 79900, currency: "INR", receipt: "local-fixture-order", offerId: "offer_fixture" };
const remote = {
  id: "order_fixture", amount: 79900, currency: "INR", receipt: expected.receipt, offers: ["offer_fixture"],
};

test("diagnostics identify the exact order field that failed validation", () => {
  const matches = productOrderSetupChecks(remote, expected);
  assert.deepEqual(matches, {
    providerOrderIdValid: true, amountMatches: true, currencyMatches: true, receiptMatches: true,
    offerRequired: true, offerInList: true, offerInSingleField: false,
  });
  for (const [field, value, check] of [
    ["id", "invalid", "providerOrderIdValid"],
    ["amount", 99900, "amountMatches"],
    ["currency", "USD", "currencyMatches"],
    ["receipt", "different", "receiptMatches"],
  ] as const) {
    const result = productOrderSetupChecks({ ...remote, [field]: value }, expected);
    assert.equal(result[check], false);
    for (const name of ["providerOrderIdValid", "amountMatches", "currencyMatches", "receiptMatches"] as const) {
      if (name !== check) assert.equal(result[name], true);
    }
  }
});

test("diagnostics distinguish absent offers, alternate offer fields, and orders without an offer", () => {
  const absent = productOrderSetupChecks({ ...remote, offers: undefined }, expected);
  assert.equal(absent.offerRequired, true);
  assert.equal(absent.offerInList, false);
  assert.equal(absent.offerInSingleField, false);
  assert.equal(productOrderSetupChecks({ ...remote, offers: ["offer_other"] }, expected).offerInList, false);
  assert.equal(productOrderSetupChecks({ ...remote, offers: undefined, offer_id: "offer_fixture" }, expected).offerInSingleField, true);
  assert.equal(productOrderSetupChecks(remote, { ...expected, offerId: null }).offerRequired, false);
});

test("diagnostics never return customer data, identifiers, secrets, or raw provider values", () => {
  const hostilePayload = {
    ...remote, receipt: "private-receipt", currency: "unexpected-private-value",
    offers: ["private-provider-value"], notes: { accessToken: "private-token" },
    customer_details: { email: "private@example.com", contact: "private-phone" },
  };
  const result = productOrderSetupChecks(hostilePayload, expected);
  assert.ok(Object.values(result).every((value) => typeof value === "boolean"));
  assert.deepEqual(Object.keys(result).sort(), [
    "amountMatches", "currencyMatches", "offerInList", "offerInSingleField",
    "offerRequired", "providerOrderIdValid", "receiptMatches",
  ]);
  assert.doesNotMatch(JSON.stringify(result), /private|79900|order_fixture|offer_fixture/);
});
