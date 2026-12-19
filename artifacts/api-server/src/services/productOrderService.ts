import { createHash, createHmac, randomBytes, randomInt, randomUUID, timingSafeEqual } from "node:crypto";
import { and, count, desc, eq, gt, gte, ilike, inArray, isNotNull, isNull, lt, lte, notInArray, or, sql } from "drizzle-orm";
import {
  db, businessesTable, campaignsTable, productOrdersTable, productEntitlementsTable,
  productOrderRecoveryChallengesTable, productOrderRecoveryChallengeOrdersTable, productOrderRecoveryGrantsTable,
  platformBusinessAuditTable, productPaymentValidationAlertsTable, redirectLinksTable, type ProductOrder,
} from "@workspace/db";
import { CreateProductOrderBody, type ProductCheckout, type ProductOrderInput, type ProductPaymentInput, type ProductFulfilmentInput } from "@workspace/api-zod";
import {
  cleanAutofillText,
  normalizeBusinessUrls,
  normalizeCheckoutPhoneNumber,
  normalizeCheckoutWhatsappNumber,
} from "./businessUrlValidation";
import { PlatformBusinessError, requirePlatformBusinessAccess } from "./platformBusinessAccess";
import { createPlatformBusinessInTransaction } from "./platformBusinessService";
import { getPlaceDetails } from "./googleBusinessService";
import { paymentMode, productOffer, requireCheckout } from "./productCatalog";
import { validateReviewKeywordSelection } from "@workspace/product-catalog";
import {
  SINGLE_AFFORDABILITY_TERMS_VERSION, getProductPrice, isLegacyCouponOrder, isMagicCheckoutOrder,
  originalOrderTotal, isAlreadyDiscountedAffordabilityOrder, MAGIC_CHECKOUT_TERMS_VERSION, TEST_AFFORDABILITY_TERMS_VERSION,
  getRazorpayAffordabilityOffer, getRazorpayAffordabilityOfferId, isRazorpayAffordabilityOrder,
} from "./productOfferPricing";
import {
  providerOrderAmountMatches, providerPaymentAmountMatches, providerPaymentValidationChecks,
} from "./productPaymentAmounts";
import { productOrderSetupChecks } from "./productOrderSetupDiagnostics";
import { getRazorpayCredentials } from "./razorpayConfig";
import { razorpayRequest, validSignature, type RazorpayOrder, type RazorpayPayment } from "./razorpayService";
import { getProductOrderOrigin } from "../lib/publicAppOrigin";
import {
  sendProductOrderConfirmationEmail,
  sendProductOrderRecoveryCode,
  type ProductOrderEmailSender,
} from "./productOrderEmailService";
import { normalizeProductOrderEmail, sanitizeProductOrderEmailInput } from "./productOrderEmailAddress";
import { ensureCampaignQrLinkInTransaction, redirectPathForCode } from "./redirectService";
import {
  sendCapturedPaymentValidationAlert,
  type CapturedPaymentValidationCode,
} from "./notificationService";
import { logger } from "../lib/logger";

const hash = (value: string) => createHash("sha256").update(value).digest("hex");
const notFound = () => new PlatformBusinessError(404, "ORDER_NOT_FOUND", "Order not found or confirmation access has expired.");
const DAY_MS = 24 * 60 * 60 * 1000;
const STANDEE_IMAGE = "product-offer/mirchi-masala.webp?inline=true";
export const ABANDONED_PRODUCT_ORDER_RETENTION_DAYS = 30;
export const ABANDONED_PRODUCT_ORDER_CLEANUP_BATCH_SIZE = 20;
export const PRODUCT_PAYMENT_RECONCILIATION_BATCH_SIZE = 20;
export const PRODUCT_PAYMENT_RECONCILIATION_INTERVAL_MS = 5 * 60 * 1000;
export const PRODUCT_PAYMENT_RECONCILIATION_MIN_AGE_MS = 5 * 60 * 1000;
export const PRODUCT_PAYMENT_RECONCILIATION_RETRY_MS = 15 * 60 * 1000;
export const CAPTURED_PAYMENT_ALERTS_PER_HOUR = 5;
export const PRODUCT_ORDER_RECOVERY_CHALLENGE_TTL_MS = 10 * 60 * 1000;
export const PRODUCT_ORDER_RECOVERY_GRANT_TTL_MS = 20 * 60 * 1000;
export const PRODUCT_ORDER_RECOVERY_EMAIL_WINDOW_MS = 60 * 60 * 1000;
export const PRODUCT_ORDER_RECOVERY_MAX_EMAIL_CHALLENGES = 3;
export const PRODUCT_ORDER_RECOVERY_MAX_CODE_ATTEMPTS = 5;
export const PRODUCT_ORDER_RECOVERY_MAX_ORDERS = 10;

const CAPTURED_PAYMENT_ALERT_WINDOW_MS = 60 * 60 * 1000;
const CAPTURED_PAYMENT_ALERT_RETRY_MS = CAPTURED_PAYMENT_ALERT_WINDOW_MS;
const PRODUCT_ORDER_RECOVERY_RETENTION_MS = 30 * DAY_MS;

function recoveryDigest(purpose: string, value: string): string {
  const secret = process.env.SESSION_SECRET?.trim();
  if (!secret) {
    throw new PlatformBusinessError(503, "ORDER_RECOVERY_UNAVAILABLE", "Order recovery is temporarily unavailable.");
  }
  return createHmac("sha256", secret).update(`${purpose}\0${value}`).digest("hex");
}

function constantTimeHexEqual(left: string, right: string): boolean {
  if (!/^[a-f0-9]{64}$/.test(left) || !/^[a-f0-9]{64}$/.test(right)) return false;
  return timingSafeEqual(Buffer.from(left, "hex"), Buffer.from(right, "hex"));
}

function eligibleRecoveryOrderBaseQuery(now: Date) {
  return and(
    isNull(productOrdersTable.personalDataScrubbedAt),
    isNull(productOrdersTable.providerAuthorizationExpiredAt),
    isNull(productOrdersTable.paymentId),
    or(isNull(productOrdersTable.issue), eq(productOrdersTable.issue, "PAYMENT_ORDER_SETUP_PENDING")),
    gte(productOrdersTable.createdAt, new Date(now.getTime() - PRODUCT_ORDER_RECOVERY_RETENTION_MS)),
    inArray(productOrdersTable.paymentStatus, ["PENDING", "FAILED"]),
  );
}

function eligibleRecoveryOrderQuery(email: string, now: Date) {
  return and(
    or(eq(productOrdersTable.buyerEmail, email), eq(productOrdersTable.paymentEmail, email)),
    eligibleRecoveryOrderBaseQuery(now),
  );
}

function orderMatchesRecoveryEmailHash(order: ProductOrder, emailHash: string): boolean {
  return [order.buyerEmail, order.paymentEmail].some(candidate => {
    const email = normalizeProductOrderEmail(candidate);
    return !!email && constantTimeHexEqual(
      recoveryDigest("product-order-recovery-email", email),
      emailHash,
    );
  });
}

/**
 * Create a generic, short-lived email challenge. For addresses without an
 * eligible order, a dummy challenge is saved so the public response stays
 * indistinguishable from a real request.
 */
export async function requestProductOrderRecovery(
  emailInput: string,
  sendCode: (email: string, code: string) => Promise<void> = (email, code) => sendProductOrderRecoveryCode(email, code),
): Promise<{ challengeId: string; message: string }> {
  const email = normalizeProductOrderEmail(emailInput);
  if (!email) {
    throw new PlatformBusinessError(400, "INVALID_RECOVERY_EMAIL", "Enter a valid email address.");
  }
  const now = new Date();
  const challengeId = randomUUID();
  const code = randomInt(0, 1_000_000).toString().padStart(6, "0");
  const emailHash = recoveryDigest("product-order-recovery-email", email);
  const codeHash = recoveryDigest("product-order-recovery-code", `${challengeId}:${code}`);

  const shouldSend = await db.transaction(async tx => {
    await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtextextended(${emailHash}, 0))`);
    const staleChallenges = await tx.select({ id: productOrderRecoveryChallengesTable.id })
      .from(productOrderRecoveryChallengesTable)
      .where(lt(
        productOrderRecoveryChallengesTable.expiresAt,
        new Date(now.getTime() - PRODUCT_ORDER_RECOVERY_EMAIL_WINDOW_MS),
      ))
      .limit(100);
    if (staleChallenges.length) {
      await tx.delete(productOrderRecoveryChallengesTable)
        .where(inArray(productOrderRecoveryChallengesTable.id, staleChallenges.map(row => row.id)));
    }
    const staleGrants = await tx.select({ id: productOrderRecoveryGrantsTable.id })
      .from(productOrderRecoveryGrantsTable)
      .where(lt(productOrderRecoveryGrantsTable.expiresAt, now))
      .limit(100);
    if (staleGrants.length) {
      await tx.delete(productOrderRecoveryGrantsTable)
        .where(inArray(productOrderRecoveryGrantsTable.id, staleGrants.map(row => row.id)));
    }
    const [recent] = await tx.select({ value: count() })
      .from(productOrderRecoveryChallengesTable)
      .where(and(
        eq(productOrderRecoveryChallengesTable.emailHash, emailHash),
        gte(productOrderRecoveryChallengesTable.createdAt, new Date(now.getTime() - PRODUCT_ORDER_RECOVERY_EMAIL_WINDOW_MS)),
      ));
    if (recent.value >= PRODUCT_ORDER_RECOVERY_MAX_EMAIL_CHALLENGES) return false;

    const eligible = await tx.select({ id: productOrdersTable.id })
      .from(productOrdersTable)
      .where(eligibleRecoveryOrderQuery(email, now))
      .orderBy(desc(productOrdersTable.createdAt))
      .limit(PRODUCT_ORDER_RECOVERY_MAX_ORDERS);
    await tx.insert(productOrderRecoveryChallengesTable).values({
      id: challengeId,
      emailHash,
      codeHash,
      expiresAt: new Date(now.getTime() + PRODUCT_ORDER_RECOVERY_CHALLENGE_TTL_MS),
      createdAt: now,
    });
    if (eligible.length) {
      await tx.insert(productOrderRecoveryChallengeOrdersTable).values(
        eligible.map(order => ({ challengeId, orderId: order.id })),
      );
    }
    return eligible.length > 0;
  });

  if (shouldSend) {
    void sendCode(email, code).catch(() => {
      // Keep both response body and status identical whether or not an order
      // exists; never log the address, code, or provider response.
      logger.warn({ event: "PRODUCT_ORDER_RECOVERY_EMAIL_FAILED" }, "Order recovery email could not be delivered");
    });
  }
  return {
    challengeId,
    message: "If eligible orders match this email, a recovery code will arrive shortly.",
  };
}

export interface ProductOrderRecoveryOrder {
  id: string;
  productId: "QR_PDF" | "NFC_STANDEE";
  productName: string;
  amount: number;
  shippingAmount: number;
  currency: string;
  paymentStatus: "PENDING" | "FAILED";
  createdAt: Date;
  recoveryToken: string;
}

/** Verify once, then issue separate expiring, order-scoped recovery grants. */
export async function verifyProductOrderRecovery(
  challengeId: string,
  code: string,
): Promise<{ orders: ProductOrderRecoveryOrder[] }> {
  const now = new Date();
  const verified = await db.transaction(async tx => {
    const [challenge] = await tx.select().from(productOrderRecoveryChallengesTable)
      .where(eq(productOrderRecoveryChallengesTable.id, challengeId)).for("update");
    if (!challenge || challenge.consumedAt || challenge.expiresAt <= now ||
        challenge.attempts >= PRODUCT_ORDER_RECOVERY_MAX_CODE_ATTEMPTS) {
      return { valid: false, orders: [] as ProductOrderRecoveryOrder[] };
    }

    const suppliedHash = recoveryDigest("product-order-recovery-code", `${challengeId}:${code}`);
    if (!constantTimeHexEqual(challenge.codeHash, suppliedHash)) {
      await tx.update(productOrderRecoveryChallengesTable)
        .set({ attempts: challenge.attempts + 1 })
        .where(eq(productOrderRecoveryChallengesTable.id, challengeId));
      return { valid: false, orders: [] as ProductOrderRecoveryOrder[] };
    }

    const orderLinks = await tx.select({ orderId: productOrderRecoveryChallengeOrdersTable.orderId })
      .from(productOrderRecoveryChallengeOrdersTable)
      .where(eq(productOrderRecoveryChallengeOrdersTable.challengeId, challengeId));
    const orderIds = orderLinks.map(link => link.orderId);
    const candidates = orderIds.length
      ? await tx.select().from(productOrdersTable)
          .where(and(
            inArray(productOrdersTable.id, orderIds),
            eligibleRecoveryOrderBaseQuery(now),
          ))
          .orderBy(desc(productOrdersTable.createdAt))
          .limit(PRODUCT_ORDER_RECOVERY_MAX_ORDERS)
          .for("update")
      : [];
    const matchingOrders = candidates.filter(order => orderMatchesRecoveryEmailHash(order, challenge.emailHash));

    const recoveryOrders: ProductOrderRecoveryOrder[] = [];
    for (const order of matchingOrders) {
      const recoveryToken = randomBytes(32).toString("hex");
      await tx.insert(productOrderRecoveryGrantsTable).values({
        id: randomUUID(),
        orderId: order.id,
        tokenHash: hash(recoveryToken),
        expiresAt: new Date(now.getTime() + PRODUCT_ORDER_RECOVERY_GRANT_TTL_MS),
        createdAt: now,
      });
      recoveryOrders.push({
        id: order.id,
        productId: order.productId,
        productName: order.productName,
        amount: order.amount,
        shippingAmount: order.shippingAmount,
        currency: order.currency,
        paymentStatus: order.paymentStatus as "PENDING" | "FAILED",
        createdAt: order.createdAt,
        recoveryToken,
      });
    }
    await tx.update(productOrderRecoveryChallengesTable)
      .set({ consumedAt: now })
      .where(eq(productOrderRecoveryChallengesTable.id, challengeId));
    return { valid: true, orders: recoveryOrders };
  });
  if (!verified.valid) {
    throw new PlatformBusinessError(400, "RECOVERY_CODE_INVALID", "This code is invalid or expired. Request a new code and try again.");
  }
  return { orders: verified.orders };
}

async function claimCapturedPaymentAlert(
  orderId: string,
  paymentId: string,
  validationCode: CapturedPaymentValidationCode,
  now: Date,
) {
  return db.transaction(async tx => {
    // The lock makes the hourly cap shared across API instances.
    await tx.execute(sql`SELECT pg_advisory_xact_lock(5301888)`);
    const windowStart = new Date(now.getTime() - CAPTURED_PAYMENT_ALERT_WINDOW_MS);
    const [recent] = await tx.select({ value: count() })
      .from(productPaymentValidationAlertsTable)
      .where(and(
        gte(productPaymentValidationAlertsTable.attemptedAt, windowStart),
        lte(productPaymentValidationAlertsTable.attemptedAt, now),
      ));
    if (recent.value >= CAPTURED_PAYMENT_ALERTS_PER_HOUR) return null;

    const [prior] = await tx.select().from(productPaymentValidationAlertsTable).where(and(
      eq(productPaymentValidationAlertsTable.orderId, orderId),
      eq(productPaymentValidationAlertsTable.paymentId, paymentId),
    )).for("update");
    if (prior?.status === "SENT" ||
        (prior && now.getTime() - prior.attemptedAt.getTime() < CAPTURED_PAYMENT_ALERT_RETRY_MS)) {
      return null;
    }
    if (prior) {
      const [claimed] = await tx.update(productPaymentValidationAlertsTable).set({
        validationCode,
        status: "CLAIMED",
        attemptedAt: now,
        sentAt: null,
        updatedAt: now,
      }).where(eq(productPaymentValidationAlertsTable.id, prior.id)).returning();
      return claimed ?? null;
    }
    const [claimed] = await tx.insert(productPaymentValidationAlertsTable).values({
      orderId,
      paymentId,
      validationCode,
      status: "CLAIMED",
      attemptedAt: now,
      updatedAt: now,
    }).returning();
    return claimed ?? null;
  });
}

async function alertCapturedPaymentValidationBlocked(
  order: ProductOrder,
  payment: RazorpayPayment,
  validationCode: CapturedPaymentValidationCode,
  now = new Date(),
): Promise<void> {
  if (payment.status !== "captured" || payment.captured !== true ||
      payment.order_id !== order.razorpayOrderId) return;
  const claimed = await claimCapturedPaymentAlert(order.id, payment.id, validationCode, now);
  if (!claimed) return;

  let delivery: Awaited<ReturnType<typeof sendCapturedPaymentValidationAlert>>;
  try {
    delivery = await sendCapturedPaymentValidationAlert({
      orderReference: order.id,
      validationCode,
    });
  } catch {
    delivery = { status: "FAILED", recipientCount: 0, deliveredCount: 0, failedCount: 0 };
  }
  const sent = delivery.status === "SENT" || delivery.status === "PARTIAL";
  await db.update(productPaymentValidationAlertsTable).set({
    status: sent ? "SENT" : "FAILED",
    sentAt: sent ? now : null,
    updatedAt: now,
  }).where(eq(productPaymentValidationAlertsTable.id, claimed.id));
  if (!sent) {
    logger.warn(
      { orderReference: order.id, validationCode, deliveryStatus: delivery.status },
      "Captured payment validation alert was not delivered",
    );
  }
}

function logProductPaymentValidationFailure(
  order: ProductOrder,
  payment: RazorpayPayment,
  checks: ReturnType<typeof providerPaymentValidationChecks>,
) {
  logger.warn({
    event: "PRODUCT_PAYMENT_VALIDATION_FAILED",
    checks,
  }, "Provider payment did not pass local checkout validation");
}

function providerBaseAmount(order: ProductOrder) {
  if (isAlreadyDiscountedAffordabilityOrder(order)) {
    return order.amount - order.shippingAmount;
  }
  return originalOrderTotal(order) - order.shippingAmount;
}

function shippingFromRazorpay(order: RazorpayOrder) {
  const address = order.customer_details?.shipping_address;
  const postalCode = address?.zipcode?.trim() ?? "";
  if (!address || address.country?.toUpperCase() !== "IN" ||
      !/^[1-9][0-9]{5}$/.test(postalCode) ||
      !address.name?.trim() || !address.contact?.trim() || !address.line1?.trim() ||
      !address.city?.trim() || !address.state?.trim()) return null;
  return {
    recipient: address.name.trim(),
    phone: address.contact.trim(),
    line1: address.line1.trim(),
    ...(address.line2?.trim() ? { line2: address.line2.trim() } : {}),
    city: address.city.trim(),
    state: address.state.trim(),
    postalCode,
    country: "IN" as const,
  };
}

export async function loadProductOrder(id: string) {
  const [order] = await db.select().from(productOrdersTable).where(eq(productOrdersTable.id, id));
  if (!order) throw notFound();
  return order;
}

export async function authorizeGuestOrder(id: string, token: string) {
  const order = await loadProductOrder(id);
  if (!/^[a-f0-9]{64}$/.test(token) || Date.now() - order.createdAt.getTime() > PRODUCT_ORDER_RECOVERY_RETENTION_MS) {
    throw notFound();
  }
  if (order.accessHash && constantTimeHexEqual(order.accessHash, hash(token))) return order;
  const grant = await db.select({ id: productOrderRecoveryGrantsTable.id })
    .from(productOrderRecoveryGrantsTable)
    .where(and(
      eq(productOrderRecoveryGrantsTable.orderId, id),
      eq(productOrderRecoveryGrantsTable.tokenHash, hash(token)),
      gt(productOrderRecoveryGrantsTable.expiresAt, new Date()),
      isNull(productOrdersTable.personalDataScrubbedAt),
    ))
    .innerJoin(productOrdersTable, eq(productOrdersTable.id, productOrderRecoveryGrantsTable.orderId))
    .limit(1);
  if (!grant.length) throw notFound();
  return order;
}

async function authorizeRecoveryGrant(id: string, token: string): Promise<ProductOrder> {
  if (!/^[a-f0-9]{64}$/.test(token)) throw notFound();
  const [order] = await db.select({ order: productOrdersTable })
    .from(productOrderRecoveryGrantsTable)
    .innerJoin(productOrdersTable, eq(productOrdersTable.id, productOrderRecoveryGrantsTable.orderId))
    .where(and(
      eq(productOrderRecoveryGrantsTable.orderId, id),
      eq(productOrderRecoveryGrantsTable.tokenHash, hash(token)),
      gt(productOrderRecoveryGrantsTable.expiresAt, new Date()),
      isNull(productOrdersTable.personalDataScrubbedAt),
    ))
    .limit(1);
  if (!order || Date.now() - order.order.createdAt.getTime() > PRODUCT_ORDER_RECOVERY_RETENTION_MS) throw notFound();
  return order.order;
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
    const [row] = await db.select({
      businessSlug: businessesTable.slug,
      campaignSlug: campaignsTable.slug,
      redirectCode: redirectLinksTable.code,
    })
      .from(businessesTable).innerJoin(campaignsTable, eq(campaignsTable.businessId, businessesTable.id))
      .leftJoin(redirectLinksTable, and(
        eq(redirectLinksTable.campaignId, campaignsTable.id),
        eq(redirectLinksTable.sourceType, "QR"),
      ))
      .where(and(eq(businessesTable.id, order.businessId), eq(campaignsTable.id, order.campaignId)));
    if (row) reviewPath = row.redirectCode
      ? redirectPathForCode(row.redirectCode)
      : `/review/${row.businessSlug}/${row.campaignSlug}`;
  }
  const isPdfOrder = order.productId === "QR_PDF";
  const message = order.paymentStatus === "PAID"
    ? order.provisioningStatus === "READY"
      ? order.emailStatus === "SENT"
        ? isPdfOrder
          ? "Order confirmed. Your QR PDF and campaign link were emailed. Print the PDF yourself."
          : "Order confirmed. Your QR PDF and campaign link were emailed. Your NFC standee will be dispatched soon."
        : order.emailStatus === "FAILED" || order.emailStatus === "MISSING_EMAIL" || order.emailStatus === "BOUNCED"
          ? isPdfOrder
            ? "Order confirmed. Your campaign link is below, but we could not email your QR PDF. Contact WhatsApp support with your order reference; do not pay again."
            : "Order confirmed. Your campaign link is below, but we could not email your QR PDF. Contact WhatsApp support with your order reference; do not pay again."
          : isPdfOrder
            ? "Order confirmed. We are preparing your QR PDF and campaign-link email."
            : "Order confirmed. Your QR PDF and campaign-link email are being prepared. Your NFC standee will be dispatched soon."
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
    ...await productOrderStatus(order), orderReference: order.orderReference,
    buyerEmail: order.buyerEmail, buyerPhone: order.buyerPhone, paymentEmail: order.paymentEmail,
    businessDetails: order.businessDetails, shipping: order.shipping, businessId: order.businessId,
    campaignId: order.campaignId, razorpayOrderId: order.razorpayOrderId, paymentId: order.paymentId,
    issue: order.issue, fulfilmentNotes: order.fulfilmentNotes,
    personalDataScrubbedAt: order.personalDataScrubbedAt,
    emailStatus: order.emailStatus,
    emailSentAt: order.emailSentAt,
    emailErrorCode: order.emailErrorCode,
    emailAttempts: order.emailAttempts,
    emailRecipientOverride: order.emailRecipientOverride,
  };
}

/**
 * Strip harmless autofill Unicode marks and normalize Indian mobile/WhatsApp
 * formats before OpenAPI/Zod schema validation so mobile autofill never causes
 * false rejections, while leaving genuinely malformed values to fail clearly.
 */
export function sanitizeRawProductOrderInput(raw: unknown): unknown {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return raw;
  const copy: Record<string, unknown> = { ...(raw as Record<string, unknown>) };

  if (typeof copy.buyerEmail === "string") {
    copy.buyerEmail = sanitizeProductOrderEmailInput(copy.buyerEmail);
  }
  if (typeof copy.buyerPhone === "string") {
    const cleaned = cleanAutofillText(copy.buyerPhone);
    const normalized = normalizeCheckoutPhoneNumber(cleaned);
    copy.buyerPhone = normalized ?? cleaned;
  }
  if (copy.business && typeof copy.business === "object" && !Array.isArray(copy.business)) {
    const biz: Record<string, unknown> = { ...(copy.business as Record<string, unknown>) };
    if (typeof biz.phone === "string") {
      const cleaned = cleanAutofillText(biz.phone);
      biz.phone = cleaned ? (normalizeCheckoutPhoneNumber(cleaned) ?? cleaned) : null;
    }
    if (typeof biz.whatsappNumber === "string") {
      const cleaned = cleanAutofillText(biz.whatsappNumber);
      biz.whatsappNumber = cleaned ? (normalizeCheckoutWhatsappNumber(cleaned) ?? cleaned) : null;
    }
    for (const key of ["website", "instagramUrl", "facebookUrl"] as const) {
      if (typeof biz[key] === "string") {
        const cleaned = cleanAutofillText(biz[key]);
        biz[key] = cleaned || null;
      }
    }
    copy.business = biz;
  }
  return copy;
}

export async function createProductOrder(raw: ProductOrderInput) {
  const mode = requireCheckout();
  const input = CreateProductOrderBody.parse(sanitizeRawProductOrderInput(raw));
  let business = normalizeBusinessUrls({
    ...input.business, name: input.business.name.trim(), category: input.business.category.trim(),
    googlePlaceId: input.business.googlePlaceId?.trim() || null,
  });
  if (!business.name || !business.category || !input.acceptedTerms) {
    throw new PlatformBusinessError(400, "INVALID_DETAILS", "Business name, category and agreement to the terms are required.");
  }
  const buyerEmail = normalizeProductOrderEmail(input.buyerEmail);
  if (input.buyerEmail !== undefined && !buyerEmail) {
    throw new PlatformBusinessError(400, "INVALID_BUYER_EMAIL", "Enter a valid email address for your order confirmation and QR PDF.");
  }
  const buyerPhone = input.buyerPhone === undefined
    ? null
    : normalizeCheckoutPhoneNumber(input.buyerPhone) ?? null;
  if (input.buyerPhone !== undefined && !buyerPhone) {
    throw new PlatformBusinessError(400, "INVALID_BUYER_PHONE", "Enter a valid buyer phone number with 7 to 15 digits.");
  }
  const [prior] = await db.select().from(productOrdersTable).where(eq(productOrdersTable.requestId, input.requestId));
  const requestBusiness = business;
  let keywordSelection: ReturnType<typeof validateReviewKeywordSelection> = {
    valid: false,
    error: "CATEGORY_REQUIRED",
  };
  if (!prior) {
    keywordSelection = validateReviewKeywordSelection({
      category: input.business.businessCategory,
      subcategory: input.business.businessSubcategory,
      productKeywords: input.business.productKeywords,
      experienceKeywords: input.business.experienceKeywords,
    });
    if (!keywordSelection.valid) {
      throw new PlatformBusinessError(
        400,
        "INVALID_BUSINESS_PROFILE",
        "Choose a valid business category and subcategory, then review the suggested keywords.",
      );
    }
    if (!business.googlePlaceId) {
      throw new PlatformBusinessError(400, "GOOGLE_PLACE_REQUIRED", "Select your business from Google Places.");
    }
    let selectedPlace;
    try {
      selectedPlace = await getPlaceDetails(business.googlePlaceId);
    } catch {
      throw new PlatformBusinessError(502, "GOOGLE_PLACE_UNAVAILABLE", "We couldn't verify that Google listing. Select it again and retry.");
    }
    const formattedAddress = selectedPlace.formattedAddress?.trim();
    if (selectedPlace.placeId !== business.googlePlaceId || !formattedAddress) {
      throw new PlatformBusinessError(
        400,
        "GOOGLE_ADDRESS_REQUIRED",
        "This Google listing has no formatted address. Choose a different listing to continue.",
      );
    }
    business = {
      ...business,
      category: selectedPlace.category?.trim() ||
        keywordSelection.value.subcategory || keywordSelection.value.category,
      address: formattedAddress,
      businessCategory: keywordSelection.value.category,
      businessSubcategory: keywordSelection.value.subcategory,
      productKeywords: keywordSelection.value.productKeywords,
      experienceKeywords: keywordSelection.value.experienceKeywords,
    };
  }
  const snapshot = { productId: input.productId, buyerEmail, business: requestBusiness };
  const inputHash = hash(JSON.stringify(snapshot));
  const noEmailLegacyHash = hash(JSON.stringify({ productId: input.productId, business: requestBusiness }));
  let order: ProductOrder;
  if (prior) {
    order = await authorizeGuestOrder(prior.id, input.accessToken);
    const sameExistingEmail = buyerEmail === order.buyerEmail;
    const matchesLegacyNoEmailOrder = order.inputHash === noEmailLegacyHash &&
      (!order.buyerEmail || sameExistingEmail);
    if ((order.inputHash !== inputHash && !matchesLegacyNoEmailOrder) || order.mode !== mode) {
      throw new PlatformBusinessError(409, "ORDER_INPUT_CHANGED", "This checkout already has saved details. Resume it or start a new order explicitly.");
    }
    if (buyerEmail && !order.buyerEmail && order.paymentStatus !== "PAID") {
      const [updated] = await db.update(productOrdersTable).set({ buyerEmail, updatedAt: new Date() })
        .where(and(eq(productOrdersTable.id, order.id), isNull(productOrdersTable.buyerEmail))).returning();
      if (updated) order = updated;
    }
  } else {
    if (!buyerEmail) {
      throw new PlatformBusinessError(400, "BUYER_EMAIL_REQUIRED", "Enter an email address so we can send your order confirmation and QR PDF.");
    }
    if (!buyerPhone) {
      throw new PlatformBusinessError(400, "BUYER_PHONE_REQUIRED", "Enter the buyer’s phone number for Razorpay checkout.");
    }
    if (await existingPlace(business.googlePlaceId)) {
      throw new PlatformBusinessError(409, "BUSINESS_REQUIRES_REVIEW", "This business needs a team check before purchase. Please request a call.");
    }
    const offerConfig = productOffer();
    const product = getProductPrice(input.productId);
    const offerDiscount = offerConfig.affordabilityOffer?.discountAmount ?? 0;
    const inserted = await db.insert(productOrdersTable).values({
      id: randomUUID(), requestId: input.requestId, accessHash: hash(input.accessToken), inputHash,
      productId: product.id, productName: product.name,
      amount: product.price + product.shipping - offerDiscount, shippingAmount: product.shipping,
      mode, buyerEmail, buyerPhone, businessDetails: business, shipping: null,
      emailStatus: "WAITING_FOR_PAYMENT",
      termsVersion: offerConfig.affordabilityOffer
        ? mode === "LIVE" ? SINGLE_AFFORDABILITY_TERMS_VERSION : TEST_AFFORDABILITY_TERMS_VERSION
        : input.productId === "NFC_STANDEE"
          ? MAGIC_CHECKOUT_TERMS_VERSION
          : "qr-offer-2026-11-india-7-10-days-no-email-v2",
    }).onConflictDoNothing().returning();
    if (!inserted[0]) return createProductOrder(input);
    order = inserted[0];
  }
  order = await ensureRazorpayOrder(order);
  return {
    order: await productOrderStatus(order),
    keyId: getRazorpayCredentials()!.keyId,
    razorpayOrderId: order.razorpayOrderId!,
    magicCheckout: isMagicCheckoutOrder(order),
  };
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
    const baseAmount = providerBaseAmount(order);
    const originalBaseAmount = originalOrderTotal(order) - order.shippingAmount;
    const alreadyDiscounted = isAlreadyDiscountedAffordabilityOrder(order);
    const product = getProductPrice(order.productId, isLegacyCouponOrder(order));
    const origin = order.productId === "NFC_STANDEE" ? getProductOrderOrigin() : undefined;
    const nativeOffer = getRazorpayAffordabilityOfferId(order);
    const nativeOfferIds = nativeOffer ? getRazorpayAffordabilityOffer(order)?.offerIds ?? [nativeOffer] : [];
    if (order.productId === "NFC_STANDEE" && !origin) {
      throw new PlatformBusinessError(503, "PUBLIC_ORIGIN_NOT_CONFIGURED", "The standee checkout is not ready. Please contact the team.");
    }
    if (!Array.isArray(existing.items)) {
      throw new PlatformBusinessError(503, "PAYMENT_PROVIDER_UNAVAILABLE", "Payment status could not be confirmed.");
    }
    const matchingOrders = existing.items.filter(item =>
      item.receipt === order.id &&
      item.amount === baseAmount &&
      item.currency === order.currency &&
      (!item.notes?.local_order || item.notes.local_order === order.id) &&
      /^order_[A-Za-z0-9]+$/.test(item.id),
    ).sort((a, b) => (b.created_at ?? 0) - (a.created_at ?? 0));
    const candidate = matchingOrders[0] ??
      await razorpayRequest<RazorpayOrder>("orders", {
        amount: baseAmount, currency: order.currency, receipt: order.id, partial_payment: false,
        notes: { product: order.productId, local_order: order.id },
        ...(nativeOfferIds.length ? { offers: nativeOfferIds } : {}),
        ...(isMagicCheckoutOrder(order) ? {
          line_items_total: baseAmount,
          line_items: [{
            sku: product.id, variant_id: product.id,
            price: alreadyDiscounted ? originalBaseAmount : baseAmount,
            offer_price: baseAmount, quantity: 1,
            name: product.name,
            description: order.productId === "NFC_STANDEE"
              ? "QR review standee with NFC tap support."
              : "Digital QR review setup with a print-ready PDF delivered by email.",
            ...(order.productId === "NFC_STANDEE" ? {
              image_url: `${origin}/api/storage/public-objects/${STANDEE_IMAGE}`,
              product_url: `${origin}/product-offer`,
            } : {}),
          }],
        } : {}),
      });
    const remote = candidate;
    if (!/^order_[A-Za-z0-9]+$/.test(remote.id) || remote.amount !== baseAmount || remote.currency !== order.currency || remote.receipt !== order.id) {
      logger.warn({
        event: "PRODUCT_ORDER_SETUP_VALIDATION_FAILED",
        code: "PAYMENT_ORDER_MISMATCH",
        orderId: order.id,
        checks: productOrderSetupChecks(remote, { amount: baseAmount, currency: order.currency, receipt: order.id, offerId: nativeOfferIds[0] ?? null }),
      }, "Product checkout provider order validation failed");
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

/**
 * Resolve an order by a provider order ID. If the application did not persist
 * that ID after an ambiguous create response, the immutable Razorpay receipt
 * and optional local_order note identify the original local checkout.
 */
export async function findProductOrderForRazorpayOrder(providerOrderId: string) {
  if (!/^order_[A-Za-z0-9]+$/.test(providerOrderId)) return null;
  const [linked] = await db.select().from(productOrdersTable)
    .where(eq(productOrdersTable.razorpayOrderId, providerOrderId));
  if (linked) return linked;

  const remote = await razorpayRequest<RazorpayOrder>(
    `orders/${encodeURIComponent(providerOrderId)}`,
  );
  if (remote.id !== providerOrderId || !remote.receipt ||
      (remote.notes?.local_order && remote.notes.local_order !== remote.receipt)) {
    throw new PlatformBusinessError(503, "PAYMENT_ORDER_MISMATCH", "Payment status could not be confirmed.");
  }
  const [order] = await db.select().from(productOrdersTable)
    .where(eq(productOrdersTable.id, remote.receipt));
  if (!order) return null;
  if (remote.currency !== order.currency ||
      (remote.notes?.local_order !== undefined && remote.notes.local_order !== order.id)) {
    throw new PlatformBusinessError(503, "PAYMENT_ORDER_MISMATCH", "Payment status could not be confirmed.");
  }
  return order;
}

async function listRazorpayOrdersForProductOrder(order: ProductOrder): Promise<RazorpayOrder[]> {
  const listed = await razorpayRequest<{ items: RazorpayOrder[] }>(
    `orders?receipt=${encodeURIComponent(order.id)}&count=100`,
  );
  if (!Array.isArray(listed.items) || listed.items.length >= 100) {
    throw new PlatformBusinessError(503, "PAYMENT_PROVIDER_UNAVAILABLE", "Payment status could not be confirmed.");
  }
  const matches = new Map<string, RazorpayOrder>();
  for (const remote of listed.items) {
    if (remote.receipt !== order.id) continue;
    if (!/^order_[A-Za-z0-9]+$/.test(remote.id) ||
        (remote.notes?.local_order !== undefined && remote.notes.local_order !== order.id) ||
        remote.currency !== order.currency) {
      throw new PlatformBusinessError(503, "PAYMENT_ORDER_MISMATCH", "Payment status could not be confirmed.");
    }
    matches.set(remote.id, remote);
  }
  if (order.razorpayOrderId && !matches.has(order.razorpayOrderId)) {
    const linked = await razorpayRequest<RazorpayOrder>(
      `orders/${encodeURIComponent(order.razorpayOrderId)}`,
    );
    if (linked.id !== order.razorpayOrderId || linked.receipt !== order.id ||
        linked.currency !== order.currency ||
        (linked.notes?.local_order !== undefined && linked.notes.local_order !== order.id)) {
      throw new PlatformBusinessError(503, "PAYMENT_ORDER_MISMATCH", "Payment status could not be confirmed.");
    }
    matches.set(linked.id, linked);
  }
  return [...matches.values()].sort((a, b) =>
    (b.created_at ?? 0) - (a.created_at ?? 0));
}

/** Never trust checkout's success callback or the webhook's snapshot alone. */
export async function applyVerifiedPayment(
  orderId: string,
  paymentId: string,
  disputed = false,
  alertNow = new Date(),
) {
  const order = await loadProductOrder(orderId);
  if (order.mode !== paymentMode()) throw new PlatformBusinessError(503, "PAYMENT_MODE_CHANGED", "Payment configuration has changed. Team review is required.");
  if (!/^pay_[A-Za-z0-9]+$/.test(paymentId)) throw new PlatformBusinessError(400, "INVALID_PAYMENT", "Invalid payment reference.");
  const payment = await razorpayRequest<RazorpayPayment>(
    `payments/${paymentId}${isRazorpayAffordabilityOrder(order) ? "?expand%5B%5D=offers" : ""}`,
  );
  if (payment.id !== paymentId || !/^order_[A-Za-z0-9]+$/.test(payment.order_id) ||
      payment.currency !== order.currency) {
    logger.warn({
      event: "PRODUCT_PAYMENT_IDENTITY_VALIDATION_FAILED",
      checks: {
        paymentIdMatches: payment.id === paymentId,
        paymentOrderIdMatches: payment.order_id === order.razorpayOrderId,
        currencyMatches: payment.currency === order.currency,
      },
    }, "Provider payment identity did not match local checkout");
    await alertCapturedPaymentValidationBlocked(order, payment, "PAYMENT_MISMATCH", alertNow);
    throw new PlatformBusinessError(400, "PAYMENT_MISMATCH", "Payment details do not match this order.");
  }
  const providerOrder = await razorpayRequest<RazorpayOrder>(
    `orders/${encodeURIComponent(payment.order_id)}`,
  );
  if (providerOrder.id !== payment.order_id || providerOrder.receipt !== order.id ||
      (providerOrder.notes?.local_order !== undefined &&
        providerOrder.notes.local_order !== order.id)) {
    logger.warn({
      event: "PRODUCT_PAYMENT_PROVIDER_ORDER_RECEIPT_MISMATCH",
      checks: {
        providerOrderIdMatches: providerOrder.id === payment.order_id,
        receiptMatches: providerOrder.receipt === order.id,
        localOrderNoteMatches: providerOrder.notes?.local_order === undefined ||
          providerOrder.notes.local_order === order.id,
      },
    }, "Provider payment did not resolve to the local checkout receipt");
    await alertCapturedPaymentValidationBlocked(order, payment, "PAYMENT_MISMATCH", alertNow);
    throw new PlatformBusinessError(400, "PAYMENT_MISMATCH", "Payment details do not match this order.");
  }
  const validationChecks = providerPaymentValidationChecks(order, providerOrder, payment, paymentId);
  if (!validationChecks.matches ||
      !validationChecks.orderIdentity.providerOrderIdMatches ||
      !validationChecks.orderIdentity.paymentOrderIdMatches) {
    logProductPaymentValidationFailure(order, payment, validationChecks);
    await alertCapturedPaymentValidationBlocked(order, payment, "SHIPPING_TOTAL_MISMATCH", alertNow);
    throw new PlatformBusinessError(400, "SHIPPING_TOTAL_MISMATCH", "The Razorpay total does not match this order. Contact the team; do not pay again.");
  }
  const captured = payment.status === "captured" && payment.captured === true;
  const providerShipping = order.productId === "NFC_STANDEE" ? shippingFromRazorpay(providerOrder) : null;
  const shouldProvision = await db.transaction(async tx => {
    const [current] = await tx.select().from(productOrdersTable).where(eq(productOrdersTable.id, orderId)).for("update");
    if (current.paymentId && current.paymentId !== paymentId && ["PAID", "REFUNDED", "REVIEW_REQUIRED"].includes(current.paymentStatus)) return;
    // A delayed failed-attempt webhook must not mutate a paid order or trigger
    // provisioning for it. The webhook event itself is recorded after this
    // verified no-op, so duplicate delivery remains idempotent.
    if (payment.status === "failed" && !disputed) {
      if (current.paymentStatus === "PENDING") {
        await tx.update(productOrdersTable).set({ paymentStatus: "FAILED", updatedAt: new Date() })
          .where(eq(productOrdersTable.id, orderId));
      }
      return false;
    }
    const reversed = payment.status === "refunded" || Number(payment.amount_refunded) > 0;
    const protectedStatus = ["REFUNDED", "REVIEW_REQUIRED"].includes(current.paymentStatus);
    const status = disputed ? "REVIEW_REQUIRED" : reversed ? "REFUNDED"
      : protectedStatus ? current.paymentStatus : captured ? "PAID"
        : current.paymentStatus === "PAID" ? "PAID"
          : payment.status === "authorized" ? "AUTHORIZED" : current.paymentStatus;
    await tx.update(productOrdersTable).set({
      paymentStatus: status,
      razorpayOrderId: current.razorpayOrderId ?? payment.order_id,
      amount: captured || payment.status === "authorized" ? payment.amount : current.amount,
      emailStatus: captured && current.emailStatus === "WAITING_FOR_PAYMENT"
        ? "WAITING_FOR_SETUP" : current.emailStatus,
      // A failed attempt must not prevent a subsequent successful attempt on
      // the same Razorpay order from being settled.
      paymentId: captured || reversed || disputed ? payment.id : current.paymentId,
      paymentEmail: current.personalDataScrubbedAt ? null
        : normalizeProductOrderEmail(payment.email) ??
          normalizeProductOrderEmail(providerOrder?.customer_details?.email) ??
          normalizeProductOrderEmail(current.buyerEmail) ??
          normalizeProductOrderEmail(current.paymentEmail),
      providerAuthorizationExpiredAt: payment.captured === true ? null : current.providerAuthorizationExpiredAt,
      shipping: providerOrder ? providerShipping : current.shipping,
      issue: reversed || disputed ? "PAYMENT_REVERSAL_REQUIRES_REVIEW"
        : order.productId === "NFC_STANDEE" && providerOrder && !providerShipping ? "SHIPPING_ADDRESS_MISSING" : current.issue,
      updatedAt: new Date(),
    }).where(eq(productOrdersTable.id, orderId));
    return captured && status === "PAID";
  });
  if (shouldProvision) await provisionProductOrder(orderId);
  return loadProductOrder(orderId);
}

export async function provisionProductOrder(id: string, allowSeparateBusiness = false, actorId: string | null = null) {
  try {
    await db.transaction(async tx => {
      const [order] = await tx.select().from(productOrdersTable).where(eq(productOrdersTable.id, id)).for("update");
      if (!order || order.paymentStatus !== "PAID" || order.provisioningStatus === "READY") return;
      if (!order.businessDetails) {
        await tx.update(productOrdersTable).set({
          provisioningStatus: "NEEDS_REVIEW", issue: "ORDER_DETAILS_EXPIRED", updatedAt: new Date(),
        }).where(eq(productOrdersTable.id, id));
        return;
      }
      await tx.execute(sql`SELECT pg_advisory_xact_lock(5301801)`);
      const details = CreateProductOrderBody.shape.business.parse(order.businessDetails);
      const {
        productKeywords = [],
        experienceKeywords = [],
        ...businessDetails
      } = details;
      if (!allowSeparateBusiness && details.googlePlaceId) {
        const matches = await tx.select({ id: businessesTable.id }).from(businessesTable)
          .where(and(eq(businessesTable.googlePlaceId, details.googlePlaceId), isNull(businessesTable.deletedAt))).limit(1);
        if (matches.length) throw new PlatformBusinessError(409, "DUPLICATE_GOOGLE_PLACE", "A matching business needs team review.");
      }
      const result = await createPlatformBusinessInTransaction(tx, {
        requestId: order.id, business: businessDetails,
        campaign: {
          name: "Share your experience",
          status: "ACTIVE",
          description: null,
          keywords: [
            ...productKeywords.map((label) => ({ label, category: "PRODUCT_SERVICE" as const })),
            ...experienceKeywords.map((label) => ({ label, category: "EXPERIENCE" as const })),
          ],
        },
      }, actorId, allowSeparateBusiness, true);
      await ensureCampaignQrLinkInTransaction(tx, result.campaign.id);
      await tx.insert(productEntitlementsTable).values({
        usageAccountId: result.business.publicReviewUsageAccountId!,
        businessId: result.business.id,
        orderId: id,
        mode: order.mode,
      });
      await tx.update(productOrdersTable).set({
        businessId: result.business.id, campaignId: result.campaign.id, provisioningStatus: "READY",
        issue: order.productId === "NFC_STANDEE" && !order.shipping ? "SHIPPING_ADDRESS_MISSING" : null,
        updatedAt: new Date(),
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
  try {
    await sendProductOrderConfirmationEmail(id);
  } catch (error) {
    // A mail failure must never roll back or hide a captured order.
    logger.error({ orderId: id }, "Product order email processing failed");
  }
}

export async function verifyProductPayment(id: string, input: ProductPaymentInput) {
  const order = await authorizeGuestOrder(id, input.accessToken);
  if (input.razorpayOrderId !== order.razorpayOrderId ||
      !validSignature(`${order.razorpayOrderId}|${input.razorpayPaymentId}`, input.razorpaySignature, getRazorpayCredentials()?.keySecret ?? "")) {
    throw new PlatformBusinessError(400, "INVALID_PAYMENT_SIGNATURE", "The payment signature could not be verified. Check the payment status rather than paying again.");
  }
  return productOrderStatus(await applyVerifiedPayment(id, input.razorpayPaymentId));
}

export async function reconcileProductOrder(
  id: string,
  options: { now?: Date; createProviderOrderIfMissing?: boolean } = {},
) {
  const alertNow = options.now ?? new Date();
  let order = await loadProductOrder(id);
  if (order.mode !== paymentMode()) throw new PlatformBusinessError(503, "PAYMENT_MODE_CHANGED", "This order needs team review after a payment configuration change.");
  const providerOrders = await listRazorpayOrdersForProductOrder(order);
  if (!providerOrders.length) {
    if (order.personalDataScrubbedAt) {
      throw new PlatformBusinessError(409, "ORDER_DETAILS_EXPIRED", "This checkout has expired and cannot be reopened.");
    }
    if (options.createProviderOrderIfMissing === false) return order;
    order = await ensureRazorpayOrder(order);
    return order;
  }

  // A local order can have multiple Razorpay orders after an ambiguous create
  // response. Inspect every receipt match and choose the strongest payment
  // evidence globally so an empty/failed alias cannot hide a late capture.
  const payments: Array<{ payment: RazorpayPayment; providerOrder: RazorpayOrder }> = [];
  for (const providerOrder of providerOrders) {
    if (providerOrder.amount !== providerBaseAmount(order) ||
        providerOrder.currency !== order.currency ||
        providerOrder.receipt !== order.id) {
      throw new PlatformBusinessError(503, "PAYMENT_ORDER_MISMATCH", "Payment status could not be confirmed.");
    }
    const remote = await razorpayRequest<{ items: RazorpayPayment[] }>(
      `orders/${encodeURIComponent(providerOrder.id)}/payments?count=100`,
    );
    if (!Array.isArray(remote.items) || remote.items.length >= 100) {
      throw new PlatformBusinessError(503, "PAYMENT_PROVIDER_UNAVAILABLE", "Payment status could not be confirmed.");
    }
    for (const payment of remote.items) {
      if (payment.order_id !== providerOrder.id ||
          payment.currency !== order.currency) {
        throw new PlatformBusinessError(503, "PAYMENT_ORDER_MISMATCH", "Payment status could not be confirmed.");
      }
      payments.push({ payment, providerOrder });
    }
    if (providerOrder.status === "paid" && !remote.items.some(payment =>
      payment.status === "captured" && payment.captured)) {
      throw new PlatformBusinessError(503, "PAYMENT_PROVIDER_UNAVAILABLE", "Payment status could not be confirmed.");
    }
  }

  if (!order.razorpayOrderId) {
    const canonical = providerOrders[0];
    const [linked] = await db.update(productOrdersTable).set({
      razorpayOrderId: canonical.id,
      ...(order.issue === "PAYMENT_ORDER_SETUP_PENDING" ? { issue: null } : {}),
      updatedAt: new Date(),
    }).where(and(
      eq(productOrdersTable.id, order.id),
      isNull(productOrdersTable.razorpayOrderId),
    )).returning();
    order = linked ?? await loadProductOrder(id);
  }

  const rank = (payment: RazorpayPayment) =>
    payment.status === "captured" || payment.status === "refunded" ? 3
      : payment.status === "authorized" ? 2 : 1;
  payments.sort((a, b) => rank(b.payment) - rank(a.payment));
  const selected = payments[0]?.payment;
  return selected
    ? applyVerifiedPayment(id, selected.id, false, alertNow)
    : order;
}

/** Reconcile a recovered checkout and return checkout only while its existing order is still safe to pay. */
export async function resumeRecoveredProductOrder(
  id: string,
  recoveryToken: string,
): Promise<ProductCheckout> {
  const authorized = await authorizeRecoveryGrant(id, recoveryToken);
  if (authorized.providerAuthorizationExpiredAt || authorized.paymentId ||
      (authorized.issue && authorized.issue !== "PAYMENT_ORDER_SETUP_PENDING")) {
    throw new PlatformBusinessError(409, "ORDER_NOT_RESUMABLE", "This order is not eligible to resume payment.");
  }

  const reconciled = await reconcileProductOrder(id);
  if (reconciled.paymentStatus !== "PENDING" && reconciled.paymentStatus !== "FAILED") {
    throw new PlatformBusinessError(409, "ORDER_NOT_RESUMABLE", "This order is not eligible to resume payment.");
  }
  const providerOrder = await loadProductOrder(id);
  if (!providerOrder.razorpayOrderId) {
    throw new PlatformBusinessError(409, "ORDER_NOT_RESUMABLE", "This order is not eligible to resume payment.");
  }
  const [remoteOrder, providerPayments] = await Promise.all([
    razorpayRequest<RazorpayOrder>(`orders/${encodeURIComponent(providerOrder.razorpayOrderId!)}`),
    razorpayRequest<{ items: RazorpayPayment[] }>(
      `orders/${encodeURIComponent(providerOrder.razorpayOrderId!)}/payments`,
    ),
  ]);
  if (!Array.isArray(providerPayments.items) ||
      !["created", "attempted"].includes(remoteOrder.status) ||
      (remoteOrder.status === "attempted" && providerPayments.items.length === 0) ||
      providerPayments.items.some(payment =>
        payment.status !== "failed" ||
        payment.order_id !== providerOrder.razorpayOrderId ||
        payment.currency !== providerOrder.currency ||
        payment.amount !== providerOrder.amount)) {
    throw new PlatformBusinessError(409, "ORDER_NOT_RESUMABLE", "This order is not eligible to resume payment.");
  }
  await authorizeRecoveryGrant(id, recoveryToken);
  const current = await loadProductOrder(id);
  if (remoteOrder.id !== current.razorpayOrderId ||
      remoteOrder.receipt !== current.id ||
      remoteOrder.currency !== current.currency ||
      remoteOrder.amount !== providerBaseAmount(current) ||
      current.paymentStatus !== "PENDING" && current.paymentStatus !== "FAILED" ||
      current.paymentId || current.providerAuthorizationExpiredAt ||
      (current.issue && current.issue !== "PAYMENT_ORDER_SETUP_PENDING") ||
      current.personalDataScrubbedAt ||
      Date.now() - current.createdAt.getTime() > PRODUCT_ORDER_RECOVERY_RETENTION_MS) {
    throw new PlatformBusinessError(409, "ORDER_NOT_RESUMABLE", "This order is not eligible to resume payment.");
  }

  const checkoutOrder = await ensureRazorpayOrder(current);
  return {
    order: await productOrderStatus(checkoutOrder),
    keyId: getRazorpayCredentials()!.keyId,
    razorpayOrderId: checkoutOrder.razorpayOrderId!,
    magicCheckout: isMagicCheckoutOrder(checkoutOrder),
  };
}

/** Inspect a bounded number of existing checkouts; never create a Razorpay order here. */
export async function monitorUnconfirmedProductPayments(options: {
  now?: Date;
  batchSize?: number;
} = {}): Promise<{ examined: number; attempted: number; errors: number }> {
  const {
    now = new Date(),
    batchSize = PRODUCT_PAYMENT_RECONCILIATION_BATCH_SIZE,
  } = options;
  if (!Number.isInteger(batchSize) || batchSize <= 0) {
    throw new RangeError("Product payment reconciliation batch size must be a positive integer");
  }
  const boundedBatchSize = Math.min(batchSize, PRODUCT_PAYMENT_RECONCILIATION_BATCH_SIZE);
  const ageCutoff = new Date(now.getTime() - PRODUCT_PAYMENT_RECONCILIATION_MIN_AGE_MS);
  const retryCutoff = new Date(now.getTime() - PRODUCT_PAYMENT_RECONCILIATION_RETRY_MS);
  const candidates = await db.select({
    id: productOrdersTable.id,
    reconciliationCheckedAt: productOrdersTable.reconciliationCheckedAt,
  })
    .from(productOrdersTable)
    .where(and(
      lte(productOrdersTable.createdAt, ageCutoff),
      inArray(productOrdersTable.paymentStatus, ["PENDING", "AUTHORIZED", "FAILED"]),
      eq(productOrdersTable.provisioningStatus, "PENDING"),
       or(
         isNotNull(productOrdersTable.razorpayOrderId),
         and(
           isNull(productOrdersTable.razorpayOrderId),
           eq(productOrdersTable.issue, "PAYMENT_ORDER_SETUP_PENDING"),
         ),
       ),
      isNull(productOrdersTable.personalDataScrubbedAt),
      isNull(productOrdersTable.leaseUntil),
      or(
        isNull(productOrdersTable.reconciliationCheckedAt),
        lte(productOrdersTable.reconciliationCheckedAt, retryCutoff),
      ),
    ))
    .orderBy(desc(productOrdersTable.createdAt))
    .limit(boundedBatchSize);

  const result = { examined: candidates.length, attempted: 0, errors: 0 };
  for (const candidate of candidates) {
    const [claim] = await db.update(productOrdersTable)
      .set({ reconciliationCheckedAt: now })
      .where(and(
        eq(productOrdersTable.id, candidate.id),
        inArray(productOrdersTable.paymentStatus, ["PENDING", "AUTHORIZED", "FAILED"]),
        or(
          isNotNull(productOrdersTable.razorpayOrderId),
          and(
            isNull(productOrdersTable.razorpayOrderId),
            eq(productOrdersTable.issue, "PAYMENT_ORDER_SETUP_PENDING"),
          ),
        ),
        isNull(productOrdersTable.personalDataScrubbedAt),
        isNull(productOrdersTable.leaseUntil),
        or(
          isNull(productOrdersTable.reconciliationCheckedAt),
          lte(productOrdersTable.reconciliationCheckedAt, retryCutoff),
        ),
      ))
      .returning({ id: productOrdersTable.id });
    if (!claim) continue;

    result.attempted++;
    try {
      await reconcileProductOrder(candidate.id, { now, createProviderOrderIfMissing: false });
      const [reconciled] = await db.select({ updatedAt: productOrdersTable.updatedAt })
        .from(productOrdersTable).where(eq(productOrdersTable.id, candidate.id));
      const verifiedAt = new Date(Math.max(now.getTime(), reconciled?.updatedAt?.getTime() ?? 0));
      await db.update(productOrdersTable).set({ reconciliationCheckedAt: verifiedAt })
        .where(and(eq(productOrdersTable.id, candidate.id), eq(productOrdersTable.reconciliationCheckedAt, now)));
    } catch {
      await db.update(productOrdersTable)
        .set({ reconciliationCheckedAt: candidate.reconciliationCheckedAt })
        .where(and(eq(productOrdersTable.id, candidate.id), eq(productOrdersTable.reconciliationCheckedAt, now)));
      // Provider errors and local validation failures are recoverable. Keep logs
      // free of payment, buyer, and business data.
      result.errors++;
    }
  }
  return result;
}

type RetentionPaymentState = "scrub" | "keep" | "provider-missing";

async function inspectAbandonedOrderProviderState(
  order: ProductOrder,
  persistProviderOrderId: boolean,
): Promise<{
  providerOrderId: string | null;
  state: RetentionPaymentState;
  paymentIds: string[];
  authorizationExpired: boolean;
}> {
  let providerOrderId = order.razorpayOrderId;
  let remoteOrder: RazorpayOrder | undefined;
  if (!providerOrderId) {
    const remote = await razorpayRequest<{ items: RazorpayOrder[] }>(
      `orders?receipt=${encodeURIComponent(order.id)}&count=100`,
    );
    if (!Array.isArray(remote.items)) throw new Error("Invalid provider order listing");
    const matching = remote.items.find(item => item.receipt === order.id);
    if (!matching) return { providerOrderId: null, state: "provider-missing", paymentIds: [], authorizationExpired: false };
    if (!providerOrderAmountMatches(order, matching) ||
        !/^order_[A-Za-z0-9]+$/.test(matching.id)) {
      throw new Error("Provider order does not match the local checkout");
    }
    providerOrderId = matching.id;
    remoteOrder = matching;
    if (persistProviderOrderId) {
      // Link the receipt before reading payments so a concurrent capture webhook
      // can find this order instead of recording an unlinked replay.
      await db.update(productOrdersTable).set({
        razorpayOrderId: providerOrderId, updatedAt: new Date(),
      }).where(and(eq(productOrdersTable.id, order.id), isNull(productOrdersTable.razorpayOrderId)));
    }
  } else {
    remoteOrder = await razorpayRequest<RazorpayOrder>(`orders/${encodeURIComponent(providerOrderId)}`);
    if (remoteOrder.id !== providerOrderId || !providerOrderAmountMatches(order, remoteOrder)) {
      throw new Error("Provider order does not match the local checkout");
    }
  }

  const remote = await razorpayRequest<{ items: Array<{ id: string }> }>(
    `orders/${encodeURIComponent(providerOrderId)}/payments?count=100`,
  );
  if (!Array.isArray(remote.items)) throw new Error("Invalid provider payment listing");
  // A full page can hide a newer capture; keep the snapshot until a later,
  // complete reconciliation rather than treating a truncated list as empty.
  if (remote.items.length >= 100) {
    return { providerOrderId, state: "keep", paymentIds: [], authorizationExpired: false };
  }

  let state: RetentionPaymentState = remoteOrder?.status === "paid" ? "keep" : "scrub";
  if (remoteOrder && !["created", "attempted", "paid"].includes(remoteOrder.status)) {
    state = "keep";
  }
  const paymentIds: string[] = [];
  let authorizationExpired = false;
  for (const item of remote.items) {
    if (!/^pay_[A-Za-z0-9]+$/.test(item.id)) throw new Error("Invalid provider payment reference");
    const payment = await razorpayRequest<RazorpayPayment>(
      `payments/${encodeURIComponent(item.id)}${isRazorpayAffordabilityOrder(order) ? "?expand%5B%5D=offers" : ""}`,
    );
    const validationChecks = providerPaymentValidationChecks(order, remoteOrder ?? null, payment, item.id);
    const amountMatches = isRazorpayAffordabilityOrder(order)
      ? Boolean(remoteOrder && providerPaymentAmountMatches(order, remoteOrder, payment))
      : payment.amount === (remoteOrder?.amount ?? providerBaseAmount(order));
    if (payment.id !== item.id || payment.order_id !== providerOrderId ||
        !amountMatches || payment.currency !== order.currency) {
      logProductPaymentValidationFailure(order, payment, validationChecks);
      await alertCapturedPaymentValidationBlocked(
        order,
        payment,
        amountMatches ? "PAYMENT_MISMATCH" : "SHIPPING_TOTAL_MISMATCH",
      );
      throw new Error("Provider payment does not match the local checkout");
    }
    paymentIds.push(payment.id);
    const fullyRefundedUncapturedAuthorization = payment.status === "refunded" &&
      payment.captured === false && payment.amount_refunded >= payment.amount;
    if (fullyRefundedUncapturedAuthorization) {
      authorizationExpired = true;
    } else if (payment.status !== "failed") {
      state = "keep";
    }
  }
  return { providerOrderId, state, paymentIds, authorizationExpired };
}

async function recordProviderAuthorizationExpiry(orderId: string, now: Date): Promise<boolean> {
  return db.transaction(async tx => {
    const [current] = await tx.select().from(productOrdersTable)
      .where(eq(productOrdersTable.id, orderId)).for("update");
    if (!current || current.personalDataScrubbedAt ||
        !["PENDING", "AUTHORIZED", "FAILED", "REFUNDED"].includes(current.paymentStatus) ||
        current.businessId || current.campaignId || current.provisioningStatus !== "PENDING" ||
        current.leaseUntil || !current.businessDetails) return false;
    await tx.update(productOrdersTable).set({
      providerAuthorizationExpiredAt: current.providerAuthorizationExpiredAt ?? now,
      updatedAt: now,
    }).where(eq(productOrdersTable.id, orderId));
    return true;
  });
}

async function scrubAbandonedProductOrderPersonalData(
  orderId: string,
  now: Date,
  authorizationExpired: boolean,
): Promise<boolean> {
  return db.transaction(async tx => {
    const [current] = await tx.select().from(productOrdersTable)
      .where(eq(productOrdersTable.id, orderId)).for("update");
    if (!current || current.personalDataScrubbedAt ||
        !(
          (["PENDING", "FAILED"].includes(current.paymentStatus) && !current.paymentId) ||
          (authorizationExpired && current.paymentStatus === "REFUNDED" &&
            Boolean(current.paymentId) && Boolean(current.providerAuthorizationExpiredAt))
        ) || current.businessId || current.campaignId ||
        current.provisioningStatus !== "PENDING" || current.leaseUntil ||
        !current.businessDetails) return false;

    const [entitlement] = await tx.select({ businessId: productEntitlementsTable.businessId })
      .from(productEntitlementsTable).where(eq(productEntitlementsTable.orderId, orderId)).limit(1);
    if (entitlement) return false;

    const [scrubbed] = await tx.update(productOrdersTable).set({
      accessHash: null,
      inputHash: null,
      buyerEmail: null,
      buyerPhone: null,
      paymentEmail: null,
      businessDetails: null,
      shipping: null,
      personalDataScrubbedAt: now,
      ...(authorizationExpired ? { providerAuthorizationExpiredAt: current.providerAuthorizationExpiredAt ?? now } : {}),
      updatedAt: now,
    }).where(and(eq(productOrdersTable.id, orderId), isNull(productOrdersTable.personalDataScrubbedAt)))
      .returning({ id: productOrdersTable.id });
    return Boolean(scrubbed);
  });
}

/** Reconcile old unpaid checkouts first, then scrub only their personal snapshot.
 * The fixed batch ceiling and dry-run mode prevent accidental bulk deletion. */
export async function cleanupAbandonedProductOrderPersonalData(options: {
  now?: Date;
  batchSize?: number;
  dryRun?: boolean;
} = {}): Promise<{ examined: number; scrubbed: number; preserved: number; errors: number }> {
  const { now = new Date(), batchSize = ABANDONED_PRODUCT_ORDER_CLEANUP_BATCH_SIZE, dryRun = false } = options;
  if (!Number.isInteger(batchSize) || batchSize <= 0) {
    throw new RangeError("Product order cleanup batch size must be a positive integer");
  }
  const boundedBatchSize = Math.min(batchSize, ABANDONED_PRODUCT_ORDER_CLEANUP_BATCH_SIZE);
  const cutoff = new Date(now.getTime() - ABANDONED_PRODUCT_ORDER_RETENTION_DAYS * DAY_MS);
  const candidates = await db.select().from(productOrdersTable).where(and(
    lte(productOrdersTable.createdAt, cutoff),
    or(
      inArray(productOrdersTable.paymentStatus, ["PENDING", "AUTHORIZED", "FAILED"]),
      and(eq(productOrdersTable.paymentStatus, "REFUNDED"), isNotNull(productOrdersTable.providerAuthorizationExpiredAt)),
    ),
    eq(productOrdersTable.provisioningStatus, "PENDING"),
    or(
      isNull(productOrdersTable.paymentId),
      and(
        eq(productOrdersTable.paymentStatus, "REFUNDED"),
        isNotNull(productOrdersTable.providerAuthorizationExpiredAt),
      ),
    ),
    isNull(productOrdersTable.businessId),
    isNull(productOrdersTable.campaignId),
    isNull(productOrdersTable.personalDataScrubbedAt),
    isNull(productOrdersTable.leaseUntil),
    isNotNull(productOrdersTable.businessDetails),
  )).orderBy(productOrdersTable.createdAt).limit(boundedBatchSize);

  const result = { examined: candidates.length, scrubbed: 0, preserved: 0, errors: 0 };
  for (const order of candidates) {
    try {
      const provider = await inspectAbandonedOrderProviderState(order, !dryRun);
      if (provider.state === "keep") {
        if (!dryRun && provider.paymentIds.length) {
          // Current payment reads, not listing snapshots, determine payment state.
          const orderedPaymentIds = [...provider.paymentIds].sort((a, b) => a.localeCompare(b));
          for (const paymentId of orderedPaymentIds) await applyVerifiedPayment(order.id, paymentId);
        }
        result.preserved++;
        continue;
      }

      if (dryRun) {
        result.scrubbed++;
        continue;
      }
      if (provider.authorizationExpired &&
          !await recordProviderAuthorizationExpiry(order.id, now)) {
        result.preserved++;
        continue;
      }
      if (provider.paymentIds.length) {
        // A payment may have moved from authorized to failed since the last
        // webhook. Re-read each provider record before deciding to scrub.
        const orderedPaymentIds = [...provider.paymentIds].sort((a, b) => a.localeCompare(b));
        for (const paymentId of orderedPaymentIds) await applyVerifiedPayment(order.id, paymentId);
      }
      if (await scrubAbandonedProductOrderPersonalData(order.id, now, provider.authorizationExpired)) result.scrubbed++;
      else result.preserved++;
    } catch {
      // Provider errors and inconsistent state are fail-closed; leave details
      // intact for a later reconciliation. Do not log payment or buyer data.
      result.errors++;
    }
  }
  return result;
}

export async function listProductOrders(
  actorId: string,
  page = 1,
  search = "",
  productId?: "QR_PDF" | "NFC_STANDEE",
) {
  await requirePlatformBusinessAccess(actorId);
  const normalizedSearch = search.trim();
  const escaped = `%${normalizedSearch.replace(/[\\%_]/g, "\\$&")}%`;
  const digits = normalizedSearch.replace(/\D/g, "");
  const phonePattern = `%${digits}%`;
  const searchFilter = normalizedSearch
    ? or(
      ilike(productOrdersTable.id, escaped),
      ilike(productOrdersTable.orderReference, escaped),
      ilike(productOrdersTable.buyerEmail, escaped),
      ilike(productOrdersTable.paymentEmail, escaped),
      sql`${productOrdersTable.businessDetails}->>'name' ILIKE ${escaped}`,
      sql`${productOrdersTable.shipping}->>'recipient' ILIKE ${escaped}`,
      sql`${productOrdersTable.shipping}->>'postalCode' ILIKE ${escaped}`,
      ...(digits.length >= 3 ? [
        sql`regexp_replace(coalesce(${productOrdersTable.buyerPhone}, ''), '[^0-9]', '', 'g') LIKE ${phonePattern}`,
        sql`regexp_replace(coalesce(${productOrdersTable.businessDetails}->>'phone', ''), '[^0-9]', '', 'g') LIKE ${phonePattern}`,
        sql`regexp_replace(coalesce(${productOrdersTable.shipping}->>'phone', ''), '[^0-9]', '', 'g') LIKE ${phonePattern}`,
      ] : []),
    )
    : undefined;
  const visibilityFilter = normalizedSearch
    ? searchFilter
    : or(
      gt(productOrdersTable.createdAt, new Date(Date.now() - DAY_MS)),
      notInArray(productOrdersTable.paymentStatus, ["PENDING", "FAILED"]),
    );
  const where = and(
    productId ? eq(productOrdersTable.productId, productId) : undefined,
    visibilityFilter,
  );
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
    if (input.fulfilmentStatus === "SHIPPED" && !order.shipping) {
      throw new PlatformBusinessError(409, "SHIPPING_DETAILS_REQUIRED", "Shipping address is missing from the Razorpay order.");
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

export async function resendProductOrderEmail(
  actorId: string,
  id: string,
  input: { recipientEmail: string; customerConfirmed: boolean },
  sender?: ProductOrderEmailSender,
) {
  await requirePlatformBusinessAccess(actorId);
  if (input.customerConfirmed !== true) {
    throw new PlatformBusinessError(400, "CUSTOMER_CONFIRMATION_REQUIRED", "Confirm that the customer authorized this email address.");
  }
  const recipientEmail = normalizeProductOrderEmail(input.recipientEmail);
  if (!recipientEmail) {
    throw new PlatformBusinessError(400, "INVALID_BUYER_EMAIL", "Enter a valid recipient email address.");
  }

  const [order] = await db.select().from(productOrdersTable).where(eq(productOrdersTable.id, id)).limit(1);
  if (!order) throw notFound();
  if (order.paymentStatus !== "PAID" || order.provisioningStatus !== "READY" || order.personalDataScrubbedAt) {
    throw new PlatformBusinessError(409, "ORDER_NOT_READY", "Only verified, configured paid orders can receive the campaign email.");
  }
  if (order.emailStatus === "SENDING") {
    throw new PlatformBusinessError(409, "EMAIL_SEND_IN_PROGRESS", "An email send is already in progress for this order.");
  }

  await sendProductOrderConfirmationEmail(id, sender, {
    force: true,
    recipientEmail,
    actorId,
  });
  return adminView(await loadProductOrder(id));
}
