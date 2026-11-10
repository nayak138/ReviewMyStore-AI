import { createHash, randomUUID, timingSafeEqual } from "node:crypto";
import { and, count, desc, eq, ilike, isNull, lt, or, sql } from "drizzle-orm";
import {
  db, businessesTable, campaignsTable, productOrdersTable, productEntitlementsTable,
  platformBusinessAuditTable, type ProductOrder,
} from "@workspace/db";
import { CreateProductOrderBody, type ProductOrderInput, type ProductPaymentInput, type ProductFulfilmentInput } from "@workspace/api-zod";
import { normalizeBusinessUrls } from "./businessUrlValidation";
import { PlatformBusinessError, requirePlatformBusinessAccess } from "./platformBusinessAccess";
import { createPlatformBusinessInTransaction } from "./platformBusinessService";
import { PRODUCTS, paymentMode, requireCheckout } from "./productCatalog";
import { razorpayRequest, validSignature, type RazorpayOrder, type RazorpayPayment } from "./razorpayService";

const hash = (value: string) => createHash("sha256").update(value).digest("hex");
const notFound = () => new PlatformBusinessError(404, "ORDER_NOT_FOUND", "Order not found or confirmation access has expired.");

export async function loadProductOrder(id: string) {
  const [order] = await db.select().from(productOrdersTable).where(eq(productOrdersTable.id, id));
  if (!order) throw notFound();
  return order;
}

export async function authorizeGuestOrder(id: string, token: string) {
  const order = await loadProductOrder(id);
  if (!/^[a-f0-9]{64}$/.test(token) ||
      !timingSafeEqual(Buffer.from(order.accessHash, "hex"), Buffer.from(hash(token), "hex")) ||
      Date.now() - order.createdAt.getTime() > 30 * 86400_000) throw notFound();
  return order;
}

async function existingPlace(placeId?: string | null) {
  if (!placeId) return false;
  const rows = await db.select({ id: businessesTable.id }).from(businessesTable)
    .where(and(eq(businessesTable.googlePlaceId, placeId), isNull(businessesTable.deletedAt))).limit(1);
  return rows.length > 0;
}

export async function productOrderStatus(order: ProductOrder) {
  let reviewPath: string | null = null;
  if (order.businessId && order.campaignId && order.provisioningStatus === "READY") {
    const [row] = await db.select({ businessSlug: businessesTable.slug, campaignSlug: campaignsTable.slug })
      .from(businessesTable).innerJoin(campaignsTable, eq(campaignsTable.businessId, businessesTable.id))
      .where(and(eq(businessesTable.id, order.businessId), eq(campaignsTable.id, order.campaignId)));
    if (row) reviewPath = `/review/${row.businessSlug}/${row.campaignSlug}`;
  }
  const message = order.paymentStatus === "PAID"
    ? order.provisioningStatus === "READY"
      ? "Your order has been placed successfully. Our team will contact you shortly for QR Code configuration."
      : "Your payment is confirmed. Our team is setting up your review page. Do not pay again."
    : order.paymentStatus === "AUTHORIZED"
      ? "Your payment is awaiting capture confirmation. Do not pay again. Check the payment status shortly."
      : ["REFUNDED", "REVIEW_REQUIRED"].includes(order.paymentStatus)
        ? "This payment needs team review. Please contact support with your order reference."
        : order.paymentStatus === "FAILED"
          ? "The payment was not completed. Check the payment status before trying again."
          : "Payment has not yet been confirmed. Check the payment status if you have already paid.";
  return {
    id: order.id, productId: order.productId, productName: order.productName, amount: order.amount,
    shippingAmount: order.shippingAmount, currency: order.currency, mode: order.mode,
    paymentStatus: order.paymentStatus, provisioningStatus: order.provisioningStatus,
    fulfilmentStatus: order.fulfilmentStatus, reviewPath, message, createdAt: order.createdAt,
  };
}

async function adminView(order: ProductOrder) {
  return {
    ...await productOrderStatus(order), buyerEmail: order.buyerEmail, paymentEmail: order.paymentEmail,
    businessDetails: order.businessDetails, shipping: order.shipping, businessId: order.businessId,
    campaignId: order.campaignId, razorpayOrderId: order.razorpayOrderId, paymentId: order.paymentId,
    issue: order.issue, fulfilmentNotes: order.fulfilmentNotes, emailStatus: "DEFERRED" as const,
  };
}

export async function createProductOrder(raw: ProductOrderInput) {
  const mode = requireCheckout();
  const input = CreateProductOrderBody.parse(raw);
  const business = normalizeBusinessUrls({
    ...input.business, name: input.business.name.trim(), category: input.business.category.trim(),
    googlePlaceId: input.business.googlePlaceId?.trim() || null,
  });
  if (!business.name || !business.category || !business.phone || !input.acceptedTerms) {
    throw new PlatformBusinessError(400, "INVALID_DETAILS", "Business name, category, phone and agreement to the terms are required.");
  }
  if (input.productId === "NFC_STANDEE" && (!input.shipping ||
      ["recipient", "line1", "city", "state", "phone"].some(k => !String(input.shipping?.[k as keyof typeof input.shipping] ?? "").trim()))) {
    throw new PlatformBusinessError(400, "SHIPPING_REQUIRED", "Enter a separate delivery address in India for the standee.");
  }
  if (input.shipping) {
    // Reuse the business phone validator without accepting an arbitrary string.
    normalizeBusinessUrls({ phone: input.shipping.phone });
  }
  const snapshot = { productId: input.productId, buyerEmail: input.buyerEmail.trim().toLowerCase(), business,
    shipping: input.productId === "NFC_STANDEE" ? input.shipping : null };
  const inputHash = hash(JSON.stringify(snapshot));
  const [prior] = await db.select().from(productOrdersTable).where(eq(productOrdersTable.requestId, input.requestId));
  let order: ProductOrder;
  if (prior) {
    order = await authorizeGuestOrder(prior.id, input.accessToken);
    if (order.inputHash !== inputHash || order.mode !== mode) {
      throw new PlatformBusinessError(409, "ORDER_INPUT_CHANGED", "This checkout already has saved details. Resume it or start a new order explicitly.");
    }
  } else {
    if (await existingPlace(business.googlePlaceId)) {
      throw new PlatformBusinessError(409, "BUSINESS_REQUIRES_REVIEW", "This business needs a team check before purchase. Please request a call.");
    }
    const product = PRODUCTS[input.productId];
    const inserted = await db.insert(productOrdersTable).values({
      id: randomUUID(), requestId: input.requestId, accessHash: hash(input.accessToken), inputHash,
      productId: product.id, productName: product.name, amount: product.total, shippingAmount: product.shipping,
      mode, buyerEmail: snapshot.buyerEmail, businessDetails: business, shipping: snapshot.shipping,
      termsVersion: "qr-offer-2026-11-india-7-10-days-no-email",
    }).onConflictDoNothing().returning();
    if (!inserted[0]) return createProductOrder(input);
    order = inserted[0];
  }
  order = await ensureRazorpayOrder(order);
  return { order: await productOrderStatus(order), keyId: process.env.RAZORPAY_KEY_ID!, razorpayOrderId: order.razorpayOrderId! };
}

async function ensureRazorpayOrder(order: ProductOrder) {
  if (order.razorpayOrderId) return order;
  if (order.mode !== paymentMode()) throw new PlatformBusinessError(409, "PAYMENT_MODE_CHANGED", "This order belongs to a different payment mode. Contact the team.");
  const lease = new Date(Date.now() + 60000);
  const claimed = await db.update(productOrdersTable).set({ leaseUntil: lease })
    .where(and(eq(productOrdersTable.id, order.id), isNull(productOrdersTable.razorpayOrderId),
      or(isNull(productOrdersTable.leaseUntil), lt(productOrdersTable.leaseUntil, new Date())))).returning();
  if (!claimed.length) throw new PlatformBusinessError(409, "ORDER_PREPARING", "Your order is being prepared. Retry this same order shortly.");
  try {
    // Receipt is unique at Razorpay as well as locally. Recover a provider order
    // after a timeout/crash instead of creating a new chargeable order.
    const existing = await razorpayRequest<{ items: RazorpayOrder[] }>(`orders?receipt=${encodeURIComponent(order.id)}&count=100`);
    const remote = existing.items.find(item => item.receipt === order.id) ??
      await razorpayRequest<RazorpayOrder>("orders", {
        amount: order.amount, currency: order.currency, receipt: order.id, partial_payment: false,
        notes: { product: order.productId, local_order: order.id },
      });
    if (!/^order_[A-Za-z0-9]+$/.test(remote.id) || remote.amount !== order.amount || remote.currency !== order.currency || remote.receipt !== order.id) {
      throw new PlatformBusinessError(502, "PAYMENT_ORDER_MISMATCH", "The payment order could not be confirmed. Contact the team.");
    }
    const [saved] = await db.update(productOrdersTable).set({ razorpayOrderId: remote.id, leaseUntil: null, issue: null, updatedAt: new Date() })
      .where(eq(productOrdersTable.id, order.id)).returning();
    return saved;
  } catch (error) {
    await db.update(productOrdersTable).set({ leaseUntil: null, issue: "PAYMENT_ORDER_SETUP_PENDING", updatedAt: new Date() })
      .where(eq(productOrdersTable.id, order.id));
    throw error;
  }
}

/** Never trust checkout's success callback or the webhook's snapshot alone. */
export async function applyVerifiedPayment(orderId: string, paymentId: string, disputed = false) {
  const order = await loadProductOrder(orderId);
  if (order.mode !== paymentMode()) throw new PlatformBusinessError(503, "PAYMENT_MODE_CHANGED", "Payment configuration has changed. Team review is required.");
  if (!/^pay_[A-Za-z0-9]+$/.test(paymentId)) throw new PlatformBusinessError(400, "INVALID_PAYMENT", "Invalid payment reference.");
  const payment = await razorpayRequest<RazorpayPayment>(`payments/${paymentId}`);
  if (payment.id !== paymentId || payment.order_id !== order.razorpayOrderId ||
      payment.amount !== order.amount || payment.currency !== order.currency) {
    throw new PlatformBusinessError(400, "PAYMENT_MISMATCH", "Payment details do not match this order.");
  }
  await db.transaction(async tx => {
    const [current] = await tx.select().from(productOrdersTable).where(eq(productOrdersTable.id, orderId)).for("update");
    if (current.paymentId && current.paymentId !== paymentId && ["PAID", "REFUNDED", "REVIEW_REQUIRED"].includes(current.paymentStatus)) return;
    const reversed = payment.status === "refunded" || Number(payment.amount_refunded) > 0;
    const captured = payment.status === "captured" && payment.captured === true;
    const protectedStatus = ["REFUNDED", "REVIEW_REQUIRED"].includes(current.paymentStatus);
    const status = disputed ? "REVIEW_REQUIRED" : reversed ? "REFUNDED"
      : protectedStatus ? current.paymentStatus : captured ? "PAID"
        : current.paymentStatus === "PAID" ? "PAID"
          : payment.status === "authorized" ? "AUTHORIZED"
            : payment.status === "failed" ? "FAILED" : current.paymentStatus;
    await tx.update(productOrdersTable).set({
      paymentStatus: status,
      // A failed attempt must not prevent a subsequent successful attempt on
      // the same Razorpay order from being settled.
      paymentId: captured || reversed || disputed ? payment.id : current.paymentId,
      paymentEmail: typeof payment.email === "string" ? payment.email.slice(0, 254) : current.paymentEmail,
      issue: reversed || disputed ? "PAYMENT_REVERSAL_REQUIRES_REVIEW" : current.issue,
      updatedAt: new Date(),
    }).where(eq(productOrdersTable.id, orderId));
  });
  if ((await loadProductOrder(orderId)).paymentStatus === "PAID") await provisionProductOrder(orderId);
  return loadProductOrder(orderId);
}

export async function provisionProductOrder(id: string, allowSeparateBusiness = false, actorId: string | null = null) {
  try {
    await db.transaction(async tx => {
      const [order] = await tx.select().from(productOrdersTable).where(eq(productOrdersTable.id, id)).for("update");
      if (!order || order.paymentStatus !== "PAID" || order.provisioningStatus === "READY") return;
      await tx.execute(sql`SELECT pg_advisory_xact_lock(5301801)`);
      const details = CreateProductOrderBody.shape.business.parse(order.businessDetails);
      if (!allowSeparateBusiness && details.googlePlaceId) {
        const matches = await tx.select({ id: businessesTable.id }).from(businessesTable)
          .where(and(eq(businessesTable.googlePlaceId, details.googlePlaceId), isNull(businessesTable.deletedAt))).limit(1);
        if (matches.length) throw new PlatformBusinessError(409, "DUPLICATE_GOOGLE_PLACE", "A matching business needs team review.");
      }
      const result = await createPlatformBusinessInTransaction(tx, {
        requestId: order.id, business: details,
        campaign: { name: "Share your experience", status: "ACTIVE", description: null, keywords: [] },
      }, actorId, allowSeparateBusiness);
      await tx.insert(productEntitlementsTable).values({ businessId: result.business.id, orderId: id, mode: order.mode });
      await tx.update(productOrdersTable).set({
        businessId: result.business.id, campaignId: result.campaign.id, provisioningStatus: "READY",
        issue: null, updatedAt: new Date(),
      }).where(eq(productOrdersTable.id, id));
      await tx.insert(platformBusinessAuditTable).values({ actorUserId: actorId, action: "PAID_ORDER_PROVISIONED", targetId: id });
    });
  } catch (error) {
    // Payment is already committed. Keep the paid order visible/recoverable,
    // and never ask a buyer to purchase again after a provisioning failure.
    await db.update(productOrdersTable).set({
      provisioningStatus: "NEEDS_REVIEW",
      issue: error instanceof PlatformBusinessError ? error.code : "PROVISIONING_RETRY_REQUIRED",
      updatedAt: new Date(),
    }).where(and(eq(productOrdersTable.id, id), eq(productOrdersTable.paymentStatus, "PAID"),
      sql`${productOrdersTable.provisioningStatus} <> 'READY'`));
  }
}

export async function verifyProductPayment(id: string, input: ProductPaymentInput) {
  const order = await authorizeGuestOrder(id, input.accessToken);
  if (input.razorpayOrderId !== order.razorpayOrderId ||
      !validSignature(`${order.razorpayOrderId}|${input.razorpayPaymentId}`, input.razorpaySignature, process.env.RAZORPAY_KEY_SECRET ?? "")) {
    throw new PlatformBusinessError(400, "INVALID_PAYMENT_SIGNATURE", "The payment signature could not be verified. Check the payment status rather than paying again.");
  }
  return productOrderStatus(await applyVerifiedPayment(id, input.razorpayPaymentId));
}

export async function reconcileProductOrder(id: string) {
  let order = await loadProductOrder(id);
  if (!order.razorpayOrderId) order = await ensureRazorpayOrder(order);
  if (order.mode !== paymentMode()) throw new PlatformBusinessError(503, "PAYMENT_MODE_CHANGED", "This order needs team review after a payment configuration change.");
  if (order.paymentId) return applyVerifiedPayment(id, order.paymentId);
  const remote = await razorpayRequest<{ items: RazorpayPayment[] }>(`orders/${order.razorpayOrderId}/payments`);
  const sorted = [...remote.items].sort((a, b) =>
    (["captured", "refunded"].includes(b.status) ? 2 : b.status === "authorized" ? 1 : 0) -
    (["captured", "refunded"].includes(a.status) ? 2 : a.status === "authorized" ? 1 : 0));
  return sorted[0] ? applyVerifiedPayment(id, sorted[0].id) : order;
}

export async function listProductOrders(actorId: string, page = 1, search = "") {
  await requirePlatformBusinessAccess(actorId);
  const escaped = `%${search.trim().replace(/[\\%_]/g, "\\$&")}%`;
  const where = search.trim() ? or(ilike(productOrdersTable.id, escaped), ilike(productOrdersTable.buyerEmail, escaped),
    sql`${productOrdersTable.businessDetails}->>'name' ILIKE ${escaped}`) : undefined;
  const [total] = await db.select({ value: count() }).from(productOrdersTable).where(where);
  const rows = await db.select().from(productOrdersTable).where(where).orderBy(desc(productOrdersTable.createdAt))
    .limit(20).offset((page - 1) * 20);
  return { orders: await Promise.all(rows.map(adminView)), total: total.value, pageSize: 20 };
}

export async function updateProductFulfilment(actorId: string, id: string, input: ProductFulfilmentInput) {
  await requirePlatformBusinessAccess(actorId);
  return db.transaction(async tx => {
    const [order] = await tx.select().from(productOrdersTable).where(eq(productOrdersTable.id, id)).for("update");
    if (!order) throw notFound();
    if (order.paymentStatus !== "PAID" || order.provisioningStatus !== "READY") {
      throw new PlatformBusinessError(409, "ORDER_NOT_READY", "Only verified, configured paid orders can enter fulfilment.");
    }
    if (input.fulfilmentStatus === "SHIPPED" && order.productId !== "NFC_STANDEE") {
      throw new PlatformBusinessError(400, "PDF_NOT_SHIPPABLE", "PDF orders do not have physical shipping.");
    }
    const [saved] = await tx.update(productOrdersTable).set({ ...input, updatedAt: new Date() })
      .where(eq(productOrdersTable.id, id)).returning();
    await tx.insert(platformBusinessAuditTable).values({ actorUserId: actorId, action: "ORDER_FULFILMENT_UPDATED", targetId: id });
    return adminView(saved);
  });
}

export async function retryProductOrder(actorId: string, id: string, allowSeparateBusiness = false) {
  await requirePlatformBusinessAccess(actorId, allowSeparateBusiness);
  await reconcileProductOrder(id);
  await provisionProductOrder(id, allowSeparateBusiness, actorId);
  await db.insert(platformBusinessAuditTable).values({
    actorUserId: actorId, action: allowSeparateBusiness ? "ORDER_SEPARATE_BUSINESS_APPROVED" : "ORDER_RETRIED", targetId: id,
  });
  return adminView(await loadProductOrder(id));
}
