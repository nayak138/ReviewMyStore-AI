import { describe, expect, it } from "vitest";
import { STANDARD_PRODUCT_LIST } from "@workspace/product-catalog";
import { FALLBACK_PRODUCTS } from "./offer-model";
import { PRODUCT_CONTENT, productSchemas } from "./product-schema";

describe("public product structured data", () => {
  it("uses the maintained checkout catalog for initial visible prices", () => {
    expect(FALLBACK_PRODUCTS).toBe(STANDARD_PRODUCT_LIST);
  });

  it("describes two distinct products with canonical images and INR offers", () => {
    const schemas = productSchemas("https://catalog.example");
    expect(schemas).toHaveLength(STANDARD_PRODUCT_LIST.length);
    for (const [index, product] of STANDARD_PRODUCT_LIST.entries()) {
      const schema = schemas[index];
      const content = PRODUCT_CONTENT[product.id];
      expect(schema).toMatchObject({
        "@type": "Product",
        name: product.name,
        description: content.description,
        image: `https://catalog.example${content.image}`,
        url: `https://catalog.example/product-offer#${content.fragment}`,
        offers: {
          "@type": "Offer",
          priceCurrency: "INR",
          price: (product.price / 100).toFixed(2),
        },
      });
      expect(schema.offers.url).toBe(schema.url);
      expect(schema).not.toHaveProperty("aggregateRating");
      expect(schema).not.toHaveProperty("review");
      expect(schema.offers).not.toHaveProperty("availability");
      expect(schema.offers).not.toHaveProperty("priceValidUntil");
    }
    expect(new Set(schemas.map((schema) => schema["@id"])).size).toBe(schemas.length);
  });
});
