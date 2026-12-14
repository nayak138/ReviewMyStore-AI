/** Public catalog only: no credentials, payment-mode rules, or legacy order prices. Amounts are paise. */
export const STANDARD_PRODUCTS = {
  QR_PDF: {
    id: "QR_PDF",
    name: "5-STAR.AI Standard Google Reviews QR PDF",
    price: 99_900,
    shipping: 0,
    total: 99_900,
  },
  NFC_STANDEE: {
    id: "NFC_STANDEE",
    name: "5-STAR.AI Google Reviews QR Code NFC Standee",
    price: 149_900,
    shipping: 0,
    total: 149_900,
  },
} as const;

export type ProductId = keyof typeof STANDARD_PRODUCTS;
export const STANDARD_PRODUCT_LIST = Object.values(STANDARD_PRODUCTS);

export * from "./review-keyword-presets.ts";
