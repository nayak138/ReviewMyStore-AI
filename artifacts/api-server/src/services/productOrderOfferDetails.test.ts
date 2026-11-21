import assert from "node:assert/strict";
import { test } from "node:test";
import { resolveOrderOfferDetails } from "./productOrderOfferDetails";

const order = { id: "order_fixture", amount: 79900, currency: "INR", receipt: "receipt", status: "created" };

test("missing offer information is resolved from the same provider order", async () => {
  let calls = 0;
  const detail = await resolveOrderOfferDetails(order, "offer_fixture", async id => {
    calls++;
    assert.equal(id, order.id);
    return { ...order, offers: ["offer_fixture"] };
  });
  assert.equal(calls, 1);
  assert.deepEqual(detail.offers, ["offer_fixture"]);
});

test("confirmed offers and orders without offers do not need another request", async () => {
  const unexpected = async () => { throw new Error("Unexpected provider request"); };
  assert.equal(await resolveOrderOfferDetails(order, null, unexpected), order);
  const confirmed = { ...order, offer_id: "offer_fixture" };
  assert.equal(await resolveOrderOfferDetails(confirmed, "offer_fixture", unexpected), confirmed);
});

test("missing or wrong offers remain missing or wrong for the caller to reject", async () => {
  for (const offers of [undefined, [], ["offer_other"]]) {
    const detail = { ...order, offers };
    assert.equal(await resolveOrderOfferDetails(order, "offer_fixture", async () => detail), detail);
  }
});

test("details are not merged with stale values and a different order is rejected", async () => {
  const changed = { ...order, amount: 1, currency: "USD", receipt: "different" };
  assert.equal(await resolveOrderOfferDetails(order, "offer_fixture", async () => changed), changed);
  await assert.rejects(resolveOrderOfferDetails(order, "offer_fixture", async () => ({ ...order, id: "order_other" })), /could not be confirmed/);
  await assert.rejects(resolveOrderOfferDetails(order, "offer_fixture", async () => { throw new Error("Unavailable"); }), /Unavailable/);
});
