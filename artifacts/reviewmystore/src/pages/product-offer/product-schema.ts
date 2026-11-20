import { STANDARD_PRODUCT_LIST, type ProductId } from "@workspace/product-catalog";

/** Descriptions and representative illustrations are also rendered on the public offer page. */
export const PRODUCT_CONTENT = {
  QR_PDF: {
    label: "Standard QR PDF",
    description: "Google Reviews QR PDF file. Print it yourself for customers to scan.",
    image: "/product-offer/qr-pdf-examples/canva-fitzone.webp",
    fragment: "qr-pdf",
  },
  NFC_STANDEE: {
    label: "NFC Standee",
    description: "Table standee for Google Reviews with QR scan and NFC tap.",
    image: "/product-offer/standee-examples/mirchi-masala-1200.webp",
    fragment: "nfc-standee",
  },
} satisfies Record<ProductId, { label: string; description: string; image: string; fragment: string }>;

/**
 * These are distinct digital and physical products, not size/colour variants.
 * Do not infer inventory, ratings, or unconditional payment-provider discounts.
 */
export function productSchemas(siteUrl: string) {
  const pageUrl = new URL("/product-offer", siteUrl).href;
  return STANDARD_PRODUCT_LIST.map((product) => {
    const content = PRODUCT_CONTENT[product.id];
    const url = `${pageUrl}#${content.fragment}`;
    return {
      "@context": "https://schema.org",
      "@type": "Product",
      "@id": url,
      name: product.name,
      description: content.description,
      image: new URL(content.image, siteUrl).href,
      url,
      mainEntityOfPage: pageUrl,
      offers: {
        "@type": "Offer",
        url,
        priceCurrency: "INR",
        price: (product.price / 100).toFixed(2),
      },
    };
  });
}
