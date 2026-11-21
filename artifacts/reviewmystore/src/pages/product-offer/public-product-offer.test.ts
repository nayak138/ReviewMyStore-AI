import { afterEach, describe, expect, it, vi } from "vitest";
import { loadPublicProductOffer } from "./public-product-offer";

afterEach(() => vi.unstubAllGlobals());

describe("public product catalog loader", () => {
  it("fetches the same-origin public offer without importing checkout providers", async () => {
    const payload = {
      products: [],
      currency: "INR",
      checkoutEnabled: false,
      mode: "UNAVAILABLE",
      message: "Purchases are not open yet.",
      shippingArea: "India",
      deliveryEstimate: "7–10 days",
    };
    const fetchMock = vi.fn().mockResolvedValue(
      new Response(JSON.stringify(payload), {
        status: 200,
        headers: { "content-type": "application/json" },
      }),
    );
    vi.stubGlobal("fetch", fetchMock);

    const controller = new AbortController();
    await expect(loadPublicProductOffer(controller.signal)).resolves.toEqual(payload);

    expect(fetchMock).toHaveBeenCalledOnce();
    expect(fetchMock).toHaveBeenCalledWith(
      `${import.meta.env.BASE_URL}api/v1/product-offer`,
      {
        method: "GET",
        credentials: "same-origin",
        headers: { accept: "application/json" },
        signal: controller.signal,
      },
    );
  });

  it("fails explicitly when the catalog endpoint is unavailable", async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      new Response("private diagnostic content", { status: 503 }),
    );
    vi.stubGlobal("fetch", fetchMock);

    await expect(loadPublicProductOffer()).rejects.toThrow(
      "Product offer request failed (503).",
    );
    expect(fetchMock).toHaveBeenCalledOnce();
  });
});
