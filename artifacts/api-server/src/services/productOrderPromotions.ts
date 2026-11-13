import { eq } from "drizzle-orm";
import { db, productOrdersTable } from "@workspace/db";
import { paymentMode } from "./productCatalog";
import { isSave200Order, originalOrderTotal, productPromotionEnabled, SAVE200 } from "./productOfferPricing";

type ProductId = "QR_PDF" | "NFC_STANDEE";

type PromotionOrder = {
  productId: ProductId;
  amount: number;
  shippingAmount: number;
  termsVersion: string;
  mode: "TEST" | "LIVE";
  paymentStatus: string;
  personalDataScrubbedAt: Date | null;
};

async function eligibleOrder(orderId: string): Promise<PromotionOrder | null> {
  if (!productPromotionEnabled()) return null;
  const [order] = await db.select({
    productId: productOrdersTable.productId,
    amount: productOrdersTable.amount,
    shippingAmount: productOrdersTable.shippingAmount,
    termsVersion: productOrdersTable.termsVersion,
    mode: productOrdersTable.mode,
    paymentStatus: productOrdersTable.paymentStatus,
    personalDataScrubbedAt: productOrdersTable.personalDataScrubbedAt,
  }).from(productOrdersTable).where(eq(productOrdersTable.id, orderId)).limit(1);
  if (!order ||
      order.productId !== "NFC_STANDEE" ||
      !isSave200Order(order) ||
      order.mode !== paymentMode() ||
      !["PENDING", "FAILED"].includes(order.paymentStatus) ||
      order.personalDataScrubbedAt ||
      originalOrderTotal(order) - order.shippingAmount <= SAVE200.discountAmount) {
    return null;
  }
  return order as PromotionOrder;
}

export async function listProductOrderPromotions(orderId: string) {
  const order = await eligibleOrder(orderId);
  return {
    promotions: order ? [{
      code: SAVE200.code,
      summary: "Flat ₹200 off",
      description: "Save ₹200 on this product order with SAVE200. Valid through 15 January 2027.",
    }] : [],
  };
}

export async function applyProductOrderPromotion(orderId: string, code: string) {
  const order = code.trim().toUpperCase() === SAVE200.code
    ? await eligibleOrder(orderId)
    : null;
  if (!order) {
    return {
      failure_code: "INVALID_COUPON",
      failure_reason: "This coupon is invalid, expired, or unavailable for this order.",
    };
  }
  return {
    promotion: {
      reference_id: SAVE200.referenceId,
      type: "coupon" as const,
      code: SAVE200.code,
      value: SAVE200.discountAmount,
      value_type: "fixed_amount" as const,
      description: "Flat ₹200 off. Valid through 15 January 2027.",
    },
  };
}
