import { eq } from "drizzle-orm";
import { db, productOrdersTable } from "@workspace/db";
import { paymentMode } from "./productCatalog";
import { getProductPrice, isLegacyCouponOrder, isMagicCheckoutOrder, type ProductId } from "./productOfferPricing";

export type MagicShippingRequest = {
  order_id: string;
  razorpay_order_id: string;
  contact: string;
  email?: string;
  addresses: Array<{
    id: string;
    zipcode: string;
    country: string;
    state_code?: string;
  }>;
};

function unavailableMethod() {
  return [{
    id: "unavailable",
    description: "Delivery is unavailable for this address.",
    name: "Unavailable",
    serviceable: false,
    shipping_fee: 0,
    cod: false,
    cod_fee: 0,
  }];
}

export async function getProductOrderShippingInfo(input: MagicShippingRequest) {
  const [order] = await db.select({
    productId: productOrdersTable.productId,
    termsVersion: productOrdersTable.termsVersion,
    mode: productOrdersTable.mode,
    paymentStatus: productOrdersTable.paymentStatus,
    razorpayOrderId: productOrdersTable.razorpayOrderId,
  }).from(productOrdersTable).where(eq(productOrdersTable.id, input.order_id)).limit(1);

  const remoteId = input.razorpay_order_id.replace(/^order_/, "");
  const savedRemoteId = order?.razorpayOrderId?.replace(/^order_/, "");
  const eligible = !!order &&
    isMagicCheckoutOrder(order as { productId: ProductId; termsVersion: string }) &&
    order.mode === paymentMode() &&
    ["PENDING", "FAILED"].includes(order.paymentStatus) &&
    remoteId === savedRemoteId;

  return {
    addresses: input.addresses.map((address) => {
      const country = address.country.toUpperCase();
      const postalCode = address.zipcode.trim();
      const serviceable = eligible && country === "IN" && /^[1-9][0-9]{5}$/.test(postalCode);
      const shipping = eligible
        ? getProductPrice(order!.productId as ProductId, isLegacyCouponOrder(order!)).shipping
        : 0;
      return {
        id: address.id,
        zipcode: postalCode,
        ...(address.state_code ? { state_code: address.state_code } : {}),
        country,
        shipping_methods: serviceable ? [{
          id: order!.productId === "NFC_STANDEE" ? "india-standard" : "digital-no-shipping",
          description: order!.productId === "NFC_STANDEE" ? "₹100 standard shipping" : "No shipping charge",
          name: order!.productId === "NFC_STANDEE" ? "India delivery (7–10 days)" : "Digital product",
          serviceable: true,
          shipping_fee: shipping,
          cod: false,
          cod_fee: 0,
        }] : unavailableMethod(),
      };
    }),
  };
}
