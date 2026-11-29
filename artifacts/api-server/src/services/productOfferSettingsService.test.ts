import assert from "node:assert/strict";
import { test } from "node:test";
import {
  getProductOfferSettings,
  updateProductOfferSettings,
} from "./productOfferSettingsService";

test("flash-sale deadline persists across reads and can be cleared", async () => {
  const original = await getProductOfferSettings();
  try {
    const deadline = new Date("2030-04-05T06:07:00.000Z");
    const saved = await updateProductOfferSettings(deadline);
    assert.equal(saved.flashSaleEndsAt, deadline.toISOString());

    const reloaded = await getProductOfferSettings();
    assert.equal(reloaded.flashSaleEndsAt, deadline.toISOString());
    assert.ok(reloaded.updatedAt);

    const cleared = await updateProductOfferSettings(null);
    assert.equal(cleared.flashSaleEndsAt, null);
    assert.equal((await getProductOfferSettings()).flashSaleEndsAt, null);
  } finally {
    await updateProductOfferSettings(
      original.flashSaleEndsAt ? new Date(original.flashSaleEndsAt) : null,
    );
  }
});
