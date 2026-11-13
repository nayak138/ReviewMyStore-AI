import assert from "node:assert/strict";
import { createHmac, randomBytes, randomUUID } from "node:crypto";
import { before, after, test } from "node:test";
import express from "express";
import type { Server } from "node:http";
import { and, eq, inArray, or } from "drizzle-orm";
import {
  db, pool, productOrdersTable, productEntitlementsTable, productPaymentEventsTable,
  businessesTable, campaignsTable, organizationsTable, usersTable,
  platformBusinessWorkspaceTable, platformBusinessAuditTable, platformBusinessStaffTable,
  businessUsagePeriodsTable, reviewGenerationReservationsTable,
} from "@workspace/db";
import { openrouter } from "@workspace/integrations-openrouter-ai";
import type { ProductOrderInput, ProductCheckout, ProductOrderStatus } from "@workspace/api-zod";
import { setRateLimitStoreForTesting } from "../middlewares/rateLimit";
import { generatePublicReview } from "./publicReviewService";
import { hasLifetimeReviewEntitlement } from "./productEntitlementService";
import {
  ABANDONED_PRODUCT_ORDER_CLEANUP_BATCH_SIZE,
  cleanupAbandonedProductOrderPersonalData,
  createProductOrder,
  provisionProductOrder,
  retryProductOrder,
  updateProductFulfilment,
} from "./productOrderService";
import { sendProductOrderConfirmationEmail, type ProductOrderEmailPayload } from "./productOrderEmailService";
import { productOffer } from "./productCatalog";
import { validSignature } from "./razorpayService";

const run = randomUUID();
// Synthetic credentials exclusively inside this test process.
process.env.NODE_ENV = "test";
// Product-offer tests opt into pricing/offer flags explicitly below. Keep
// development preview configuration from changing their historical defaults.
delete process.env.RAZORPAY_PRODUCT_PROMOTIONS_ENABLED;
delete process.env.RAZORPAY_TEST_AFFORDABILITY_OFFER_ID;
process.env.RAZORPAY_KEY_ID = "rzp_test_fixture";
process.env.RAZORPAY_KEY_SECRET = "fixture-api-secret";
process.env.RAZORPAY_WEBHOOK_SECRET = "fixture-webhook-secret";
process.env.SUPER_ADMIN_EMAILS = `qr-admin-${run}@example.com`;
const originalFetch = globalThis.fetch;
const originalAI = openrouter.chat.completions.create;
const orders = new Map<string, {
  id: string; amount: number; currency: string; receipt: string; status: string;
  line_items_total?: number; shipping_fee?: number; cod_fee?: number;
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
    productId, acceptedTerms: true,
    business: { name: `Checkout fixture ${randomUUID()}`, category: "Cafe", phone: "+919876543210",
      googlePlaceId: `fixture-${randomUUID()}`, website: "https://example.com" },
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
  globalThis.fetch = async (url, init) => {
    const parsed = new URL(String(url));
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
      items: [...payments.values()].filter(p => p.order_id === path.split("/")[1]).map(({ id }) => ({ id })),
    };
    else if (path.startsWith("orders/")) result = orders.get(path.split("/")[1]);
    else if (path.startsWith("payments/")) {
      const paymentId = path.split("/")[1];
      const currentPayment = payments.get(paymentId);
      if (currentPayment?.offers) assert.equal(parsed.searchParams.get("expand[]"), "offers");
      result = currentPayment;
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
  const app = express();
  app.post("/webhook", express.raw({ type: "application/json" }), razorpayWebhook);
  app.use(express.json());
  app.use(async (req, _res, next) => {
    const userId = req.header("x-test-user");
    const [user] = userId ? await db.select().from(usersTable).where(eq(usersTable.id, userId)) : [];
    Object.assign(req, { auth: Object.assign(() => ({ userId: user?.clerkUserId ?? null, tokenType: "session_token" }),
      { [Symbol.for("@clerk/express.auth")]: true }), log: { warn() {}, info() {}, error() {} } });
    next();
  });
  app.use(routes);
  server = app.listen(0);
  await new Promise<void>(resolve => server.once("listening", resolve));
  const address = server.address(); assert.ok(address && typeof address !== "string");
  base = `http://127.0.0.1:${address.port}`;
});
after(async () => {
  globalThis.fetch = originalFetch; openrouter.chat.completions.create = originalAI; restoreLimiter();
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
    await db.delete(productEntitlementsTable).where(inArray(productEntitlementsTable.orderId, ids));
    await db.delete(productOrdersTable).where(inArray(productOrdersTable.id, ids));
    await db.delete(platformBusinessAuditTable).where(inArray(platformBusinessAuditTable.targetId, [...ids, ...businessIds]));
    await db.delete(reviewGenerationReservationsTable).where(inArray(reviewGenerationReservationsTable.campaignId, testRows.flatMap(r => r.campaignId ? [r.campaignId] : [])));
    if (businessIds.length) await db.delete(businessesTable).where(inArray(businessesTable.id, businessIds));
  }
  if (eventIds.length) await db.delete(productPaymentEventsTable).where(inArray(productPaymentEventsTable.id, eventIds));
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
  assert.deepEqual(productOffer(testEnv).products.map(p => p.total), [99900, 189900]);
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
  const promotionEnv = { ...isolatedTestEnv, RAZORPAY_PRODUCT_PROMOTIONS_ENABLED: "true" };
  const promotionalOffer = productOffer(promotionEnv);
  assert.deepEqual(promotionalOffer.products.map(p => p.total), [99900, 209900]);
  assert.equal(promotionalOffer.promotion?.code, "SAVE200");
  assert.equal(promotionalOffer.affordabilityOffer, null, "never send a live offer ID to test checkout");
  const sandboxOffer = productOffer({
    ...isolatedTestEnv, RAZORPAY_PRODUCT_PROMOTIONS_ENABLED: "true",
    RAZORPAY_TEST_AFFORDABILITY_OFFER_ID: "offer_testfixture",
  });
  assert.equal(sandboxOffer.affordabilityOffer?.offerId, "offer_testfixture");
  assert.equal(sandboxOffer.razorpayKeyId, "rzp_test_isolated");
  const nativeOffer = productOffer({
    ...developmentLiveEnv, NODE_ENV: "production", RAZORPAY_CHECKOUT_ENABLED: "true",
    RAZORPAY_PRODUCT_PROMOTIONS_ENABLED: "true",
  });
  assert.equal(nativeOffer.affordabilityOffer?.offerId, "offer_TzpGGJk9UroV6x");
  assert.equal(nativeOffer.affordabilityOffer?.discountAmount, 10000);
  assert.equal(nativeOffer.razorpayKeyId, developmentLiveEnv.RAZORPAY_KEY_ID);
});

test("business details and consent are server enforced; Razorpay collects checkout email", async () => {
  const valid = input("NFC_STANDEE");
  for (const patch of [{ acceptedTerms: false }, { business: { ...valid.business, phone: "" } },
    { business: { ...valid.business, name: "" } }]) {
    const r = await req("/product-orders", { ...valid, ...patch }); assert.equal(r.status, 400);
  }
  assert.equal((await req("/product-orders", valid)).status, 200);
  const data = input();
  const response = await req("/product-orders", { ...data, amount: 1 });
  assert.equal(response.status, 200);
  pdf = await response.json() as ProductCheckout;
  localIds.push(pdf.order.id);
  assert.equal(pdf.order.amount, 99900);
  assert.equal((await db.select().from(businessesTable).where(eq(businessesTable.id, pdf.order.id))).length, 0);
  assert.equal((await db.select().from(productEntitlementsTable).where(eq(productEntitlementsTable.orderId, pdf.order.id))).length, 0);
  assert.equal((await db.select().from(productOrdersTable).where(eq(productOrdersTable.id, pdf.order.id)))[0].buyerEmail, null);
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
  for (const key of ["buyerEmail", "shipping", "accessHash", "paymentEmail"]) assert.ok(!(key in body));
  assert.equal((await req(`/product-orders/${pdf.order.id}/status`, { accessToken: "0".repeat(64) })).status, 404);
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
    assert.match(deliveries[1].payload.text, /https:\/\/reviewmystore-test\.replit\.dev\/review\//);
    assert.doesNotMatch(deliveries[1].payload.text, /https:\/\/5-star\.ai\/review\//);
    assert.match(deliveries[1].payload.text, /standard-layout QR PDF.*attached/i);
    assert.match(deliveries[1].payload.html, /Open your campaign link/);
    assert.match(deliveries[1].payload.html, /src="https:\/\/reviewmystore-test\.replit\.dev\/brand\/dark-logo\.png"/);
    assert.match(deliveries[1].payload.html, /src="https:\/\/reviewmystore-test\.replit\.dev\/brand\/favicon\.png"/);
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
test("standee total and shipping persist; reconcile recovers a missed callback", async () => {
  const data = input("NFC_STANDEE"); standee = await create(data);
  assert.equal(standee.order.amount, 189900); assert.equal(standee.order.shippingAmount, 10000);
  makePayment(standee);
  const response = await req(`/product-orders/${standee.order.id}/reconcile`, { accessToken: data.accessToken });
  assert.equal((await response.json() as ProductOrderStatus).provisioningStatus, "READY");
  const [row] = await db.select().from(productOrdersTable).where(eq(productOrdersTable.id, standee.order.id));
  assert.equal(row.shipping?.city, "Jaipur");
  const standeeEmails: ProductOrderEmailPayload[] = [];
  await sendProductOrderConfirmationEmail(standee.order.id, async (payload) => {
    standeeEmails.push(payload);
    return { id: "standee_email_fixture" };
  });
  assert.equal(standeeEmails.length, 1);
  assert.equal(standeeEmails[0].attachments?.length, 1);
  assert.equal(standeeEmails[0].attachments?.[0].content_type, "application/pdf");
  assert.equal(
    Buffer.from(standeeEmails[0].attachments![0].content, "base64").subarray(0, 4).toString(),
    "%PDF",
  );
  assert.match(standeeEmails[0].subject, /NFC standee order is confirmed/);
  assert.match(standeeEmails[0].text, /dispatched soon/);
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
test("active authorizations retain details until an uncaptured refund confirms expiry", async () => {
  const data = input();
  const checkout = await create(data);
  const payment = makePayment(checkout, "authorized");
  const now = new Date();
  const old = new Date(now.getTime() - 31 * 86400_000);
  await db.update(productOrdersTable).set({ createdAt: old, updatedAt: old })
    .where(eq(productOrdersTable.id, checkout.order.id));

  const active = await cleanupAbandonedProductOrderPersonalData({ now, batchSize: 1, dryRun: true });
  assert.deepEqual(active, { examined: 1, scrubbed: 0, preserved: 1, errors: 0 });
  const [stillAuthorized] = await db.select().from(productOrdersTable)
    .where(eq(productOrdersTable.id, checkout.order.id));
  assert.equal(stillAuthorized.buyerEmail, null);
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
  const now = new Date();
  const old = new Date(now.getTime() - 31 * 86400_000);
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
  assert.equal(captured.buyerEmail, null);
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
  const now = new Date();
  const oldest = new Date(now.getTime() - 32 * 86400_000);
  await db.update(productOrdersTable).set({ createdAt: oldest, updatedAt: oldest }).where(eq(productOrdersTable.id, ambiguous.id));
  await db.update(productOrdersTable).set({
    createdAt: new Date(now.getTime() - 31 * 86400_000),
    updatedAt: new Date(now.getTime() - 31 * 86400_000),
  }).where(eq(productOrdersTable.id, second.order.id));

  providerUnavailable = true;
  const unavailable = await cleanupAbandonedProductOrderPersonalData({ now, batchSize: 1, dryRun: true });
  providerUnavailable = false;
  assert.deepEqual(unavailable, { examined: 1, scrubbed: 0, preserved: 0, errors: 1 });
  const preview = await cleanupAbandonedProductOrderPersonalData({ now, batchSize: 1, dryRun: true });
  assert.deepEqual(preview, { examined: 1, scrubbed: 1, preserved: 0, errors: 0 });
  const [beforeApply] = await db.select().from(productOrdersTable).where(eq(productOrdersTable.id, ambiguous.id));
  assert.equal(beforeApply.buyerEmail, null);
  assert.equal(beforeApply.razorpayOrderId, null);
  assert.ok(ABANDONED_PRODUCT_ORDER_CLEANUP_BATCH_SIZE >= 1);

  const applied = await cleanupAbandonedProductOrderPersonalData({ now, batchSize: 1 });
  assert.deepEqual(applied, { examined: 1, scrubbed: 1, preserved: 0, errors: 0 });
  const [scrubbed] = await db.select().from(productOrdersTable).where(eq(productOrdersTable.id, ambiguous.id));
  assert.ok(scrubbed.razorpayOrderId);
  assert.equal(scrubbed.accessHash, null);
  assert.equal(scrubbed.inputHash, null);
  assert.equal(scrubbed.buyerEmail, null);
  assert.equal(scrubbed.paymentEmail, null);
  assert.equal(scrubbed.businessDetails, null);
  assert.equal(scrubbed.shipping, null);
  assert.ok(scrubbed.personalDataScrubbedAt);
  assert.equal(scrubbed.businessId, null);
  assert.equal((await db.select().from(productEntitlementsTable).where(eq(productEntitlementsTable.orderId, ambiguous.id))).length, 0);
  const [notYetProcessed] = await db.select().from(productOrdersTable).where(eq(productOrdersTable.id, second.order.id));
  assert.ok(notYetProcessed.businessDetails);
  const adminResponse = await req("/admin/product-orders", undefined, staffId);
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
  const [campaign] = await db.select().from(campaignsTable).where(eq(campaignsTable.businessId, business.id));
  openrouter.chat.completions.create = (async (options: { max_tokens: number }) => {
    assert.equal(options.max_tokens, 800);
    return { choices: [{ message: { content: "A helpful local shop." } }] };
  }) as unknown as typeof openrouter.chat.completions.create;
  const generate = () => generatePublicReview(business.slug, campaign.slug, randomUUID(), ["local shop"], { rating: 5, tone: "SHORT_DIRECT" });
  await generate();
  await db.update(businessUsagePeriodsTable).set({ used: 600 }).where(and(eq(businessUsagePeriodsTable.businessId, business.id), eq(businessUsagePeriodsTable.metric, "PUBLIC_AI_GENERATIONS")));
  await generate();
  openrouter.chat.completions.create = (async () => { throw new Error("fixture AI failure"); }) as unknown as typeof openrouter.chat.completions.create;
  await assert.rejects(generate());
  const [org] = await db.select().from(organizationsTable).where(eq(organizationsTable.id, orgId));
  assert.equal(org.aiQuota, 0);
  const [usage] = await db.select().from(businessUsagePeriodsTable).where(and(eq(businessUsagePeriodsTable.businessId, business.id), eq(businessUsagePeriodsTable.metric, "PUBLIC_AI_GENERATIONS")));
  assert.equal(usage.used, 601); assert.equal(usage.reserved, 0);
});

test("SAVE200 is returned only for an eligible Magic order and validates the reduced captured total", async () => {
  const oldPromotionFlag = process.env.RAZORPAY_PRODUCT_PROMOTIONS_ENABLED;
  process.env.RAZORPAY_PRODUCT_PROMOTIONS_ENABLED = "true";
  try {
    const data = input("NFC_STANDEE", false);
    const checkout = await create(data);
    assert.equal(checkout.order.amount, 209900);
    assert.equal(checkout.magicCheckout, true);
    const standeeAddress = encodeURIComponent(JSON.stringify([
      { id: "0", zipcode: "302001", country: "IN", state_code: "RJ" },
    ]));
    const standeeShipping = await req(
      `/product-offer/shipping-info?order_id=${checkout.order.id}&razorpay_order_id=${checkout.razorpayOrderId.replace(/^order_/, "")}&contact=%2B919876543210&addresses=${standeeAddress}`,
    );
    assert.equal(standeeShipping.status, 200);
    const standeeShippingBody = await standeeShipping.json() as { addresses: Array<{ shipping_methods: Array<{ shipping_fee: number }> }> };
    assert.equal(standeeShippingBody.addresses[0].shipping_methods[0].shipping_fee, 10000);
    const available = await req(`/product-offer/promotions?order_id=${checkout.order.id}`);
    assert.equal(available.status, 200);
    assert.deepEqual((await available.json() as { promotions: Array<{ code: string }> }).promotions.map(p => p.code), ["SAVE200"]);

    const applied = await req(`/product-offer/apply-promotion?order_id=${checkout.order.id}&code=SAVE200`);
    const appliedBody = await applied.json() as { promotion?: { value: number; code: string } };
    assert.equal(applied.status, 200);
    assert.equal(appliedBody.promotion?.code, "SAVE200");
    assert.equal(appliedBody.promotion?.value, 20000);

    const payment = makePayment(checkout);
    payment.amount = 189900;
    payments.set(payment.id, payment);
    const remote = orders.get(checkout.razorpayOrderId)!;
    orders.set(remote.id, {
      ...remote,
      amount: 189900,
      line_items_total: 199900,
      shipping_fee: 10000,
      promotions: [{
        code: "SAVE200", type: "coupon", value: 20000,
        reference_id: "5star-save200-2027-01-15",
      }],
    });

    const verified = await verify(checkout, data.accessToken, payment);
    assert.equal(verified.status, 200);
    const result = await verified.json() as ProductOrderStatus;
    assert.equal(result.paymentStatus, "PAID");
    assert.equal(result.amount, 189900);
    assert.equal(result.shippingAmount, 10000);

    const invalid = await req(`/product-offer/apply-promotion?order_id=${checkout.order.id}&code=OTHER`);
    const invalidBody = await invalid.json() as { failure_code?: string };
    assert.equal(invalidBody.failure_code, "INVALID_COUPON");

    const pdfData = input("QR_PDF", false);
    const pdfCheckout = await create(pdfData);
    assert.equal(pdfCheckout.magicCheckout, true);
    assert.equal(pdfCheckout.order.amount, 99900);
    const pdfShippingAddress = encodeURIComponent(JSON.stringify([
      { id: "0", zipcode: "302001", country: "IN" },
    ]));
    const pdfShipping = await req(
      `/product-offer/shipping-info?order_id=${pdfCheckout.order.id}&razorpay_order_id=${pdfCheckout.razorpayOrderId.replace(/^order_/, "")}&contact=%2B919876543210&addresses=${pdfShippingAddress}`,
    );
    const pdfShippingBody = await pdfShipping.json() as { addresses: Array<{ shipping_methods: Array<{ shipping_fee: number }> }> };
    assert.equal(pdfShippingBody.addresses[0].shipping_methods[0].shipping_fee, 0);
    const pdfPromotions = await req(`/product-offer/promotions?order_id=${pdfCheckout.order.id}`);
    assert.deepEqual((await pdfPromotions.json() as { promotions: Array<{ code: string }> }).promotions.map(p => p.code), ["SAVE200"]);

    const pdfPayment = makePayment(pdfCheckout);
    pdfPayment.amount = 79900;
    payments.set(pdfPayment.id, pdfPayment);
    const pdfRemote = orders.get(pdfCheckout.razorpayOrderId)!;
    orders.set(pdfRemote.id, {
      ...pdfRemote,
      amount: 79900,
      line_items_total: 79900,
      shipping_fee: 0,
      cod_fee: 0,
      promotions: [{
        code: "SAVE200", type: "coupon", value: 20000,
        reference_id: "5star-save200-2027-01-15",
      }],
    });
    const pdfVerified = await verify(pdfCheckout, pdfData.accessToken, pdfPayment);
    assert.equal(pdfVerified.status, 200);
    const pdfResult = await pdfVerified.json() as ProductOrderStatus;
    assert.equal(pdfResult.paymentStatus, "PAID");
    assert.equal(pdfResult.amount, 79900);
    assert.equal(pdfResult.shippingAmount, 0);
  } finally {
    if (oldPromotionFlag === undefined) delete process.env.RAZORPAY_PRODUCT_PROMOTIONS_ENABLED;
    else process.env.RAZORPAY_PRODUCT_PROMOTIONS_ENABLED = oldPromotionFlag;
  }
});

test("native offer orders pass the offer to Razorpay and fulfil both products at the exact stacked total", async () => {
  const oldFlag = process.env.RAZORPAY_PRODUCT_PROMOTIONS_ENABLED;
  const oldTestOfferId = process.env.RAZORPAY_TEST_AFFORDABILITY_OFFER_ID;
  process.env.RAZORPAY_PRODUCT_PROMOTIONS_ENABLED = "true";
  process.env.RAZORPAY_TEST_AFFORDABILITY_OFFER_ID = "offer_testfixture";
  try {
    for (const productId of ["QR_PDF", "NFC_STANDEE"] as const) {
      const data = input(productId, false);
      const checkout = await create(data);
      const remote = orders.get(checkout.razorpayOrderId)!;
      assert.equal(checkout.order.amount, productId === "QR_PDF" ? 99900 : 209900);
      assert.deepEqual(remote.offers, ["offer_testfixture"]);
      const payment = makePayment(checkout);
      payment.amount = checkout.order.amount - 30000;
      payments.set(payment.id, {
        ...payment, offers: { count: 1, items: [{ id: "offer_testfixture" }] },
      });
      const paidOrder = orders.get(checkout.razorpayOrderId)!;
      orders.set(paidOrder.id, {
        ...paidOrder, shipping_fee: checkout.order.shippingAmount, cod_fee: 0,
        promotions: [{
          code: "SAVE200", type: "coupon", value: 20000,
          reference_id: "5star-save200-2027-01-15",
        }],
      });
      const response = await verify(checkout, data.accessToken, payment);
      assert.equal(response.status, 200);
      const status = await response.json() as ProductOrderStatus;
      assert.equal(status.paymentStatus, "PAID");
      assert.equal(status.provisioningStatus, "READY");
      assert.equal(status.amount, productId === "QR_PDF" ? 69900 : 179900);
      assert.equal(status.shippingAmount, productId === "QR_PDF" ? 0 : 10000);
    }
  } finally {
    if (oldFlag === undefined) delete process.env.RAZORPAY_PRODUCT_PROMOTIONS_ENABLED;
    else process.env.RAZORPAY_PRODUCT_PROMOTIONS_ENABLED = oldFlag;
    if (oldTestOfferId === undefined) delete process.env.RAZORPAY_TEST_AFFORDABILITY_OFFER_ID;
    else process.env.RAZORPAY_TEST_AFFORDABILITY_OFFER_ID = oldTestOfferId;
  }
});
