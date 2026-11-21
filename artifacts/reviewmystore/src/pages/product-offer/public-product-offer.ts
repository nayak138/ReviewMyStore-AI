import type { ProductOffer } from "@workspace/api-client-react";

const PRODUCT_OFFER_ENDPOINT = `${import.meta.env.BASE_URL}api/v1/product-offer`;

/**
 * Read the public catalog without loading the checkout query/client bundle.
 * The full checkout island receives this response as initial query data later.
 */
export async function loadPublicProductOffer(
  signal?: AbortSignal,
): Promise<ProductOffer> {
  const response = await fetch(PRODUCT_OFFER_ENDPOINT, {
    method: "GET",
    credentials: "same-origin",
    headers: { accept: "application/json" },
    signal,
  });
  if (!response.ok) {
    throw new Error(`Product offer request failed (${response.status}).`);
  }
  return response.json() as Promise<ProductOffer>;
}
