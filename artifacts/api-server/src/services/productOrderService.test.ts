import assert from "node:assert/strict";
import { createHash, createHmac, randomBytes, randomUUID } from "node:crypto";
import { before, after, test } from "node:test";
import express from "express";
import type { Server } from "node:http";
import { clerkClient } from "@clerk/express";
import { Webhook } from "standardwebhooks";
import { and, count, eq, gte, inArray, lte, or } from "drizzle-orm";
import {
  db, pool, productOrdersTable, productOrderEmailEventsTable, productEntitlementsTable, productPaymentEventsTable,
  productOrderRecoveryChallengesTable, productOrderRecoveryGrantsTable,
  productPaymentValidationAlertsTable,
  businessesTable, campaignsTable, keywordsTable, organizationsTable, usersTable,
  platformBusinessWorkspaceTable, platformBusinessAuditTable, platformBusinessStaffTable,
  publicReviewUsageAccountsTable, reviewGenerationReservationsTable,
  publicReviewUsagePeriodsTable,
} from "@workspace/db";
import { openrouter } from "@workspace/integrations-openrouter-ai";
import type { ProductOrderInput, ProductCheckout, ProductOrderStatus } from "@workspace/api-zod";
import { setRateLimitStoreForTesting } from "../middlewares/rateLimit";
import { generatePublicReview } from "./publicReviewService";
import { hasLifetimeReviewEntitlement } from "./productEntitlementService";
import {
  ABANDONED_PRODUCT_ORDER_CLEANUP_BATCH_SIZE,
  CAPTURED_PAYMENT_ALERTS_PER_HOUR,
  cleanupAbandonedProductOrderPersonalData,
  createProductOrder,
  applyVerifiedPayment,
  listProductOrders,
  monitorUnconfirmedProductPayments,
  PRODUCT_PAYMENT_RECONCILIATION_BATCH_SIZE,
  PRODUCT_PAYMENT_RECONCILIATION_RETRY_MS,
  provisionProductOrder,
  reconcileProductOrder,
  requestProductOrderRecovery,
  verifyProductOrderRecovery,
  PRODUCT_ORDER_RECOVERY_MAX_CODE_ATTEMPTS,
  retryProductOrder,
  resendProductOrderEmail,
  updateProductFulfilment,
} from "./productOrderService";
import { sendProductOrderConfirmationEmail, type ProductOrderEmailPayload } from "./productOrderEmailService";
import { productOffer } from "./productCatalog";
import { getProductOfferSettings, updateProductOfferSettings } from "./productOfferSettingsService";
import { validSignature } from "./razorpayService";

const run = randomUUID();
// Synthetic credentials exclusively inside this test process.
process.env.NODE_ENV = "test";
// Product-offer tests must not inherit the development preview's test offer.
delete process.env.RAZORPAY_TEST_AFFORDABILITY_OFFER_ID;
process.env.RAZORPAY_KEY_ID = "rzp_test_fixture";
process.env.RAZORPAY_KEY_SECRET = "fixture-api-secret";
process.env.RAZORPAY_WEBHOOK_SECRET = "fixture-webhook-secret";
process.env.SESSION_SECRET = "test-only-product-order-recovery-hmac-secret";
process.env.SUPER_ADMIN_EMAILS = `qr-admin-${run}@example.com`;
const originalFetch = globalThis.fetch;
const originalAI = openrouter.chat.completions.create;
type CreateEmail = typeof clerkClient.emails.create;
type EmailPayload = Parameters<CreateEmail>[0];
const originalClerkCreateEmail = clerkClient.emails.create.bind(clerkClient.emails);
const originalResendWebhookSecret = process.env.RESEND_WEBHOOK_SECRET;
const resendWebhookSecret = `whsec_${Buffer.from("fixture-resend-webhook-secret").toString("base64")}`;
process.env.RESEND_WEBHOOK_SECRET = resendWebhookSecret;
const operatorAlertEmails: EmailPayload[] = [];
const orders = new Map<string, {
  id: string; amount: number; currency: string; receipt: string; status: string;
  line_items_total?: number; shipping_fee?: number; cod_fee?: number;
  line_items?: Array<{ price: number; offer_price: number }>;
  offers?: string[];
  promotions?: Array<{ code?: string; type?: string; value?: number; reference_id?: string }>;
  customer_details?: { contact?: string; email?: string; shipping_address?: {
    city: string; contact: string; country: string; line1: string; line2: string;
    name: string; state: string; zipcode: string;
  } };
}>();
const payments = new Map<string, { id: string; order_id: string; amount: number; currency: string; status: string; captured: boolean; amount_refunded: number; email: string; offers?: { count: number; items: Array<{ id: string }> } }>();
const inputs: ProductOrderInput[] = [];
const localIds: string[] = [];
const extraBusinessIds: string[] = [];
const eventIds: string[] = [];
const expandedOfferReads = new Set<string>();
const emailEventIds: string[] = [];
const recoveryChallengeIds: string[] = [];
let adminId: string, staffId: string, ownerId: string, orgId: string;
let priorWorkspaceId: string | undefined;
let server: Server, base: string;
let pdf: ProductCheckout, standee: ProductCheckout;
let pdfPayment: ReturnType<typeof makePayment>;
let providerUnavailable = false;
let ambiguousCreate = false;
let captureOnSecondPaymentRead: { id: string; reads: number } | null = null;
const restoreLimiter = setRateLimitStoreForTesting({ async increment(_key, ttlMs) { return { count: 1, ttlMs }; } });

function input(productId: "QR_PDF" | "NFC_STANDEE" = "QR_PDF", track = true): ProductOrderInput {
  const value: ProductOrderInput = {
    requestId: randomUUID(), accessToken: randomBytes(32).toString("hex"),
    productId, buyerEmail: `buyer-${run}@example.com`, buyerPhone: "+91911112222", acceptedTerms: true,
    business: { name: `Checkout fixture ${randomUUID()}`, category: "Cafe", phone: "+919876543210",
      googlePlaceId: `fixture-${randomUUID()}`, address: "Client address must be ignored",
      businessCategory: "Food and Beverage", businessSubcategory: "Cafe",
      productKeywords: ["Espresso"], experienceKeywords: ["Drink taste"],
      website: "https://example.com" },
  };
  if (track) inputs.push(value);
  return value;
}
function makePayment(checkout: ProductCheckout, status = "captured") {
  const p = { id: `pay_${randomBytes(8).toString("hex")}`, order_id: checkout.razorpayOrderId,
    amount: checkout.order.amount, currency: "INR", status, captured: status === "captured",
    amount_refunded: 0, email: `payment-${run}@example.com` };
  payments.set(p.id, p);
  const remoteOrder = orders.get(checkout.razorpayOrderId);
  if (remoteOrder) {
    const shippingFee = checkout.order.shippingAmount;
    orders.set(remoteOrder.id, {
      ...remoteOrder, amount: checkout.order.amount, status: status === "captured" ? "paid" : "attempted",
      ...(checkout.order.productId === "NFC_STANDEE" ? {
        line_items_total: checkout.order.amount - shippingFee, shipping_fee: shippingFee, cod_fee: 0,
        customer_details: { contact: "+919876543210", email: `payment-${run}@example.com`, shipping_address: {
          city: "Jaipur", contact: "+919876543210", country: "in", line1: "42 Test Road", line2: "",
          name: "Test buyer", state: "Rajasthan", zipcode: "302001",
        } },
      } : {}),
    });
  }
  return p;
}
async function create(value = input()) {
  const checkout = await createProductOrder(value);
  localIds.push(checkout.order.id);
  return checkout as unknown as ProductCheckout;
}
async function req(path: string, data?: unknown, actor?: string) {
  return originalFetch(`${base}${path}`, { method: data === undefined ? "GET" : "POST",
    headers: { "Content-Type": "application/json", ...(actor ? { "x-test-user": actor } : {}) },
    ...(data === undefined ? {} : { body: JSON.stringify(data) }) });
}
async function verify(checkout: ProductCheckout, token: string, payment: ReturnType<typeof makePayment>, signature?: string) {
  return req(`/product-orders/${checkout.order.id}/verify`, {
    accessToken: token, razorpayOrderId: checkout.razorpayOrderId, razorpayPaymentId: payment.id,
    razorpaySignature: signature ?? createHmac("sha256", "fixture-api-secret").update(`${checkout.razorpayOrderId}|${payment.id}`).digest("hex"),
  });
}
before(async () => {
  const [ws] = await db.select().from(platformBusinessWorkspaceTable);
  priorWorkspaceId = ws?.organizationId;
  const [org] = await db.insert(organizationsTable).values({ name: "QR test agency", slug: `qr-test-${run}`, aiQuota: 0 }).returning();
  orgId = org.id;
  for (const [role, email] of [["SUPER_ADMIN", process.env.SUPER_ADMIN_EMAILS!], ["OWNER", `staff-${run}@example.com`], ["OWNER", `owner-${run}@example.com`]] as const) {
    const [u] = await db.insert(usersTable).values({ name: "QR fixture", email, role,
      organizationId: role === "SUPER_ADMIN" ? null : orgId, clerkUserId: `fixture_${randomUUID()}` }).returning();
    if (role === "SUPER_ADMIN") adminId = u.id; else if (!staffId) staffId = u.id; else ownerId = u.id;
  }
  await db.insert(platformBusinessStaffTable).values({ userId: staffId, grantedBy: adminId });
  clerkClient.emails.create = (async (payload: EmailPayload) => {
    operatorAlertEmails.push(payload);
    return {} as Awaited<ReturnType<CreateEmail>>;
  }) as CreateEmail;
  globalThis.fetch = async (url, init) => {
    const parsed = new URL(String(url));
    if (parsed.hostname === "places.googleapis.com") {
      const placeId = decodeURIComponent(parsed.pathname.split("/").at(-1) ?? "");
      return Response.json({
        id: placeId,
        displayName: { text: "Checkout fixture" },
        primaryTypeDisplayName: { text: "Cafe" },
        formattedAddress: "Google Test Address",
      });
    }
    if (parsed.hostname !== "api.razorpay.com") throw new Error("Unexpected external network request in test");
    if (providerUnavailable) throw new Error("fixture network failure");
    const path = parsed.pathname.replace("/v1/", "");
    let result: unknown;
    if (path === "orders" && init?.method === "POST") {
      const body = JSON.parse(String(init.body));
      const remote = { id: `order_${randomBytes(8).toString("hex")}`, status: "created", ...body };
      assert.equal(body.partial_payment, false);
      assert.ok(!("accessToken" in body.notes));
      if (body.line_items_total !== undefined) {
        assert.equal(body.line_items_total, body.amount);
        assert.equal(body.line_items.length, 1);
        if (body.notes.product === "NFC_STANDEE") {
          assert.match(body.line_items[0].image_url, /^https:\/\/.+\/api\/storage\/public-objects\/product-offer\/.+\?inline=true$/);
        }
      }
      orders.set(remote.id, remote); result = remote;
      if (ambiguousCreate) {
        ambiguousCreate = false;
        throw new Error("fixture timeout after provider order creation");
      }
    } else if (path === "orders") result = { items: [...orders.values()].filter(o => o.receipt === parsed.searchParams.get("receipt")) };
    else if (path.startsWith("orders/") && path.endsWith("/payments")) result = {
      items: [...payments.values()].filter(p => p.order_id === path.split("/")[1]).map(payment => ({ ...payment })),
    };
    else if (path.startsWith("orders/")) result = orders.get(path.split("/")[1]);
    else if (path.startsWith("payments/")) {
      const paymentId = path.split("/")[1];
      const currentPayment = payments.get(paymentId);
      if (currentPayment?.offers && parsed.searchParams.get("expand[]") !== "offers") {
        const { offers: _offers, ...unexpandedPayment } = currentPayment;
        result = unexpandedPayment;
      } else {
        if (currentPayment?.offers) expandedOfferReads.add(paymentId);
        result = currentPayment;
      }
      if (captureOnSecondPaymentRead?.id === paymentId) {
        captureOnSecondPaymentRead.reads += 1;
        if (captureOnSecondPaymentRead.reads === 2 && currentPayment) {
          const captured = { ...currentPayment, status: "captured", captured: true, amount_refunded: 0 };
          payments.set(paymentId, captured);
          const remoteOrder = orders.get(captured.order_id);
          if (remoteOrder) orders.set(remoteOrder.id, { ...remoteOrder, status: "paid" });
          result = captured;
        }
      }
    }
    else throw new Error(`Unexpected provider path ${path}`);
    return Response.json(result ?? {}, { status: result ? 200 : 404 });
  };
  const { default: routes } = await import("../routes/productOrders");
  const { razorpayWebhook } = await import("../routes/razorpayWebhook");
  const { resendEmailWebhook } = await import("../routes/resendEmailWebhook");
  const app = express();
  app.post("/webhook", express.raw({ type: "application/json" }), razorpayWebhook);
  app.post("/resend-email-webhook", express.raw({ type: "application/json" }), resendEmailWebhook);
  app.use(express.json());
  app.use(async (req, _res, next) => {
    const userId = req.header("x-test-user");
    const [user] = userId ? await db.select().from(usersTable).where(eq(usersTable.id, userId)) : [];
    Object.assign(req, { auth: Object.assign(() => ({ userId: user?.clerkUserId ?? null, tokenType: "session_token" }),
      { [Symbol.for("@clerk/express.auth")]: true }), log: { warn() {}, info() {}, error() {} } });
    next();
  });
  app.use(routes);
  const { default: adminRoutes } = await import("../routes/admin");
  app.use(adminRoutes);
  const { default: publicRedirectRoutes } = await import("../routes/publicRedirect");
  app.use(publicRedirectRoutes);
  server = app.listen(0);
  await new Promise<void>(resolve => server.once("listening", resolve));
  const address = server.address(); assert.ok(address && typeof address !== "string");
  base = `http://127.0.0.1:${address.port}`;
});
after(async () => {
  globalThis.fetch = originalFetch; openrouter.chat.completions.create = originalAI; restoreLimiter();
  clerkClient.emails.create = originalClerkCreateEmail;
  if (originalResendWebhookSecret === undefined) delete process.env.RESEND_WEBHOOK_SECRET;
  else process.env.RESEND_WEBHOOK_SECRET = originalResendWebhookSecret;
  server?.close();
  const orderFilters = [
    ...(inputs.length ? [inArray(productOrdersTable.requestId, inputs.map(i => i.requestId))] : []),
    ...(localIds.length ? [inArray(productOrdersTable.id, localIds)] : []),
  ];
  const testRows = orderFilters.length
    ? await db.select().from(productOrdersTable).where(or(...orderFilters))
    : [];
  const ids = testRows.map(r => r.id), businessIds = testRows.flatMap(r => r.businessId ? [r.businessId] : []);
  if (ids.length) {
    await db.delete(productOrderEmailEventsTable).where(inArray(productOrderEmailEventsTable.orderId, ids));
    await db.delete(productPaymentValidationAlertsTable).where(inArray(productPaymentValidationAlertsTable.orderId, ids));
    await db.delete(productEntitlementsTable).where(inArray(productEntitlementsTable.orderId, ids));
    await db.delete(productOrdersTable).where(inArray(productOrdersTable.id, ids));
    await db.delete(platformBusinessAuditTable).where(inArray(platformBusinessAuditTable.targetId, [...ids, ...businessIds]));
    await db.delete(reviewGenerationReservationsTable).where(inArray(reviewGenerationReservationsTable.campaignId, testRows.flatMap(r => r.campaignId ? [r.campaignId] : [])));
    if (businessIds.length) await db.delete(businessesTable).where(inArray(businessesTable.id, businessIds));
  }
  if (emailEventIds.length) {
    await db.delete(productOrderEmailEventsTable).where(inArray(productOrderEmailEventsTable.providerEventId, emailEventIds));
  }
  if (eventIds.length) await db.delete(productPaymentEventsTable).where(inArray(productPaymentEventsTable.id, eventIds));
  if (recoveryChallengeIds.length) {
    await db.delete(productOrderRecoveryChallengesTable)
      .where(inArray(productOrderRecoveryChallengesTable.id, recoveryChallengeIds));
  }
  await db.delete(usersTable).where(inArray(usersTable.id, [adminId, staffId, ownerId]));
  await db.delete(organizationsTable).where(eq(organizationsTable.id, orgId));
  if (!priorWorkspaceId) {
    const [ws] = await db.select().from(platformBusinessWorkspaceTable);
    if (ws && !(await db.select().from(businessesTable).where(eq(businessesTable.organizationId, ws.organizationId)).limit(1)).length) {
      await db.delete(platformBusinessWorkspaceTable).where(eq(platformBusinessWorkspaceTable.organizationId, ws.organizationId));
      await db.delete(organizationsTable).where(eq(organizationsTable.id, ws.organizationId));
    }
  }
  await pool.end();
});

test("catalog exact totals and no unapproved live/test production checkout", () => {
  const testEnv = { ...process.env, NODE_ENV: "test", RAZORPAY_KEY_ID: "rzp_test_fixture" };
  assert.deepEqual(productOffer(testEnv).products.map(p => p.total), [99900, 149900]);
  assert.equal(productOffer(testEnv).shippingArea, "India only");
  const productionEnv = { ...testEnv, NODE_ENV: "production", RAZORPAY_KEY_ID: "rzp_live_fixture" };
  assert.equal(productOffer(productionEnv).checkoutEnabled, false);
  const developmentLiveEnv = {
    ...productionEnv, NODE_ENV: "development",
    RAZORPAY_TEST_KEY_ID: undefined, RAZORPAY_TEST_KEY_SECRET: undefined, RAZORPAY_TEST_WEBHOOK_SECRET: undefined,
  };
  assert.equal(productOffer(developmentLiveEnv).mode, "UNAVAILABLE", "development must ignore shared live credentials");
  const isolatedTestEnv = {
    ...developmentLiveEnv, RAZORPAY_TEST_KEY_ID: "rzp_test_isolated",
    RAZORPAY_TEST_KEY_SECRET: "isolated-api-secret", RAZORPAY_TEST_WEBHOOK_SECRET: "isolated-webhook-secret",
  };
  assert.equal(productOffer(isolatedTestEnv).mode, "TEST");
  assert.equal(productOffer(isolatedTestEnv).checkoutEnabled, true);
  const sandboxOffer = productOffer({
    ...isolatedTestEnv,
    RAZORPAY_TEST_AFFORDABILITY_OFFER_ID: "offer_testfixture",
  });
  assert.deepEqual(sandboxOffer.products.map(p => p.total), [99900, 149900]);
  assert.equal("promotion" in sandboxOffer, false);
  assert.equal(sandboxOffer.affordabilityOffer?.offerId, "offer_testfixture");
  assert.equal(sandboxOffer.affordabilityOffer?.discountAmount, 20000);
  assert.equal(sandboxOffer.razorpayKeyId, "rzp_test_isolated");
  const nativeOffer = productOffer({
    ...developmentLiveEnv, NODE_ENV: "production", RAZORPAY_CHECKOUT_ENABLED: "true",
  });
  assert.deepEqual(nativeOffer.affordabilityOffer?.offerIds, ["offer_U2muEsRyFfU1R4"]);
  assert.equal(nativeOffer.affordabilityOffer?.offerId, "offer_U2muEsRyFfU1R4");
  assert.equal(nativeOffer.affordabilityOffer?.discountAmount, 20000);
  assert.equal(nativeOffer.razorpayKeyId, developmentLiveEnv.RAZORPAY_KEY_ID);
});

test("buyer contact, consent, and business details are server enforced; business phone is optional", async () => {
  const valid = input("NFC_STANDEE");
  for (const patch of [{ acceptedTerms: false },
    { business: { ...valid.business, name: "" } }]) {
    const r = await req("/product-orders", { ...valid, ...patch }); assert.equal(r.status, 400);
  }
  const missingProfile = input("QR_PDF", false);
  delete missingProfile.business.businessCategory;
  const mismatchedProfile = input("QR_PDF", false);
  mismatchedProfile.business.businessSubcategory = "Gym";
  const OtherWithPreset = input("QR_PDF", false);
  OtherWithPreset.business.businessCategory = "Other";
  OtherWithPreset.business.businessSubcategory = "Cafe";
  OtherWithPreset.business.productKeywords = [];
  OtherWithPreset.business.experienceKeywords = [];
  assert.equal((await req("/product-orders", missingProfile)).status, 400);
  assert.equal((await req("/product-orders", mismatchedProfile)).status, 400);
  assert.equal((await req("/product-orders", OtherWithPreset)).status, 400);
  assert.equal((await req("/product-orders", { ...valid, buyerEmail: undefined })).status, 400);
  assert.equal((await req("/product-orders", { ...valid, buyerPhone: undefined })).status, 400);
  assert.equal((await req("/product-orders", { ...valid, buyerEmail: "void@razorpay.com" })).status, 400);
  assert.equal((await req("/product-orders", { ...valid, buyerPhone: "not a phone" })).status, 400);
  assert.equal((await req("/product-orders", valid)).status, 200);
  const data = input();
  const response = await req("/product-orders", { ...data, amount: 1 });
  assert.equal(response.status, 200);
  pdf = await response.json() as ProductCheckout;
  localIds.push(pdf.order.id);
  assert.equal(pdf.order.amount, 99900);
  assert.equal((await db.select().from(businessesTable).where(eq(businessesTable.id, pdf.order.id))).length, 0);
  assert.equal((await db.select().from(productEntitlementsTable).where(eq(productEntitlementsTable.orderId, pdf.order.id))).length, 0);
  const [savedOrder] = await db.select().from(productOrdersTable).where(eq(productOrdersTable.id, pdf.order.id));
  assert.equal(savedOrder.buyerEmail, data.buyerEmail);
  assert.equal(savedOrder.buyerPhone, data.buyerPhone);
  assert.match(savedOrder.orderReference, /^[A-Z0-9]{11}$/);
  const savedBusiness = (await db.select().from(productOrdersTable).where(eq(productOrdersTable.id, pdf.order.id)))[0].businessDetails as {
    address: string; businessCategory: string; businessSubcategory: string;
    productKeywords: string[]; experienceKeywords: string[];
  };
  assert.equal(savedBusiness.address, "Google Test Address", "submitted address must not override Google Places");
  assert.equal(savedBusiness.businessCategory, "Food and Beverage");
  assert.equal(savedBusiness.businessSubcategory, "Cafe");
  assert.deepEqual(savedBusiness.productKeywords, ["Espresso"]);
  assert.deepEqual(savedBusiness.experienceKeywords, ["Drink taste"]);
  const noBusinessPhone = input("QR_PDF", false);
  noBusinessPhone.business.phone = null;
  const noPhoneCheckout = await create(noBusinessPhone);
  const [noPhoneOrder] = await db.select().from(productOrdersTable).where(eq(productOrdersTable.id, noPhoneCheckout.order.id));
  assert.equal((noPhoneOrder.businessDetails as { phone?: string | null }).phone, null);
});
test("retries use one local/provider order and reject changed details or credentials", async () => {
  const data = inputs[1];
  const repeated = await createProductOrder(data);
  assert.equal(repeated.order.id, pdf.order.id);
  assert.equal(repeated.razorpayOrderId, pdf.razorpayOrderId);
  await assert.rejects(createProductOrder({ ...data, business: { ...data.business, name: "Changed business" } }), /saved details/);
  await assert.rejects(createProductOrder({ ...data, accessToken: "0".repeat(64) }), /not found/);
  const row = (await db.select().from(productOrdersTable).where(eq(productOrdersTable.id, pdf.order.id)))[0];
  assert.notEqual(row.accessHash, data.accessToken);
  const status = await req(`/product-orders/${pdf.order.id}/status`, { accessToken: data.accessToken });
  const body = await status.json() as Record<string, unknown>;
  assert.equal(body.paymentStatus, "PENDING");
  for (const key of ["buyerEmail", "buyerPhone", "shipping", "accessHash", "paymentEmail"]) assert.ok(!(key in body));
  assert.equal((await req(`/product-orders/${pdf.order.id}/status`, { accessToken: "0".repeat(64) })).status, 404);
});

test("email recovery hides order existence, filters payment states, and resumes only the same Razorpay order", async () => {
  const recoveryEmail = `recover-${randomUUID()}@example.com`;
  const pendingInput = { ...input(), buyerEmail: recoveryEmail };
  const pending = await create(pendingInput);
  const failed = await create({ ...input(), buyerEmail: recoveryEmail });
  const authorized = await create({ ...input(), buyerEmail: recoveryEmail });
  const paid = await create({ ...input(), buyerEmail: recoveryEmail });
  const refunded = await create({ ...input(), buyerEmail: recoveryEmail });
  const expired = await create({ ...input(), buyerEmail: recoveryEmail });
  const ambiguous = await create({ ...input(), buyerEmail: recoveryEmail });
  const providerPaid = await create({ ...input(), buyerEmail: recoveryEmail });
  await db.update(productOrdersTable).set({ paymentStatus: "FAILED" }).where(eq(productOrdersTable.id, failed.order.id));
  await db.update(productOrdersTable).set({ paymentStatus: "AUTHORIZED" }).where(eq(productOrdersTable.id, authorized.order.id));
  await db.update(productOrdersTable).set({ paymentStatus: "PAID" }).where(eq(productOrdersTable.id, paid.order.id));
  await db.update(productOrdersTable).set({ paymentStatus: "REFUNDED" }).where(eq(productOrdersTable.id, refunded.order.id));
  await db.update(productOrdersTable).set({
    personalDataScrubbedAt: new Date(),
    buyerEmail: null,
    paymentEmail: null,
  }).where(eq(productOrdersTable.id, expired.order.id));
  const paidProviderOrder = orders.get(providerPaid.razorpayOrderId)!;
  orders.set(providerPaid.razorpayOrderId, { ...paidProviderOrder, status: "paid" });
  makePayment(failed, "failed");
  const unknownPayment = {
    id: `pay_${randomBytes(8).toString("hex")}`,
    order_id: ambiguous.razorpayOrderId,
    amount: ambiguous.order.amount,
    currency: "INR",
    status: "created",
    captured: false,
    amount_refunded: 0,
    email: recoveryEmail,
  };
  payments.set(unknownPayment.id, unknownPayment);

  const knownResponse = await req("/product-orders/recovery/challenges", { email: recoveryEmail });
  const unknownResponse = await req("/product-orders/recovery/challenges", { email: `unknown-${randomUUID()}@example.com` });
  assert.equal(knownResponse.status, 202);
  assert.equal(unknownResponse.status, 202);
  const knownBody = await knownResponse.json() as { challengeId: string; message: string };
  const unknownBody = await unknownResponse.json() as { challengeId: string; message: string };
  recoveryChallengeIds.push(knownBody.challengeId, unknownBody.challengeId);
  assert.equal(knownBody.message, unknownBody.message);

  const sentCodes: Array<{ email: string; code: string }> = [];
  const challenge = await requestProductOrderRecovery(recoveryEmail, async (email, code) => {
    sentCodes.push({ email, code });
  });
  recoveryChallengeIds.push(challenge.challengeId);
  assert.equal(sentCodes.at(-1)?.email, recoveryEmail);
  const [persistedChallenge] = await db.select().from(productOrderRecoveryChallengesTable)
    .where(eq(productOrderRecoveryChallengesTable.id, challenge.challengeId));
  assert.notEqual(persistedChallenge.emailHash, recoveryEmail);
  assert.notEqual(persistedChallenge.codeHash, sentCodes.at(-1)?.code);

  const recovered = await verifyProductOrderRecovery(challenge.challengeId, sentCodes.at(-1)!.code);
  const recoveredIds = recovered.orders.map(order => order.id);
  assert.ok(recoveredIds.includes(pending.order.id));
  assert.ok(recoveredIds.includes(failed.order.id));
  assert.ok(recoveredIds.includes(providerPaid.order.id), "list state is only a candidate; resume checks the provider again");
  for (const ineligible of [authorized, paid, refunded, expired]) {
    assert.ok(!recoveredIds.includes(ineligible.order.id));
  }
  assert.ok(recovered.orders.every(order => order.paymentStatus === "PENDING" || order.paymentStatus === "FAILED"));
  await assert.rejects(
    verifyProductOrderRecovery(challenge.challengeId, sentCodes.at(-1)!.code),
    /invalid or expired/,
  );

  const recoveredPending = recovered.orders.find(order => order.id === pending.order.id)!;
  const [persistedGrant] = await db.select().from(productOrderRecoveryGrantsTable)
    .where(eq(productOrderRecoveryGrantsTable.orderId, pending.order.id));
  assert.notEqual(persistedGrant.tokenHash, recoveredPending.recoveryToken);
  assert.ok(persistedGrant.expiresAt.getTime() > Date.now());

  const statusResponse = await req(`/product-orders/${pending.order.id}/status`, {
    accessToken: recoveredPending.recoveryToken,
  });
  assert.equal(statusResponse.status, 200);
  const providerOrderCount = orders.size;
  const resumeResponse = await req(`/product-orders/${pending.order.id}/recovery/resume`, {
    recoveryToken: recoveredPending.recoveryToken,
  });
  assert.equal(resumeResponse.status, 200);
  const resumed = await resumeResponse.json() as ProductCheckout;
  assert.equal(resumed.order.id, pending.order.id);
  assert.equal(resumed.razorpayOrderId, pending.razorpayOrderId);
  assert.equal(orders.size, providerOrderCount, "recovery must not create another provider order");
  const failedRecovery = recovered.orders.find(order => order.id === failed.order.id)!;
  const failedResume = await req(`/product-orders/${failed.order.id}/recovery/resume`, {
    recoveryToken: failedRecovery.recoveryToken,
  });
  assert.equal(failedResume.status, 200, "all-failed provider attempts may resume the same order");
  assert.equal((await failedResume.json() as ProductCheckout).razorpayOrderId, failed.razorpayOrderId);
  const ambiguousRecovery = recovered.orders.find(order => order.id === ambiguous.order.id)!;
  assert.equal((await req(`/product-orders/${ambiguous.order.id}/recovery/resume`, {
    recoveryToken: ambiguousRecovery.recoveryToken,
  })).status, 409, "an unknown provider payment state must fail closed");
  const providerPaidRecovery = recovered.orders.find(order => order.id === providerPaid.order.id)!;
  assert.equal((await req(`/product-orders/${providerPaid.order.id}/recovery/resume`, {
    recoveryToken: providerPaidRecovery.recoveryToken,
  })).status, 409, "a paid Razorpay order must fail closed even if local state lags");

  await db.update(productOrderRecoveryGrantsTable)
    .set({ expiresAt: new Date(Date.now() - 1000) })
    .where(eq(productOrderRecoveryGrantsTable.tokenHash, createHash("sha256").update(recoveredPending.recoveryToken).digest("hex")));
  assert.equal((await req(`/product-orders/${pending.order.id}/status`, {
    accessToken: recoveredPending.recoveryToken,
  })).status, 404);

  const sendsBeforeLimit = sentCodes.length;
  for (let i = 0; i < 3; i++) {
    const next = await requestProductOrderRecovery(recoveryEmail, async (_email, code) => {
      sentCodes.push({ email: recoveryEmail, code });
    });
    recoveryChallengeIds.push(next.challengeId);
  }
  assert.equal(sentCodes.length - sendsBeforeLimit, 1, "only three codes per email are delivered in an hour");
});

test("order recovery codes enforce the per-challenge attempt limit", async () => {
  const expired = await requestProductOrderRecovery(`expired-${randomUUID()}@example.com`);
  recoveryChallengeIds.push(expired.challengeId);
  await db.update(productOrderRecoveryChallengesTable)
    .set({ expiresAt: new Date(Date.now() - 1000) })
    .where(eq(productOrderRecoveryChallengesTable.id, expired.challengeId));
  await assert.rejects(verifyProductOrderRecovery(expired.challengeId, "000000"), /invalid or expired/);

  const challenge = await requestProductOrderRecovery(`missing-${randomUUID()}@example.com`);
  recoveryChallengeIds.push(challenge.challengeId);
  for (let attempt = 0; attempt < PRODUCT_ORDER_RECOVERY_MAX_CODE_ATTEMPTS; attempt++) {
    await assert.rejects(verifyProductOrderRecovery(challenge.challengeId, "999999"), /invalid or expired/);
  }
  const [row] = await db.select().from(productOrderRecoveryChallengesTable)
    .where(eq(productOrderRecoveryChallengesTable.id, challenge.challengeId));
  assert.equal(row.attempts, PRODUCT_ORDER_RECOVERY_MAX_CODE_ATTEMPTS);
  await assert.rejects(verifyProductOrderRecovery(challenge.challengeId, "000000"), /invalid or expired/);
});

test("invalid signatures, wrong amount/order/currency cannot provision", async () => {
  pdfPayment = makePayment(pdf);
  assert.equal((await verify(pdf, inputs[1].accessToken, pdfPayment, "0".repeat(64))).status, 400);
  assert.equal(validSignature("message", "short", "key"), false);
  for (const patch of [{ amount: 1 }, { currency: "USD" }, { order_id: "order_wrong" }]) {
    payments.set(pdfPayment.id, { ...pdfPayment, ...patch });
    assert.equal((await verify(pdf, inputs[1].accessToken, pdfPayment)).status, 400);
  }
  payments.set(pdfPayment.id, pdfPayment);
});
test("authorization waits for capture, then repeated verification provisions exactly once", async () => {
  pdfPayment.status = "authorized"; pdfPayment.captured = false;
  const pending = await verify(pdf, inputs[1].accessToken, pdfPayment);
  assert.equal((await pending.json() as ProductOrderStatus).paymentStatus, "AUTHORIZED");
  assert.equal((await db.select().from(businessesTable).where(eq(businessesTable.id, pdf.order.id))).length, 0);
  pdfPayment.status = "captured"; pdfPayment.captured = true;
  const results = await Promise.all([verify(pdf, inputs[1].accessToken, pdfPayment), verify(pdf, inputs[1].accessToken, pdfPayment)]);
  for (const response of results) {
    assert.equal(response.status, 200);
    const state = await response.json() as ProductOrderStatus;
    assert.equal(state.provisioningStatus, "READY"); assert.ok(state.reviewPath);
    assert.match(state.reviewPath!, /^\/r\/[A-Za-z0-9]{10}$/);
    const shortCode = state.reviewPath!.slice("/r/".length);
    const destinationResponse = await req(`/public/redirect/${shortCode}/destination`);
    assert.equal(destinationResponse.status, 200);
    const destination = await destinationResponse.json() as { targetPath: string };
    const [business] = await db.select().from(businessesTable).where(eq(businessesTable.id, pdf.order.id));
    const [campaign] = await db.select().from(campaignsTable).where(eq(campaignsTable.businessId, pdf.order.id));
    assert.equal(destination.targetPath, `/review/${business.slug}/${campaign.slug}`);
  }
  assert.equal((await db.select().from(campaignsTable).where(eq(campaignsTable.businessId, pdf.order.id))).length, 1);
  assert.equal(await hasLifetimeReviewEntitlement(pdf.order.id), true);
  assert.equal((await db.select().from(productOrdersTable).where(eq(productOrdersTable.id, pdf.order.id)))[0].paymentEmail, pdfPayment.email);
});
test("standard QR PDF is attached to the Razorpay-email order message and retries safely", async () => {
  const originalOrigin = process.env.PUBLIC_APP_ORIGIN;
  const originalDevDomain = process.env.REPLIT_DEV_DOMAIN;
  process.env.PUBLIC_APP_ORIGIN = "https://5-star.ai";
  process.env.REPLIT_DEV_DOMAIN = "reviewmystore-test.replit.dev";
  const deliveries: Array<{ payload: ProductOrderEmailPayload; key: string }> = [];
  const sender = async (
    payload: ProductOrderEmailPayload,
    key: string,
  ) => {
    deliveries.push({ payload, key });
    if (deliveries.length === 1) throw new Error("fixture transport failure");
    return { id: "email_fixture_1" };
  };
  try {
    await sendProductOrderConfirmationEmail(pdf.order.id, sender);
    let [saved] = await db.select().from(productOrdersTable).where(eq(productOrdersTable.id, pdf.order.id));
    assert.equal(saved.emailStatus, "FAILED");
    assert.equal(saved.emailErrorCode, "RESEND_REQUEST_FAILED");

    await sendProductOrderConfirmationEmail(pdf.order.id, sender);
    await sendProductOrderConfirmationEmail(pdf.order.id, sender);
    [saved] = await db.select().from(productOrdersTable).where(eq(productOrdersTable.id, pdf.order.id));
    assert.equal(saved.emailStatus, "SENT");
    assert.equal(saved.emailAttempts, 2);
    assert.equal(saved.emailMessageId, "email_fixture_1");
    assert.equal(saved.emailErrorCode, null);
    assert.equal(deliveries.length, 2);
    assert.equal(deliveries[0].payload.to, pdfPayment.email);
    assert.match(deliveries[1].payload.text, /Open your campaign link: https:\/\/[^/\s]+\/r\/[A-Za-z0-9]{10}/);
    assert.doesNotMatch(deliveries[1].payload.text, /\/review\//);
    assert.match(deliveries[1].payload.text, /standard-layout QR PDF.*attached/i);
    assert.match(deliveries[1].payload.html, /Open your campaign link/);
    // The November email revision uses text branding rather than remote images.
    assert.match(deliveries[1].payload.html, />5-STAR\.AI<\/p>/);
    assert.doesNotMatch(deliveries[1].payload.text, /high order volumes|customize your NFC Standee/i);
    assert.doesNotMatch(deliveries[1].payload.html, /high order volumes|customize your NFC Standee/i);
    assert.match(deliveries[1].payload.html, /WhatsApp support · \+91 82609 58168/);
    assert.match(deliveries[1].payload.text, /WhatsApp support: https:\/\/wa\.me\/918260958168/);
    assert.doesNotMatch(deliveries[1].payload.html, /custom design|contact you/i);
    assert.equal(deliveries[1].payload.attachments?.length, 1);
    assert.equal(deliveries[1].payload.attachments?.[0].content_type, "application/pdf");
    assert.equal(
      Buffer.from(deliveries[1].payload.attachments![0].content, "base64").subarray(0, 4).toString(),
      "%PDF",
    );
    assert.equal(deliveries[1].payload.attachments?.[0].filename.startsWith("5-STAR-AI-QR-"), true);
    assert.equal(deliveries[0].key, `product-order-confirmation-v3-${pdf.order.id}`);
    assert.equal(deliveries[1].key, deliveries[0].key);

    const status = await req(`/product-orders/${pdf.order.id}/status`, { accessToken: inputs[1].accessToken });
    assert.match((await status.json() as ProductOrderStatus).message, /QR PDF and campaign link were emailed/);
  } finally {
    if (originalOrigin === undefined) delete process.env.PUBLIC_APP_ORIGIN;
    else process.env.PUBLIC_APP_ORIGIN = originalOrigin;
    if (originalDevDomain === undefined) delete process.env.REPLIT_DEV_DOMAIN;
    else process.env.REPLIT_DEV_DOMAIN = originalDevDomain;
  }
});

test("platform admins can resend to a confirmed alternate address and signed bounce events update only the matching email", async () => {
  const data = input("QR_PDF", false);
  const checkout = await create(data);
  const payment = makePayment(checkout);
  const verified = await verify(checkout, data.accessToken, payment);
  assert.equal(verified.status, 200);
  await provisionProductOrder(checkout.order.id);
  const [campaign] = await db.select().from(campaignsTable).where(eq(campaignsTable.businessId, checkout.order.id));
  assert.ok(campaign);
  const savedKeywords = await db.select().from(keywordsTable).where(eq(keywordsTable.campaignId, campaign.id));
  assert.deepEqual(savedKeywords.map(({ label, category }) => ({ label, category })), [
    { label: "Espresso", category: "PRODUCT_SERVICE" },
    { label: "Drink taste", category: "EXPERIENCE" },
  ]);
  await provisionProductOrder(checkout.order.id);
  const retriedKeywords = await db.select().from(keywordsTable).where(eq(keywordsTable.campaignId, campaign.id));
  assert.equal(retriedKeywords.length, savedKeywords.length, "provision retries must not duplicate approved keywords");

  const deliveries: Array<{ payload: ProductOrderEmailPayload; key: string }> = [];
  // Provider message and event IDs must be unique to this test: other tests in
  // this file also store fixture message IDs, and bounce lookup is by message ID.
  const bounceFixture = `bounce_${run.slice(0, 8)}`;
  const messageId = (n: number) => `email_fixture_${bounceFixture}_${n}`;
  const sender = async (payload: ProductOrderEmailPayload, key: string) => {
    deliveries.push({ payload, key });
    return { id: messageId(deliveries.length) };
  };
  const [before] = await db.select().from(productOrdersTable).where(eq(productOrdersTable.id, checkout.order.id));
  const originalCheckoutEmail = before.buyerEmail;
  const initialResponse = await resendProductOrderEmail(adminId, checkout.order.id, {
    recipientEmail: "confirmed-alternate@example.com",
    customerConfirmed: true,
  }, sender);
  assert.equal(initialResponse.emailStatus, "SENT");
  assert.equal(deliveries[0].payload.to, "confirmed-alternate@example.com");
  assert.equal(initialResponse.emailRecipientOverride, "confirmed-alternate@example.com");
  assert.equal((await db.select().from(productOrdersTable).where(eq(productOrdersTable.id, checkout.order.id)))[0].buyerEmail, originalCheckoutEmail);

  const webhook = new Webhook(resendWebhookSecret);
  const postBounce = async (eventId: string, emailId: string) => {
    emailEventIds.push(eventId);
    const payload = JSON.stringify({
      type: "email.bounced",
      created_at: new Date().toISOString(),
      data: { email_id: emailId },
    });
    const timestamp = new Date();
    const response = await originalFetch(`${base}/resend-email-webhook`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "svix-id": eventId,
        "svix-timestamp": String(Math.floor(timestamp.getTime() / 1000)),
        "svix-signature": webhook.sign(eventId, timestamp, payload),
      },
      body: payload,
    });
    return response;
  };

  assert.equal((await postBounce(`evt_fixture_bounce_1_${bounceFixture}`, messageId(1))).status, 200);
  let [bounced] = await db.select().from(productOrdersTable).where(eq(productOrdersTable.id, checkout.order.id));
  assert.equal(bounced.emailStatus, "BOUNCED");
  assert.equal(bounced.emailErrorCode, "RESEND_EMAIL_BOUNCED");

  const alternateResponse = await resendProductOrderEmail(adminId, checkout.order.id, {
    recipientEmail: "second-alternate@example.com",
    customerConfirmed: true,
  }, sender);
  assert.equal(alternateResponse.emailStatus, "SENT");
  assert.equal(deliveries[1].payload.to, "second-alternate@example.com");
  assert.notEqual(deliveries[0].key, deliveries[1].key);

  // A delayed bounce for the previous message cannot mark the newer send as bounced.
  assert.equal((await postBounce(`evt_fixture_late_bounce_${bounceFixture}`, messageId(1))).status, 200);
  [bounced] = await db.select().from(productOrdersTable).where(eq(productOrdersTable.id, checkout.order.id));
  assert.equal(bounced.emailStatus, "SENT");
  assert.equal(bounced.emailMessageId, messageId(2));

  const duplicatePayload = JSON.stringify({
    type: "email.bounced",
    created_at: new Date().toISOString(),
    data: { email_id: messageId(2) },
  });
  const duplicateTimestamp = new Date();
  const duplicateEventId = `evt_fixture_bounce_duplicate_${bounceFixture}`;
  emailEventIds.push(duplicateEventId);
  const duplicateHeaders = {
    "Content-Type": "application/json",
    "svix-id": duplicateEventId,
    "svix-timestamp": String(Math.floor(duplicateTimestamp.getTime() / 1000)),
    "svix-signature": webhook.sign(duplicateEventId, duplicateTimestamp, duplicatePayload),
  };
  const duplicateResponse = () => originalFetch(`${base}/resend-email-webhook`, {
    method: "POST", headers: duplicateHeaders, body: duplicatePayload,
  });
  assert.equal((await duplicateResponse()).status, 200);
  assert.equal((await duplicateResponse()).status, 200);
  [bounced] = await db.select().from(productOrdersTable).where(eq(productOrdersTable.id, checkout.order.id));
  assert.equal(bounced.emailStatus, "BOUNCED");
  assert.equal((await db.select().from(productOrderEmailEventsTable)
    .where(eq(productOrderEmailEventsTable.providerEventId, duplicateEventId))).length, 1);

  const invalid = await originalFetch(`${base}/resend-email-webhook`, {
    method: "POST",
    headers: { "Content-Type": "application/json", "svix-id": "forged", "svix-timestamp": "1", "svix-signature": "v1,forged" },
    body: duplicatePayload,
  });
  assert.equal(invalid.status, 400);
});

test("captured payments with Razorpay's placeholder email use the buyer email for the QR PDF", async () => {
  const data = input("QR_PDF", false);
  const checkout = await create(data);
  const payment = makePayment(checkout);
  payment.email = "void@razorpay.com";
  payments.set(payment.id, payment);
  const providerOrder = orders.get(checkout.razorpayOrderId)!;
  orders.set(providerOrder.id, {
    ...providerOrder,
    customer_details: { email: "void@razorpay.com" },
  });

  const response = await verify(checkout, data.accessToken, payment);
  assert.equal(response.status, 200);
  const status = await response.json() as ProductOrderStatus;
  assert.equal(status.paymentStatus, "PAID");
  assert.equal(status.provisioningStatus, "READY");

  const [saved] = await db.select().from(productOrdersTable).where(eq(productOrdersTable.id, checkout.order.id));
  assert.equal(saved.paymentEmail, data.buyerEmail);

  let sent: ProductOrderEmailPayload | undefined;
  await sendProductOrderConfirmationEmail(checkout.order.id, async payload => {
    sent = payload;
    return { id: "email_buyer_fixture" };
  });
  assert.equal(sent?.to, data.buyerEmail);
  assert.equal(sent?.attachments?.length, 1);
  assert.equal(sent?.attachments?.[0].content_type, "application/pdf");
  assert.ok(sent?.attachments?.[0].content.length);
  const [emailed] = await db.select().from(productOrdersTable).where(eq(productOrdersTable.id, checkout.order.id));
  assert.equal(emailed.emailStatus, "SENT");
});
test("standee total and free shipping persist; reconcile recovers a missed callback", async () => {
  const data = input("NFC_STANDEE"); data.business.phone = null; standee = await create(data);
  assert.equal(standee.order.amount, 149900); assert.equal(standee.order.shippingAmount, 0);
  const shippingQuery = new URLSearchParams({
    order_id: standee.order.id,
    razorpay_order_id: standee.razorpayOrderId,
    contact: "+919876543210",
    addresses: JSON.stringify([
      { id: "address_free_shipping", zipcode: "302001", country: "IN", state_code: "RJ" },
    ]),
  });
  const shippingResponse = await req(`/product-offer/shipping-info?${shippingQuery}`);
  assert.equal(shippingResponse.status, 200);
  const shippingInfo = await shippingResponse.json() as {
    addresses: Array<{ shipping_methods: Array<{ description: string; shipping_fee: number }> }>;
  };
  assert.equal(shippingInfo.addresses[0].shipping_methods[0].description, "Free shipping");
  assert.equal(shippingInfo.addresses[0].shipping_methods[0].shipping_fee, 0);
  makePayment(standee);
  const response = await req(`/product-orders/${standee.order.id}/reconcile`, { accessToken: data.accessToken });
  const standeeStatus = await response.json() as ProductOrderStatus;
  assert.equal(standeeStatus.provisioningStatus, "READY");
  assert.match(standeeStatus.reviewPath!, /^\/r\/[A-Za-z0-9]{10}$/);
  const standeeDestination = await req(`/public/redirect/${standeeStatus.reviewPath!.slice("/r/".length)}/destination`);
  assert.equal(standeeDestination.status, 200);
  assert.match((await standeeDestination.json() as { targetPath: string }).targetPath, /^\/review\//);
  const [row] = await db.select().from(productOrdersTable).where(eq(productOrdersTable.id, standee.order.id));
  assert.equal((await db.select().from(businessesTable).where(eq(businessesTable.id, row.businessId!)))[0].phone, null);
  assert.equal(row.shipping?.city, "Jaipur");
  const standeeEmails: ProductOrderEmailPayload[] = [];
  await sendProductOrderConfirmationEmail(standee.order.id, async (payload) => {
    standeeEmails.push(payload);
    return { id: "standee_email_fixture" };
  });
  assert.equal(standeeEmails.length, 1);
  assert.equal(standeeEmails[0].attachments?.length, 1);
  assert.equal(standeeEmails[0].attachments?.[0].content_type, "application/pdf");
  assert.match(standeeEmails[0].text, /Open your campaign link: https:\/\/[^/\s]+\/r\/[A-Za-z0-9]{10}/);
  assert.equal(
    standeeEmails[0].text.match(/Open your campaign link: https:\/\/[^/\s]+(\/r\/[A-Za-z0-9]{10})/)?.[1],
    standeeStatus.reviewPath,
  );
  assert.equal(
    Buffer.from(standeeEmails[0].attachments![0].content, "base64").subarray(0, 4).toString(),
    "%PDF",
  );
  assert.match(standeeEmails[0].subject, /NFC standee order is confirmed/);
  assert.match(standeeEmails[0].text, /₹1,499 NFC standee/);
  assert.match(standeeEmails[0].text, /dispatched .*after customization/i);
  assert.match(standeeEmails[0].text, /high order volumes.*longer than usual.*customize your NFC Standee/i);
  assert.match(standeeEmails[0].html, /color:#b91c1c[^"]*">Shipping update:/);
  assert.match(standeeEmails[0].html, /high order volumes.*longer than usual.*customize your NFC Standee/i);
  assert.match(standeeEmails[0].text, /standard QR PDF.*attached/i);
  assert.match(standeeEmails[0].html, /WhatsApp support · \+91 82609 58168/);
  assert.doesNotMatch(standeeEmails[0].text, /custom design|contact you/i);
  assert.notEqual(standeeEmails[0].subject, "Your QR PDF and campaign link are ready");
});
test("duplicate listing before checkout is blocked; post-payment conflict is recoverable and isolated", async () => {
  await assert.rejects(createProductOrder({ ...input(), business: { ...inputs[1].business } }), /team check/);
  const data = input(); const checkout = await create(data);
  const [collision] = await db.insert(businessesTable).values({
    name: "Agency collision", category: "Cafe", organizationId: orgId, slug: `collision-${run}`, googlePlaceId: data.business.googlePlaceId,
  }).returning(); extraBusinessIds.push(collision.id);
  const payment = makePayment(checkout);
  const response = await verify(checkout, data.accessToken, payment);
  const state = await response.json() as ProductOrderStatus;
  assert.equal(state.paymentStatus, "PAID"); assert.equal(state.provisioningStatus, "NEEDS_REVIEW");
  await assert.rejects(retryProductOrder(staffId, checkout.order.id, true), /permission/);
  const recovered = await retryProductOrder(adminId, checkout.order.id, true);
  assert.equal(recovered.provisioningStatus, "READY"); assert.notEqual(recovered.businessId, collision.id);
  assert.equal((await db.select().from(businessesTable).where(eq(businessesTable.id, collision.id)))[0].organizationId, orgId);
});
test("staff can fulfil, but agency users cannot see orders; no shipping for a PDF", async () => {
  assert.equal((await req("/admin/product-orders")).status, 401);
  assert.equal((await req("/admin/product-orders", undefined, ownerId)).status, 403);
  const response = await req("/admin/product-orders", undefined, staffId); assert.equal(response.status, 200);
  await assert.rejects(updateProductFulfilment(ownerId, standee.order.id, { fulfilmentStatus: "SHIPPED", fulfilmentNotes: "" }), /permission/);
  await assert.rejects(updateProductFulfilment(adminId, pdf.order.id, { fulfilmentStatus: "SHIPPED", fulfilmentNotes: "" }), /physical shipping/);
  assert.equal((await updateProductFulfilment(staffId, standee.order.id, { fulfilmentStatus: "SHIPPED", fulfilmentNotes: "Test tracking" })).fulfilmentStatus, "SHIPPED");
});
test("webhook authenticates raw bytes, retries safely, and flags reversals without deletion", async () => {
  const { createHash } = await import("node:crypto");
  const payload = JSON.stringify({ event: "payment.captured", payload: { payment: { entity: { id: pdfPayment.id } } } }, null, 2);
  const signature = createHmac("sha256", "fixture-webhook-secret").update(payload).digest("hex");
  const send = (body: string, sig: string) => originalFetch(`${base}/webhook`, { method: "POST", headers: { "Content-Type": "application/json", "x-razorpay-signature": sig }, body });
  assert.equal((await send(payload + " ", signature)).status, 400);
  for (let i = 0; i < 2; i++) assert.equal((await send(payload, signature)).status, 200);
  eventIds.push(createHash("sha256").update(payload).digest("hex"));
  pdfPayment.amount_refunded = 99900; pdfPayment.status = "refunded";
  const refund = JSON.stringify({ event: "refund.processed", payload: { refund: { entity: { payment_id: pdfPayment.id } } } });
  assert.equal((await send(refund, createHmac("sha256", "fixture-webhook-secret").update(refund).digest("hex"))).status, 200);
  eventIds.push(createHash("sha256").update(refund).digest("hex"));
  const status = await req(`/product-orders/${pdf.order.id}/status`, { accessToken: inputs[1].accessToken });
  assert.equal((await status.json() as ProductOrderStatus).paymentStatus, "REFUNDED");
  assert.equal(await hasLifetimeReviewEntitlement(pdf.order.id), true);
  await provisionProductOrder(pdf.order.id);
  assert.equal((await db.select().from(campaignsTable).where(eq(campaignsTable.businessId, pdf.order.id))).length, 1);
});
test("provider failure preserves the same retryable pending order", async () => {
  const data = input(); providerUnavailable = true;
  await assert.rejects(createProductOrder(data), /temporarily unavailable/);
  providerUnavailable = false;
  const checkout = await create(data);
  const again = await createProductOrder(data);
  assert.equal(again.order.id, checkout.order.id);
});
// Abandoned-checkout cleanup scans every eligible order in the shared
// Development database, oldest first. Run each cleanup test in its own
// historical window (fixture created at the window start, cleanup "now" 31
// days later) so genuine Development orders and other tests' fixtures always
// fall after the cutoff and are never examined. Later slots are older, so a
// fixture preserved by an earlier test is also outside every later window.
const DAY_MS_FIXTURE = 86400_000;
function isolatedCleanupWindow(slot: number) {
  const fixtureCreatedAt = new Date(Date.UTC(2001, 0, 1) - slot * 400 * DAY_MS_FIXTURE);
  return { fixtureCreatedAt, now: new Date(fixtureCreatedAt.getTime() + 31 * DAY_MS_FIXTURE) };
}
test("active authorizations retain details until an uncaptured refund confirms expiry", async () => {
  const data = input();
  const checkout = await create(data);
  const payment = makePayment(checkout, "authorized");
  const { now, fixtureCreatedAt: old } = isolatedCleanupWindow(1);
  await db.update(productOrdersTable).set({ createdAt: old, updatedAt: old })
    .where(eq(productOrdersTable.id, checkout.order.id));

  const active = await cleanupAbandonedProductOrderPersonalData({ now, batchSize: 1, dryRun: true });
  assert.deepEqual(active, { examined: 1, scrubbed: 0, preserved: 1, errors: 0 });
  const [stillAuthorized] = await db.select().from(productOrdersTable)
    .where(eq(productOrdersTable.id, checkout.order.id));
  assert.equal(stillAuthorized.buyerEmail, data.buyerEmail);
  assert.ok(stillAuthorized.businessDetails);
  assert.equal(stillAuthorized.providerAuthorizationExpiredAt, null);

  payments.set(payment.id, {
    ...payment, status: "refunded", captured: false, amount_refunded: payment.amount,
  });
  const providerOrder = orders.get(checkout.razorpayOrderId);
  assert.ok(providerOrder);
  orders.set(providerOrder.id, { ...providerOrder, status: "attempted" });

  const preview = await cleanupAbandonedProductOrderPersonalData({ now, batchSize: 1, dryRun: true });
  assert.deepEqual(preview, { examined: 1, scrubbed: 1, preserved: 0, errors: 0 });
  const applied = await cleanupAbandonedProductOrderPersonalData({ now, batchSize: 1 });
  assert.deepEqual(applied, { examined: 1, scrubbed: 1, preserved: 0, errors: 0 });

  const [expired] = await db.select().from(productOrdersTable)
    .where(eq(productOrdersTable.id, checkout.order.id));
  assert.equal(expired.paymentStatus, "REFUNDED");
  assert.equal(expired.paymentId, payment.id);
  assert.ok(expired.providerAuthorizationExpiredAt);
  assert.ok(expired.personalDataScrubbedAt);
  assert.equal(expired.accessHash, null);
  assert.equal(expired.inputHash, null);
  assert.equal(expired.buyerEmail, null);
  assert.equal(expired.paymentEmail, null);
  assert.equal(expired.businessDetails, null);
  assert.equal(expired.shipping, null);
  assert.equal(expired.businessId, null);
  assert.equal(expired.campaignId, null);
  assert.equal((await db.select().from(productEntitlementsTable)
    .where(eq(productEntitlementsTable.orderId, checkout.order.id))).length, 0);
  assert.equal((await db.select().from(platformBusinessAuditTable)
    .where(eq(platformBusinessAuditTable.targetId, checkout.order.id))).length, 0);
});
test("a capture racing with expiry cleanup keeps checkout and financial records", async () => {
  const data = input();
  const checkout = await create(data);
  const payment = makePayment(checkout, "authorized");
  payments.set(payment.id, {
    ...payment, status: "refunded", captured: false, amount_refunded: payment.amount,
  });
  const { now, fixtureCreatedAt: old } = isolatedCleanupWindow(2);
  await db.update(productOrdersTable).set({ createdAt: old, updatedAt: old })
    .where(eq(productOrdersTable.id, checkout.order.id));
  captureOnSecondPaymentRead = { id: payment.id, reads: 0 };

  const result = await cleanupAbandonedProductOrderPersonalData({ now, batchSize: 1 });
  captureOnSecondPaymentRead = null;
  assert.deepEqual(result, { examined: 1, scrubbed: 0, preserved: 1, errors: 0 });

  const [captured] = await db.select().from(productOrdersTable)
    .where(eq(productOrdersTable.id, checkout.order.id));
  assert.equal(captured.paymentStatus, "PAID");
  assert.equal(captured.paymentId, payment.id);
  assert.equal(captured.providerAuthorizationExpiredAt, null);
  assert.equal(captured.personalDataScrubbedAt, null);
  assert.equal(captured.buyerEmail, data.buyerEmail);
  assert.ok(captured.businessDetails);
  assert.ok(captured.businessId);
  assert.ok(captured.campaignId);
  assert.equal((await db.select().from(productEntitlementsTable)
    .where(eq(productEntitlementsTable.orderId, checkout.order.id))).length, 1);
  const auditRows = await db.select().from(platformBusinessAuditTable)
    .where(eq(platformBusinessAuditTable.targetId, checkout.order.id));
  assert.equal(auditRows.filter(row => row.action === "PAID_ORDER_PROVISIONED").length, 1);
  assert.equal(auditRows.filter(row => row.action === "BUSINESS_CREATED").length, 1);
});
test("abandoned checkout cleanup is bounded, reconciles ambiguous creation, and preserves late captures", async () => {
  const data = input();
  ambiguousCreate = true;
  await assert.rejects(createProductOrder(data), /temporarily unavailable/);
  const [ambiguous] = await db.select().from(productOrdersTable).where(eq(productOrdersTable.requestId, data.requestId));
  assert.ok(ambiguous);
  const secondData = input();
  const second = await create(secondData);
  const { now, fixtureCreatedAt } = isolatedCleanupWindow(3);
  const oldest = new Date(fixtureCreatedAt.getTime() - DAY_MS_FIXTURE);
  await db.update(productOrdersTable).set({ createdAt: oldest, updatedAt: oldest }).where(eq(productOrdersTable.id, ambiguous.id));
  await db.update(productOrdersTable).set({
    createdAt: fixtureCreatedAt,
    updatedAt: fixtureCreatedAt,
  }).where(eq(productOrdersTable.id, second.order.id));

  providerUnavailable = true;
  const unavailable = await cleanupAbandonedProductOrderPersonalData({ now, batchSize: 1, dryRun: true });
  providerUnavailable = false;
  assert.deepEqual(unavailable, { examined: 1, scrubbed: 0, preserved: 0, errors: 1 });
  const preview = await cleanupAbandonedProductOrderPersonalData({ now, batchSize: 1, dryRun: true });
  assert.deepEqual(preview, { examined: 1, scrubbed: 1, preserved: 0, errors: 0 });
  const [beforeApply] = await db.select().from(productOrdersTable).where(eq(productOrdersTable.id, ambiguous.id));
  assert.equal(beforeApply.buyerEmail, data.buyerEmail);
  assert.equal(beforeApply.razorpayOrderId, null);
  assert.ok(ABANDONED_PRODUCT_ORDER_CLEANUP_BATCH_SIZE >= 1);

  const applied = await cleanupAbandonedProductOrderPersonalData({ now, batchSize: 1 });
  assert.deepEqual(applied, { examined: 1, scrubbed: 1, preserved: 0, errors: 0 });
  const [scrubbed] = await db.select().from(productOrdersTable).where(eq(productOrdersTable.id, ambiguous.id));
  assert.ok(scrubbed.razorpayOrderId);
  assert.equal(scrubbed.accessHash, null);
  assert.equal(scrubbed.inputHash, null);
  assert.equal(scrubbed.buyerEmail, null);
  assert.equal(scrubbed.buyerPhone, null);
  assert.equal(scrubbed.paymentEmail, null);
  assert.equal(scrubbed.businessDetails, null);
  assert.equal(scrubbed.shipping, null);
  assert.ok(scrubbed.personalDataScrubbedAt);
  assert.equal(scrubbed.businessId, null);
  assert.equal((await db.select().from(productEntitlementsTable).where(eq(productEntitlementsTable.orderId, ambiguous.id))).length, 0);
  const [notYetProcessed] = await db.select().from(productOrdersTable).where(eq(productOrdersTable.id, second.order.id));
  assert.ok(notYetProcessed.businessDetails);
  // This fixture is deliberately backdated; do not assume it is on page one
  // of a development database shared with other tests and existing orders.
  const adminResponse = await req(`/admin/product-orders?search=${encodeURIComponent(ambiguous.id)}`, undefined, staffId);
  assert.equal(adminResponse.status, 200);
  const adminOrders = await adminResponse.json() as { orders: Array<Record<string, unknown>> };
  const adminOrder = adminOrders.orders.find(item => item.id === ambiguous.id);
  assert.ok(adminOrder);
  assert.equal(adminOrder.buyerEmail, null);
  assert.equal(adminOrder.businessDetails, null);
  assert.ok(adminOrder.personalDataScrubbedAt);

  // A replay cannot recover guest access or recreate the checkout after the
  // request's identifying hashes have been removed.
  await assert.rejects(createProductOrder(data), /access has expired/);
  assert.equal((await req(`/product-orders/${ambiguous.id}/status`, { accessToken: data.accessToken })).status, 404);

  const lateCheckout = {
    order: { id: ambiguous.id, amount: scrubbed.amount },
    razorpayOrderId: scrubbed.razorpayOrderId!,
  } as ProductCheckout;
  const latePayment = makePayment(lateCheckout);
  const { createHash } = await import("node:crypto");
  const payload = JSON.stringify({
    event: "payment.captured", payload: { payment: { entity: { id: latePayment.id } } },
  });
  const signature = createHmac("sha256", "fixture-webhook-secret").update(payload).digest("hex");
  const send = () => originalFetch(`${base}/webhook`, {
    method: "POST",
    headers: { "Content-Type": "application/json", "x-razorpay-signature": signature },
    body: payload,
  });
  assert.equal((await send()).status, 200);
  eventIds.push(createHash("sha256").update(payload).digest("hex"));
  assert.equal((await send()).status, 200);
  const [late] = await db.select().from(productOrdersTable).where(eq(productOrdersTable.id, ambiguous.id));
  assert.equal(late.paymentStatus, "PAID");
  assert.equal(late.paymentId, latePayment.id);
  assert.equal(late.paymentEmail, null);
  assert.equal(late.provisioningStatus, "NEEDS_REVIEW");
  assert.equal(late.issue, "ORDER_DETAILS_EXPIRED");
  assert.equal(late.businessId, null);
  assert.equal((await db.select().from(productEntitlementsTable).where(eq(productEntitlementsTable.orderId, ambiguous.id))).length, 0);

  const limitedAgain = await cleanupAbandonedProductOrderPersonalData({ now, batchSize: 1 });
  assert.equal(limitedAgain.examined, 1);
  assert.ok(limitedAgain.examined <= ABANDONED_PRODUCT_ORDER_CLEANUP_BATCH_SIZE);

  await db.update(productOrdersTable).set({ createdAt: oldest }).where(inArray(productOrdersTable.id, [pdf.order.id, standee.order.id]));
  const paidOrders = await cleanupAbandonedProductOrderPersonalData({ now, batchSize: ABANDONED_PRODUCT_ORDER_CLEANUP_BATCH_SIZE });
  assert.equal(paidOrders.examined, 0);
  assert.ok((await db.select().from(productOrdersTable).where(eq(productOrdersTable.id, pdf.order.id)))[0].paymentId);
  assert.ok((await db.select().from(productOrdersTable).where(eq(productOrdersTable.id, standee.order.id)))[0].businessId);
  assert.ok(await hasLifetimeReviewEntitlement(pdf.order.id));
  assert.ok(await hasLifetimeReviewEntitlement(standee.order.id));
  assert.equal((await db.select().from(productPaymentEventsTable).where(inArray(productPaymentEventsTable.id, eventIds))).length, eventIds.length);
});
test("paid lifetime AI exceeds monthly allowance and leaves organization quota untouched, including failures", async () => {
  // Move only this test-created business into its isolated zero-quota fixture.
  await db.update(businessesTable).set({ organizationId: orgId }).where(eq(businessesTable.id, standee.order.id));
  const [business] = await db.select().from(businessesTable).where(eq(businessesTable.id, standee.order.id));
  assert.ok(business.publicReviewUsageAccountId);
  await db.update(publicReviewUsageAccountsTable).set({ organizationId: orgId })
    .where(eq(publicReviewUsageAccountsTable.id, business.publicReviewUsageAccountId));
  const [campaign] = await db.select().from(campaignsTable).where(eq(campaignsTable.businessId, business.id));
  openrouter.chat.completions.create = (async (options: { max_tokens: number }) => {
    assert.equal(options.max_tokens, 800);
    return { choices: [{ message: { content: "A helpful local shop." } }] };
  }) as unknown as typeof openrouter.chat.completions.create;
  const generate = () => generatePublicReview(business.slug, campaign.slug, randomUUID(), ["local shop"], { rating: 5, tone: "SHORT_DIRECT" });
  await generate();
  const [usagePeriod] = await db.select().from(publicReviewUsagePeriodsTable)
    .where(eq(publicReviewUsagePeriodsTable.usageAccountId, business.publicReviewUsageAccountId));
  assert.ok(usagePeriod);
  await db.update(publicReviewUsagePeriodsTable).set({ used: 600 })
    .where(eq(publicReviewUsagePeriodsTable.id, usagePeriod.id));
  await generate();
  openrouter.chat.completions.create = (async () => { throw new Error("fixture AI failure"); }) as unknown as typeof openrouter.chat.completions.create;
  await assert.rejects(generate());
  const [org] = await db.select().from(organizationsTable).where(eq(organizationsTable.id, orgId));
  assert.equal(org.aiQuota, 0);
  const [usage] = await db.select().from(publicReviewUsagePeriodsTable)
    .where(eq(publicReviewUsagePeriodsTable.id, usagePeriod.id));
  assert.equal(usage.used, 601); assert.equal(usage.reserved, 0);
});

test("retired coupon callbacks stay compatible but advertise and accept no coupon", async () => {
  const checkout = await create(input("NFC_STANDEE", false));
  assert.equal(checkout.order.amount, 149900);
  const listed = await req("/product-offer/promotions", {
    order_id: checkout.order.id, contact: "+919876543210",
  });
  assert.equal(listed.status, 200);
  assert.deepEqual((await listed.json() as { promotions: unknown[] }).promotions, []);
  const applied = await req("/product-offer/apply-promotion", {
    order_id: checkout.order.id, code: "RETIRED-CODE",
  });
  assert.equal(applied.status, 200);
  assert.equal((await applied.json() as { failure_code: string }).failure_code, "INVALID_PROMOTION");
});

test("Already Discounted offers set both checkout orders to the net price", async () => {
  const oldTestOfferId = process.env.RAZORPAY_TEST_AFFORDABILITY_OFFER_ID;
  process.env.RAZORPAY_TEST_AFFORDABILITY_OFFER_ID = "offer_testfixture";
  try {
    for (const productId of ["QR_PDF", "NFC_STANDEE"] as const) {
      const data = input(productId, false);
      const checkout = await create(data);
      const remote = orders.get(checkout.razorpayOrderId)!;
      const listPrice = productId === "QR_PDF" ? 99900 : 149900;
      const discountedPrice = listPrice - 20000;
      assert.equal(checkout.order.amount, discountedPrice);
      assert.deepEqual(remote.offers, ["offer_testfixture"]);
      assert.equal(remote.amount, discountedPrice);
      if (productId === "NFC_STANDEE") {
        assert.equal(remote.line_items_total, discountedPrice);
        assert.equal(remote.line_items?.[0].price, listPrice);
        assert.equal(remote.line_items?.[0].offer_price, discountedPrice);
      }
      const payment = makePayment(checkout);
      payments.set(payment.id, {
        ...payment, offers: { count: 1, items: [{ id: "offer_testfixture" }] },
      });
      const response = await verify(checkout, data.accessToken, payment);
      assert.equal(response.status, 200);
      assert.ok(expandedOfferReads.has(payment.id));
      const status = await response.json() as ProductOrderStatus;
      assert.equal(status.paymentStatus, "PAID");
      assert.equal(status.provisioningStatus, "READY");
      assert.equal(status.amount, discountedPrice);
      assert.equal(status.shippingAmount, 0);
    }
  } finally {
    if (oldTestOfferId === undefined) delete process.env.RAZORPAY_TEST_AFFORDABILITY_OFFER_ID;
    else process.env.RAZORPAY_TEST_AFFORDABILITY_OFFER_ID = oldTestOfferId;
  }
});

test("failed payment webhooks with external offer metadata settle safely and cannot downgrade PAID orders", async () => {
  const oldTestOfferId = process.env.RAZORPAY_TEST_AFFORDABILITY_OFFER_ID;
  process.env.RAZORPAY_TEST_AFFORDABILITY_OFFER_ID = "offer_testfixture";
  try {
    const data = input("NFC_STANDEE", false);
    const checkout = await create(data);
    const failedPayment = makePayment(checkout, "failed");
    const externalOfferPayment = {
      ...failedPayment,
      offers: { count: 1, items: [{ id: "offer_externalaccount" }] },
    };
    payments.set(failedPayment.id, externalOfferPayment);

    const sendWebhook = async (event: string, paymentId: string) => {
      const payload = JSON.stringify({
        event,
        payload: { payment: { entity: { id: paymentId } } },
      });
      const signature = createHmac("sha256", "fixture-webhook-secret").update(payload).digest("hex");
      const response = await originalFetch(`${base}/webhook`, {
        method: "POST",
        headers: { "Content-Type": "application/json", "x-razorpay-signature": signature },
        body: payload,
      });
      return { response, payload };
    };

    const failed = await sendWebhook("payment.failed", failedPayment.id);
    assert.equal(failed.response.status, 200, await failed.response.clone().text());
    eventIds.push(createHash("sha256").update(failed.payload).digest("hex"));
    assert.ok(expandedOfferReads.has(failedPayment.id));
    const [failedOrder] = await db.select().from(productOrdersTable)
      .where(eq(productOrdersTable.id, checkout.order.id));
    assert.equal(failedOrder.paymentStatus, "FAILED");
    assert.equal(failedOrder.paymentId, null);
    assert.equal(failedOrder.businessId, null);
    assert.equal(failedOrder.provisioningStatus, "PENDING");
    assert.equal(failedOrder.emailAttempts, 0);
    assert.equal((await db.select().from(productEntitlementsTable)
      .where(eq(productEntitlementsTable.orderId, checkout.order.id))).length, 0);

    assert.equal(await sendProductOrderConfirmationEmail(checkout.order.id, async () => {
      throw new Error("Unexpected email for failed payment");
    }), false);
    assert.equal((await sendWebhook("payment.failed", failedPayment.id)).response.status, 200);
    const retry = makePayment(checkout);
    payments.set(retry.id, { ...retry, offers: externalOfferPayment.offers });
    const captured = await sendWebhook("payment.captured", retry.id);
    assert.equal(captured.response.status, 200, await captured.response.clone().text());
    eventIds.push(createHash("sha256").update(captured.payload).digest("hex"));
    assert.ok(expandedOfferReads.has(retry.id));
    const [paidOrder] = await db.select().from(productOrdersTable)
      .where(eq(productOrdersTable.id, checkout.order.id));
    assert.equal(paidOrder.paymentStatus, "PAID");
    assert.equal(paidOrder.paymentId, retry.id);
    assert.equal((await sendWebhook("payment.captured", retry.id)).response.status, 200);
    assert.equal(paidOrder.provisioningStatus, "READY");
    assert.equal((await db.select().from(productEntitlementsTable)
      .where(eq(productEntitlementsTable.orderId, checkout.order.id))).length, 1);

    const delayedFailure = makePayment(checkout, "failed");
    payments.set(delayedFailure.id, {
      ...delayedFailure,
      offers: { count: 1, items: [{ id: "offer_externalaccount" }] },
    });
    const latestRemoteOrder = orders.get(checkout.razorpayOrderId)!;
    orders.set(latestRemoteOrder.id, { ...latestRemoteOrder, status: "paid" });
    const delayed = await sendWebhook("payment.failed", delayedFailure.id);
    assert.equal(delayed.response.status, 200, await delayed.response.clone().text());
    eventIds.push(createHash("sha256").update(delayed.payload).digest("hex"));
    assert.equal((await sendWebhook("payment.failed", delayedFailure.id)).response.status, 200);
    const [stillPaid] = await db.select().from(productOrdersTable)
      .where(eq(productOrdersTable.id, checkout.order.id));
    assert.equal(stillPaid.paymentStatus, "PAID");
    assert.equal(stillPaid.paymentId, retry.id);
    assert.deepEqual(stillPaid, paidOrder);
    const hashes = [failed, captured, delayed].map(({ payload }) => createHash("sha256").update(payload).digest("hex"));
    assert.equal((await db.select().from(productPaymentEventsTable)
      .where(inArray(productPaymentEventsTable.id, hashes))).length, 3);
    assert.equal(stillPaid.provisioningStatus, "READY");
    assert.equal(stillPaid.emailAttempts, 0);
    assert.equal((await db.select().from(productEntitlementsTable)
      .where(eq(productEntitlementsTable.orderId, checkout.order.id))).length, 1);
  } finally {
    if (oldTestOfferId === undefined) delete process.env.RAZORPAY_TEST_AFFORDABILITY_OFFER_ID;
    else process.env.RAZORPAY_TEST_AFFORDABILITY_OFFER_ID = oldTestOfferId;
  }
});

test("reconciliation selects a later capture over failed and authorized attempts with external offers", async () => {
  const previous = process.env.RAZORPAY_TEST_AFFORDABILITY_OFFER_ID;
  process.env.RAZORPAY_TEST_AFFORDABILITY_OFFER_ID = "offer_testfixture";
  try {
    const data = input("QR_PDF", false);
    const checkout = await create(data);
    const reconcile = async () => {
      const response = await req(`/product-orders/${checkout.order.id}/reconcile`, { accessToken: data.accessToken });
      assert.equal(response.status, 200);
      return await response.json() as ProductOrderStatus;
    };
    const offers = { count: 1, items: [{ id: "offer_externalaccount" }] };
    for (const status of ["failed", "authorized"]) {
      const attempt = makePayment(checkout, status);
      payments.set(attempt.id, { ...attempt, offers });
      const pending = await reconcile();
      assert.equal(pending.paymentStatus, status.toUpperCase());
      assert.equal(pending.provisioningStatus, "PENDING");
      assert.equal(await hasLifetimeReviewEntitlement(checkout.order.id), false);
      assert.equal(await sendProductOrderConfirmationEmail(checkout.order.id, async () => {
        throw new Error("Unexpected confirmation for uncaptured payment");
      }), false);
    }
    const retry = makePayment(checkout);
    payments.set(retry.id, { ...retry, offers });
    const paid = await reconcile();
    assert.equal(paid.paymentStatus, "PAID");
    assert.equal(paid.provisioningStatus, "READY");
    assert.ok(expandedOfferReads.has(retry.id));
    assert.equal(await hasLifetimeReviewEntitlement(checkout.order.id), true);
  } finally {
    if (previous === undefined) delete process.env.RAZORPAY_TEST_AFFORDABILITY_OFFER_ID;
    else process.env.RAZORPAY_TEST_AFFORDABILITY_OFFER_ID = previous;
  }
});

test("only super admins can save the persistent flash-sale deadline exposed by the public offer", async () => {
  const original = await getProductOfferSettings();
  const patch = (actor: string | undefined, flashSaleEndsAt: unknown) => originalFetch(`${base}/admin/product-offer-settings`, {
    method: "PATCH",
    headers: { "Content-Type": "application/json", ...(actor ? { "x-test-user": actor } : {}) },
    body: JSON.stringify({ flashSaleEndsAt }),
  });
  try {
    assert.equal((await req("/admin/product-offer-settings")).status, 401);
    assert.equal((await req("/admin/product-offer-settings", undefined, ownerId)).status, 403);
    assert.equal((await patch(ownerId, null)).status, 403);
    assert.equal((await patch(adminId, true)).status, 400);
    assert.equal((await patch(adminId, "not-a-date")).status, 400);
    const deadline = "2030-04-05T06:07:00.000Z";
    const saved = await patch(adminId, deadline);
    assert.equal(saved.status, 200);
    assert.equal((await saved.json() as { flashSaleEndsAt: string }).flashSaleEndsAt, deadline);
    const reload = await req("/admin/product-offer-settings", undefined, adminId);
    assert.equal(reload.status, 200);
    assert.equal((await reload.json() as { flashSaleEndsAt: string }).flashSaleEndsAt, deadline);
    const response = await req("/product-offer");
    assert.equal(response.status, 200);
    assert.equal(response.headers.get("cache-control"), "no-store");
    const offer = await response.json() as { flashSaleEndsAt: string; serverNow: string };
    assert.equal(offer.flashSaleEndsAt, deadline);
    assert.ok(Number.isFinite(Date.parse(offer.serverNow)));
    const cleared = await patch(adminId, null);
    assert.equal(cleared.status, 200);
    assert.equal((await cleared.json() as { flashSaleEndsAt: string | null }).flashSaleEndsAt, null);
    assert.equal((await (await req("/product-offer")).json() as { flashSaleEndsAt: string | null }).flashSaleEndsAt, null);
  } finally {
    await updateProductOfferSettings(original.flashSaleEndsAt ? new Date(original.flashSaleEndsAt) : null);
  }
});

test("scheduled reconciliation alerts once on a captured payment blocked by local validation", async () => {
  const checkout = await create(input());
  const payment = makePayment(checkout);
  payments.set(payment.id, { ...payment, amount: payment.amount + 100 });
  const now = new Date();
  await db.update(productOrdersTable).set({
    createdAt: new Date(now.getTime() - PRODUCT_PAYMENT_RECONCILIATION_RETRY_MS),
    updatedAt: new Date(now.getTime() - PRODUCT_PAYMENT_RECONCILIATION_RETRY_MS),
  }).where(eq(productOrdersTable.id, checkout.order.id));
  const orderCountBefore = orders.size;
  const emailCountBefore = operatorAlertEmails.length;

  const result = await monitorUnconfirmedProductPayments({ now, batchSize: 1 });
  assert.deepEqual(result, { examined: 1, attempted: 1, errors: 1 });
  assert.equal(orders.size, orderCountBefore, "monitoring must not create a Razorpay order");
  const [stillUnconfirmed] = await db.select().from(productOrdersTable)
    .where(eq(productOrdersTable.id, checkout.order.id));
  assert.equal(stillUnconfirmed.paymentStatus, "PENDING");
  assert.equal(stillUnconfirmed.paymentId, null);
  assert.equal(stillUnconfirmed.amount, checkout.order.amount);

  assert.equal(operatorAlertEmails.length - emailCountBefore, 1);
  const message = operatorAlertEmails.at(-1);
  assert.match(message?.subject ?? "", /Captured payment needs review/);
  assert.match(message?.html ?? "", /SHIPPING_TOTAL_MISMATCH/);
  assert.doesNotMatch(message?.html ?? "", /payment-[^<]+@example\.com|Checkout fixture|Test Road|9876543210/);

  await assert.rejects(applyVerifiedPayment(checkout.order.id, payment.id), /total does not match/);
  assert.equal(operatorAlertEmails.length - emailCountBefore, 1, "reprocessing the same captured payment must not resend");
  const [alert] = await db.select().from(productPaymentValidationAlertsTable)
    .where(and(
      eq(productPaymentValidationAlertsTable.orderId, checkout.order.id),
      eq(productPaymentValidationAlertsTable.paymentId, payment.id),
    ));
  assert.equal(alert.status, "SENT");
});

test("active product-order queue hides stale unpaid orders but keeps them searchable and retained", async () => {
  const recentPending = await create(input());
  const stalePending = await create(input());
  const staleFailed = await create(input());
  const staleAuthorized = await create(input());
  const stalePaid = await create(input());
  const staleCreatedAt = new Date(Date.now() - 25 * 60 * 60 * 1000);

  for (const checkout of [stalePending, staleFailed, staleAuthorized, stalePaid]) {
    await db.update(productOrdersTable).set({
      createdAt: staleCreatedAt,
      updatedAt: staleCreatedAt,
    }).where(eq(productOrdersTable.id, checkout.order.id));
  }
  await db.update(productOrdersTable).set({ paymentStatus: "FAILED" })
    .where(eq(productOrdersTable.id, staleFailed.order.id));
  await db.update(productOrdersTable).set({ paymentStatus: "AUTHORIZED" })
    .where(eq(productOrdersTable.id, staleAuthorized.order.id));
  await db.update(productOrdersTable).set({ paymentStatus: "PAID" })
    .where(eq(productOrdersTable.id, stalePaid.order.id));

  // The shared Development queue can hold more than one page of newer active
  // orders, so read pages until they pass this test's stale fixtures.
  const activeIds: string[] = [];
  for (let page = 1; page <= 50; page++) {
    const active = await listProductOrders(adminId, page);
    activeIds.push(...active.orders.map(order => order.id));
    const lastCreatedAt = active.orders.at(-1)?.createdAt;
    if (active.orders.length < 20 || !lastCreatedAt ||
        new Date(lastCreatedAt).getTime() < staleCreatedAt.getTime()) break;
  }
  assert.ok(activeIds.includes(recentPending.order.id));
  assert.ok(!activeIds.includes(stalePending.order.id));
  assert.ok(!activeIds.includes(staleFailed.order.id));
  assert.ok(activeIds.includes(staleAuthorized.order.id));
  assert.ok(activeIds.includes(stalePaid.order.id));

  const searched = await listProductOrders(adminId, 1, stalePending.order.id);
  assert.ok(searched.orders.some(order => order.id === stalePending.order.id));
  const retained = await db.select()
    .from(productOrdersTable)
    .where(inArray(productOrdersTable.id, [stalePending.order.id, staleFailed.order.id]));
  const retainedById = new Map(retained.map(order => [order.id, order]));
  assert.equal(retainedById.get(stalePending.order.id)?.paymentStatus, "PENDING");
  assert.equal(retainedById.get(staleFailed.order.id)?.paymentStatus, "FAILED");
});

test("Admin order references are short and search covers product, name, pincode and all stored phones", async () => {
  const standeeInput = input("NFC_STANDEE");
  standeeInput.buyerPhone = "+91911110001";
  standeeInput.buyerEmail = `standee-${run}@example.com`;
  standeeInput.business.name = `Pincode Shop ${run}`;
  standeeInput.business.phone = "+91911110002";
  const standee = await create(standeeInput);
  await db.update(productOrdersTable).set({
    shipping: {
      recipient: `Recipient ${run}`,
      phone: "+91911110003",
      line1: "1 Test Road",
      city: "Patiala",
      state: "Punjab",
      postalCode: "147001",
      country: "IN",
    },
  }).where(eq(productOrdersTable.id, standee.order.id));

  const pdfInput = input("QR_PDF");
  pdfInput.buyerPhone = "+91911110004";
  pdfInput.business.name = `PDF Shop ${run}`;
  const pdfOrder = await create(pdfInput);
  const [standeeRow] = await db.select().from(productOrdersTable).where(eq(productOrdersTable.id, standee.order.id));
  const [pdfRow] = await db.select().from(productOrdersTable).where(eq(productOrdersTable.id, pdfOrder.order.id));

  assert.match(standeeRow.orderReference, /^[A-Z0-9]{11}$/);
  assert.match(pdfRow.orderReference, /^[A-Z0-9]{11}$/);
  assert.notEqual(standeeRow.orderReference, pdfRow.orderReference);
  assert.equal(standeeRow.buyerPhone, standeeInput.buyerPhone);

  const byShortId = await listProductOrders(adminId, 1, standeeRow.orderReference);
  assert.ok(byShortId.orders.some(order => order.id === standee.order.id));
  const byBusinessName = await listProductOrders(adminId, 1, `Pincode Shop ${run}`);
  assert.ok(byBusinessName.orders.some(order => order.id === standee.order.id));
  const byRecipient = await listProductOrders(adminId, 1, `Recipient ${run}`);
  assert.ok(byRecipient.orders.some(order => order.id === standee.order.id));
  const byPincode = await listProductOrders(adminId, 1, "147001");
  assert.ok(byPincode.orders.some(order => order.id === standee.order.id));
  const byBuyerPhone = await listProductOrders(adminId, 1, "911110001");
  assert.ok(byBuyerPhone.orders.some(order => order.id === standee.order.id));
  const byBusinessPhone = await listProductOrders(adminId, 1, "911110002");
  assert.ok(byBusinessPhone.orders.some(order => order.id === standee.order.id));
  const byShippingPhone = await listProductOrders(adminId, 1, "911110003");
  assert.ok(byShippingPhone.orders.some(order => order.id === standee.order.id));
  const standees = await listProductOrders(adminId, 1, "", "NFC_STANDEE");
  assert.ok(standees.orders.some(order => order.id === standee.order.id));
  assert.ok(!standees.orders.some(order => order.id === pdfOrder.order.id));
  const pdfs = await listProductOrders(adminId, 1, "", "QR_PDF");
  assert.ok(pdfs.orders.some(order => order.id === pdfOrder.order.id));
  assert.ok(!pdfs.orders.some(order => order.id === standee.order.id));
  const routeResponse = await req(
    `/admin/product-orders?search=911110001&productId=NFC_STANDEE`,
    undefined,
    staffId,
  );
  assert.equal(routeResponse.status, 200);
  const routeOrders = await routeResponse.json() as { orders: Array<{ id: string; orderReference: string; buyerPhone: string | null }> };
  assert.ok(routeOrders.orders.some(order =>
    order.id === standee.order.id &&
    order.orderReference === standeeRow.orderReference &&
    order.buyerPhone === standeeInput.buyerPhone,
  ));
});

test("concurrent validation failures claim only one operator alert", async () => {
  const checkout = await create(input());
  const payment = makePayment(checkout);
  payments.set(payment.id, { ...payment, amount: payment.amount + 100 });
  const now = new Date("2099-02-01T00:00:00.000Z");
  const [before] = await db.select().from(productOrdersTable)
    .where(eq(productOrdersTable.id, checkout.order.id));
  const emailCountBefore = operatorAlertEmails.length;

  const outcomes = await Promise.allSettled([
    applyVerifiedPayment(checkout.order.id, payment.id, false, now),
    applyVerifiedPayment(checkout.order.id, payment.id, false, now),
  ]);
  assert.ok(outcomes.every(outcome => outcome.status === "rejected"));
  assert.equal(operatorAlertEmails.length - emailCountBefore, 1);
  const [afterConcurrentAttempts] = await db.select().from(productOrdersTable)
    .where(eq(productOrdersTable.id, checkout.order.id));
  assert.equal(afterConcurrentAttempts.paymentStatus, "PENDING");
  assert.equal(afterConcurrentAttempts.amount, before.amount);
});

test("captured-payment alert attempts are capped across orders within one hour", async () => {
  // Give every test process a distinct future window so retries from prior
  // executions in the shared development database cannot consume this budget.
  const syntheticHourOffset = Number.parseInt(run.replace(/-/g, "").slice(0, 6), 16);
  const now = new Date(Date.now() +
    (300 * 365.25 * 24 * 60 * 60 * 1000) +
    syntheticHourOffset * 60 * 60 * 1000);
  const checkDate = new Date(now.getTime() - PRODUCT_PAYMENT_RECONCILIATION_RETRY_MS);
  const checkouts: ProductCheckout[] = [];
  for (let index = 0; index < PRODUCT_PAYMENT_RECONCILIATION_BATCH_SIZE + 1; index++) {
    const checkout = await create(input());
    const payment = makePayment(checkout);
    payments.set(payment.id, { ...payment, amount: payment.amount + 100 });
    const createdAt = new Date(checkDate.getTime() + index * 1000);
    await db.update(productOrdersTable).set({
      createdAt,
      updatedAt: createdAt,
    }).where(eq(productOrdersTable.id, checkout.order.id));
    checkouts.push(checkout);
  }
  const emailCountBefore = operatorAlertEmails.length;
  const result = await monitorUnconfirmedProductPayments({
    now,
    batchSize: PRODUCT_PAYMENT_RECONCILIATION_BATCH_SIZE,
  });
  assert.equal(result.examined, PRODUCT_PAYMENT_RECONCILIATION_BATCH_SIZE);
  assert.equal(result.attempted, PRODUCT_PAYMENT_RECONCILIATION_BATCH_SIZE);
  assert.equal(operatorAlertEmails.length - emailCountBefore, CAPTURED_PAYMENT_ALERTS_PER_HOUR);

  const [recentAlerts] = await db.select({ value: count() })
    .from(productPaymentValidationAlertsTable)
    .where(and(
      gte(productPaymentValidationAlertsTable.attemptedAt, new Date(now.getTime() - 60 * 60 * 1000)),
      lte(productPaymentValidationAlertsTable.attemptedAt, now),
    ));
  assert.equal(recentAlerts.value, CAPTURED_PAYMENT_ALERTS_PER_HOUR);
});

test("POST /product-orders normalizes autofill Unicode chars, Indian phones/WhatsApp, empty optional fields, and rejects malformed emails without mutating them", async () => {
  const payload = input("QR_PDF");
  const response = await req("/product-orders", {
    ...payload,
    buyerEmail: `\u200B\u00A0Buyer-${run}@Example.COM\u202F`,
    buyerPhone: "\u202A(+91)\u00A098765–43210\u202C",
    business: {
      ...payload.business,
      phone: "098765 43210",
      whatsappNumber: "98290 12345",
      website: " \u00A0 ",
      instagramUrl: "",
      facebookUrl: "\u200B",
    },
  });
  assert.equal(response.status, 200, await response.clone().text());
  const created = await response.json() as ProductCheckout;
  localIds.push(created.order.id);
  const [saved] = await db.select().from(productOrdersTable).where(eq(productOrdersTable.id, created.order.id));
  assert.equal(saved.buyerEmail, `buyer-${run}@example.com`);
  assert.equal(saved.buyerPhone, "+919876543210");
  assert.equal((saved.businessDetails as Record<string, unknown>).phone, "+919876543210");
  assert.equal((saved.businessDetails as Record<string, unknown>).whatsappNumber, "+919829012345");
  assert.equal((saved.businessDetails as Record<string, unknown>).website, null);
  assert.equal((saved.businessDetails as Record<string, unknown>).instagramUrl, null);
  assert.equal((saved.businessDetails as Record<string, unknown>).facebookUrl, null);

  // Malformed email returns field-specific INVALID_BUYER_EMAIL without silently mutating.
  for (const badEmail of ["alice @example.com", "a..b@example.com", "a@b.c", "void@razorpay.com"]) {
    const badRes = await req("/product-orders", { ...input("QR_PDF", false), buyerEmail: badEmail });
    assert.equal(badRes.status, 400, badEmail);
    const body = await badRes.json() as { code?: string };
    assert.equal(body.code, "INVALID_BUYER_EMAIL", badEmail);
  }

  // Discounted QR PDF (₹999 -> ₹799) and NFC Standee (₹1,499 -> ₹1,299) create with exact net amounts.
  process.env.RAZORPAY_TEST_AFFORDABILITY_OFFER_ID = "offer_Test200";
  try {
    const qrDiscountRes = await req("/product-orders", { ...input("QR_PDF"), buyerPhone: "9876543210" });
    assert.equal(qrDiscountRes.status, 200, await qrDiscountRes.clone().text());
    const qrDiscount = await qrDiscountRes.json() as ProductCheckout;
    localIds.push(qrDiscount.order.id);
    assert.equal(qrDiscount.order.amount, 79_900);

    const nfcDiscountRes = await req("/product-orders", { ...input("NFC_STANDEE"), buyerPhone: "919876543210" });
    assert.equal(nfcDiscountRes.status, 200, await nfcDiscountRes.clone().text());
    const nfcDiscount = await nfcDiscountRes.json() as ProductCheckout;
    localIds.push(nfcDiscount.order.id);
    assert.equal(nfcDiscount.order.amount, 129_900);
  } finally {
    delete process.env.RAZORPAY_TEST_AFFORDABILITY_OFFER_ID;
  }
});

test("previously issued checkout sessions recover idempotently from late authorizations and captures after maintenance", async () => {
  const { createHash } = await import("node:crypto");
  const sendWebhook = async (event: string, paymentId: string) => {
    const payload = JSON.stringify({ event, payload: { payment: { entity: { id: paymentId } } } });
    const signature = createHmac("sha256", "fixture-webhook-secret").update(payload).digest("hex");
    const response = await originalFetch(`${base}/webhook`, {
      method: "POST",
      headers: { "Content-Type": "application/json", "x-razorpay-signature": signature },
      body: payload,
    });
    return { response, hash: createHash("sha256").update(payload).digest("hex") };
  };

  // 1) A PENDING checkout issued before maintenance receives a late authorization,
  //    then a late capture retried via webhook + background reconciliation.
  const pendingCheckout = await create(input("QR_PDF", false));
  const lateAuth = makePayment(pendingCheckout, "authorized");
  const authHook1 = await sendWebhook("payment.authorized", lateAuth.id);
  assert.equal(authHook1.response.status, 200);
  eventIds.push(authHook1.hash);
  // Duplicate authorization retry is idempotent and creates zero businesses/entitlements.
  assert.equal((await sendWebhook("payment.authorized", lateAuth.id)).response.status, 200);
  let [orderRow] = await db.select().from(productOrdersTable).where(eq(productOrdersTable.id, pendingCheckout.order.id));
  assert.equal(orderRow.paymentStatus, "AUTHORIZED");
  assert.equal(orderRow.provisioningStatus, "PENDING");
  assert.equal(orderRow.businessId, null);
  assert.equal((await db.select().from(productEntitlementsTable).where(eq(productEntitlementsTable.orderId, pendingCheckout.order.id))).length, 0);

  // Payment settles to captured after maintenance; concurrent webhook + order.paid + reconcile provision exactly once.
  payments.set(lateAuth.id, { ...lateAuth, status: "captured", captured: true });
  const remotePending = orders.get(pendingCheckout.razorpayOrderId)!;
  orders.set(remotePending.id, { ...remotePending, status: "paid" });
  const [capHook, orderPaidHook, reconciled] = await Promise.all([
    sendWebhook("payment.captured", lateAuth.id),
    sendWebhook("order.paid", lateAuth.id),
    reconcileProductOrder(pendingCheckout.order.id),
  ]);
  assert.equal(capHook.response.status, 200);
  assert.equal(orderPaidHook.response.status, 200);
  eventIds.push(capHook.hash, orderPaidHook.hash);
  assert.equal(reconciled.paymentStatus, "PAID");
  assert.equal(reconciled.provisioningStatus, "READY");

  // Re-delivering payment.captured after READY stays a verified no-op.
  assert.equal((await sendWebhook("payment.captured", lateAuth.id)).response.status, 200);
  [orderRow] = await db.select().from(productOrdersTable).where(eq(productOrdersTable.id, pendingCheckout.order.id));
  assert.equal(orderRow.paymentStatus, "PAID");
  assert.equal(orderRow.paymentId, lateAuth.id);
  assert.equal(orderRow.provisioningStatus, "READY");
  assert.ok(orderRow.businessId);
  assert.ok(orderRow.campaignId);
  const [provisionedBiz] = await db.select().from(businessesTable).where(eq(businessesTable.id, orderRow.businessId));
  assert.ok(provisionedBiz?.publicReviewUsageAccountId);
  const entitlements = await db.select().from(productEntitlementsTable).where(eq(productEntitlementsTable.orderId, pendingCheckout.order.id));
  assert.equal(entitlements.length, 1);
  assert.equal(entitlements[0].usageAccountId, provisionedBiz.publicReviewUsageAccountId);
  assert.equal(entitlements[0].businessId, provisionedBiz.id);
  assert.equal(await hasLifetimeReviewEntitlement(provisionedBiz.id), true);

  // 2) A previously FAILED checkout that receives a late retry capture after maintenance also recovers idempotently.
  const failedCheckout = await create(input("QR_PDF", false));
  const initialFail = makePayment(failedCheckout, "failed");
  const failHook = await sendWebhook("payment.failed", initialFail.id);
  assert.equal(failHook.response.status, 200);
  eventIds.push(failHook.hash);
  const lateRetryCapture = makePayment(failedCheckout, "captured");
  const recovered = await reconcileProductOrder(failedCheckout.order.id);
  assert.equal(recovered.paymentStatus, "PAID");
  assert.equal(recovered.paymentId, lateRetryCapture.id);
  assert.equal(recovered.provisioningStatus, "READY");
  const recoveredAgain = await reconcileProductOrder(failedCheckout.order.id);
  assert.equal(recoveredAgain.businessId, recovered.businessId);
  assert.equal((await db.select().from(productEntitlementsTable).where(eq(productEntitlementsTable.orderId, failedCheckout.order.id))).length, 1);
});

test("PAYMENT_ORDER_SETUP_PENDING orders with missing razorpay_order_id and multiple provider orders reconcile safely without duplicate provisioning", async () => {
  const { createHash } = await import("node:crypto");
  const sendWebhook = async (event: string, paymentId: string) => {
    const payload = JSON.stringify({ event, payload: { payment: { entity: { id: paymentId } } } });
    const signature = createHmac("sha256", "fixture-webhook-secret").update(payload).digest("hex");
    const response = await originalFetch(`${base}/webhook`, {
      method: "POST",
      headers: { "Content-Type": "application/json", "x-razorpay-signature": signature },
      body: payload,
    });
    return { response, hash: createHash("sha256").update(payload).digest("hex") };
  };

  // Case A: Webhook receipt-based resolution when razorpay_order_id IS NULL and 3 provider orders share the receipt.
  const dataA = input("QR_PDF", false);
  ambiguousCreate = true;
  await assert.rejects(createProductOrder(dataA), /temporarily unavailable/);
  const [setupPendingA] = await db.select().from(productOrdersTable).where(eq(productOrdersTable.requestId, dataA.requestId));
  assert.ok(setupPendingA);
  assert.equal(setupPendingA.razorpayOrderId, null);
  assert.equal(setupPendingA.issue, "PAYMENT_ORDER_SETUP_PENDING");
  localIds.push(setupPendingA.id);

  // Add two extra Razorpay orders for the same local receipt (simulating repeated ambiguous create retries).
  const aliasA1 = [...orders.values()].find(o => o.receipt === setupPendingA.id)!;
  const aliasA2 = { ...aliasA1, id: `order_${randomBytes(8).toString("hex")}`, status: "created" };
  const aliasA3 = { ...aliasA1, id: `order_${randomBytes(8).toString("hex")}`, status: "created" };
  orders.set(aliasA2.id, aliasA2);
  orders.set(aliasA3.id, aliasA3);

  // Wrong-amount payment on aliasA3 must fail validation and leave order unprovisioned.
  const badPay = {
    id: `pay_${randomBytes(8).toString("hex")}`, order_id: aliasA3.id,
    amount: setupPendingA.amount - 100, currency: "INR", status: "captured", captured: true,
    amount_refunded: 0, email: `bad-${run}@example.com`,
  };
  payments.set(badPay.id, badPay);
  await assert.rejects(applyVerifiedPayment(setupPendingA.id, badPay.id), /total does not match/);
  payments.delete(badPay.id);

  // Late authorization on aliasA3 resolves via receipt, validates, and waits for capture.
  const lateAuthA = makePayment({ order: setupPendingA, razorpayOrderId: aliasA3.id } as unknown as ProductCheckout, "authorized");
  const authRes = await sendWebhook("payment.authorized", lateAuthA.id);
  assert.equal(authRes.response.status, 200);
  eventIds.push(authRes.hash);
  let [rowA] = await db.select().from(productOrdersTable).where(eq(productOrdersTable.id, setupPendingA.id));
  assert.equal(rowA.paymentStatus, "AUTHORIZED");
  assert.equal(rowA.razorpayOrderId, aliasA3.id);
  assert.equal(rowA.businessId, null);
  assert.equal((await db.select().from(productEntitlementsTable).where(eq(productEntitlementsTable.orderId, setupPendingA.id))).length, 0);

  // Late capture on aliasA3 provisions exactly once.
  payments.set(lateAuthA.id, { ...lateAuthA, status: "captured", captured: true });
  orders.set(aliasA3.id, { ...aliasA3, status: "paid" });
  const capRes = await sendWebhook("payment.captured", lateAuthA.id);
  assert.equal(capRes.response.status, 200);
  eventIds.push(capRes.hash);
  [rowA] = await db.select().from(productOrdersTable).where(eq(productOrdersTable.id, setupPendingA.id));
  assert.equal(rowA.paymentStatus, "PAID");
  assert.equal(rowA.paymentId, lateAuthA.id);
  assert.equal(rowA.provisioningStatus, "READY");
  assert.ok(rowA.businessId);
  const originalBusinessIdA = rowA.businessId;

  // A second late capture arriving on a different alias order (aliasA2) for the same receipt must NOT duplicate provisioning.
  const secondAliasCapture = makePayment({ order: setupPendingA, razorpayOrderId: aliasA2.id } as unknown as ProductCheckout, "captured");
  const dupAliasRes = await sendWebhook("payment.captured", secondAliasCapture.id);
  assert.equal(dupAliasRes.response.status, 200);
  eventIds.push(dupAliasRes.hash);
  [rowA] = await db.select().from(productOrdersTable).where(eq(productOrdersTable.id, setupPendingA.id));
  assert.equal(rowA.paymentId, lateAuthA.id);
  assert.equal(rowA.businessId, originalBusinessIdA);
  assert.equal((await db.select().from(productEntitlementsTable).where(eq(productEntitlementsTable.orderId, setupPendingA.id))).length, 1);

  // Case B: Background monitor reconciles a PAYMENT_ORDER_SETUP_PENDING order with 3 provider orders
  // (empty newest alias, failed middle alias, captured oldest alias) without creating any new Razorpay order.
  const dataB = input("QR_PDF", false);
  ambiguousCreate = true;
  await assert.rejects(createProductOrder(dataB), /temporarily unavailable/);
  const [setupPendingB] = await db.select().from(productOrdersTable).where(eq(productOrdersTable.requestId, dataB.requestId));
  assert.ok(setupPendingB);
  assert.equal(setupPendingB.razorpayOrderId, null);
  localIds.push(setupPendingB.id);

  const aliasB1 = [...orders.values()].find(o => o.receipt === setupPendingB.id)!;
  const aliasB2 = { ...aliasB1, id: `order_${randomBytes(8).toString("hex")}`, status: "attempted" };
  const aliasB3 = { ...aliasB1, id: `order_${randomBytes(8).toString("hex")}`, status: "created" };
  orders.set(aliasB2.id, aliasB2);
  orders.set(aliasB3.id, aliasB3);
  makePayment({ order: setupPendingB, razorpayOrderId: aliasB2.id } as unknown as ProductCheckout, "failed");
  const capturedOnOldestAlias = makePayment({ order: setupPendingB, razorpayOrderId: aliasB1.id } as unknown as ProductCheckout, "captured");

  const monitorNow = new Date(Date.now() + 2 * 60 * 60 * 1000);
  const createdBeforeMonitor = new Date(monitorNow.getTime() - 6 * 60 * 1000);
  await db.update(productOrdersTable).set({
    createdAt: createdBeforeMonitor,
    updatedAt: createdBeforeMonitor,
    reconciliationCheckedAt: null,
  }).where(eq(productOrdersTable.id, setupPendingB.id));
  const orderCountBeforeMonitor = orders.size;

  const monitorResult = await monitorUnconfirmedProductPayments({ now: monitorNow, batchSize: 1 });
  assert.deepEqual(monitorResult, { examined: 1, attempted: 1, errors: 0 });
  assert.equal(orders.size, orderCountBeforeMonitor, "monitor must not create new Razorpay orders");
  const [rowB] = await db.select().from(productOrdersTable).where(eq(productOrdersTable.id, setupPendingB.id));
  assert.equal(rowB.paymentStatus, "PAID");
  assert.equal(rowB.paymentId, capturedOnOldestAlias.id);
  assert.equal(rowB.razorpayOrderId, aliasB1.id);
  assert.equal(rowB.provisioningStatus, "READY");
  assert.ok(rowB.businessId);
  assert.ok(rowB.reconciliationCheckedAt && rowB.reconciliationCheckedAt >= rowB.updatedAt);
  assert.equal((await db.select().from(productEntitlementsTable).where(eq(productEntitlementsTable.orderId, setupPendingB.id))).length, 1);
});
