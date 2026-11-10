import assert from "node:assert/strict";
import { createHmac, randomBytes, randomUUID } from "node:crypto";
import { before, after, test } from "node:test";
import express from "express";
import type { Server } from "node:http";
import { and, eq, inArray } from "drizzle-orm";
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
import { createProductOrder, provisionProductOrder, retryProductOrder, updateProductFulfilment } from "./productOrderService";
import { productOffer } from "./productCatalog";
import { validSignature } from "./razorpayService";

const run = randomUUID();
// Synthetic credentials exclusively inside this test process.
process.env.NODE_ENV = "test";
process.env.RAZORPAY_KEY_ID = "rzp_test_fixture";
process.env.RAZORPAY_KEY_SECRET = "fixture-api-secret";
process.env.RAZORPAY_WEBHOOK_SECRET = "fixture-webhook-secret";
process.env.SUPER_ADMIN_EMAILS = `qr-admin-${run}@example.com`;
const originalFetch = globalThis.fetch;
const originalAI = openrouter.chat.completions.create;
const orders = new Map<string, { id: string; amount: number; currency: string; receipt: string; status: string }>();
const payments = new Map<string, { id: string; order_id: string; amount: number; currency: string; status: string; captured: boolean; amount_refunded: number; email: string }>();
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
const restoreLimiter = setRateLimitStoreForTesting({ async increment(_key, ttlMs) { return { count: 1, ttlMs }; } });

function input(productId: "QR_PDF" | "NFC_STANDEE" = "QR_PDF"): ProductOrderInput {
  const value: ProductOrderInput = {
    requestId: randomUUID(), accessToken: randomBytes(32).toString("hex"),
    productId, buyerEmail: `qr-buyer-${run}@example.com`, acceptedTerms: true,
    business: { name: `Checkout fixture ${randomUUID()}`, category: "Cafe", phone: "+919876543210",
      googlePlaceId: `fixture-${randomUUID()}`, website: "https://example.com" },
    ...(productId === "NFC_STANDEE" ? { shipping: { recipient: "Test buyer", phone: "+919876543210",
      line1: "42 Test Road", city: "Jaipur", state: "Rajasthan", postalCode: "302001", country: "IN" as const } } : {}),
  };
  inputs.push(value);
  return value;
}
function makePayment(checkout: ProductCheckout, status = "captured") {
  const p = { id: `pay_${randomBytes(8).toString("hex")}`, order_id: checkout.razorpayOrderId,
    amount: checkout.order.amount, currency: "INR", status, captured: status === "captured",
    amount_refunded: 0, email: `payment-${run}@example.com` };
  payments.set(p.id, p); return p;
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
      orders.set(remote.id, remote); result = remote;
    } else if (path === "orders") result = { items: [...orders.values()].filter(o => o.receipt === parsed.searchParams.get("receipt")) };
    else if (path.startsWith("payments/")) result = payments.get(path.split("/")[1]);
    else if (path.endsWith("/payments")) result = { items: [...payments.values()].filter(p => p.order_id === path.split("/")[1]) };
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
  const testRows = await db.select().from(productOrdersTable).where(inArray(productOrdersTable.requestId, inputs.map(i => i.requestId)));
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
  assert.deepEqual(productOffer().products.map(p => p.total), [99900, 187900]);
  assert.equal(productOffer().shippingArea, "India only");
  process.env.NODE_ENV = "production"; assert.equal(productOffer().checkoutEnabled, false);
  process.env.NODE_ENV = "test"; process.env.RAZORPAY_KEY_ID = "rzp_live_fixture";
  assert.equal(productOffer().checkoutEnabled, false);
  process.env.RAZORPAY_KEY_ID = "rzp_test_fixture";
});
test("required email, phone, shipping, INR price and consent are server enforced", async () => {
  const valid = input("NFC_STANDEE");
  for (const patch of [{ buyerEmail: "" }, { acceptedTerms: false }, { business: { ...valid.business, phone: "" } },
    { shipping: undefined }, { shipping: { ...valid.shipping, country: "US" } }]) {
    const r = await req("/product-orders", { ...valid, ...patch }); assert.equal(r.status, 400);
  }
  const data = input();
  const response = await req("/product-orders", { ...data, amount: 1 });
  assert.equal(response.status, 200);
  pdf = await response.json() as ProductCheckout;
  localIds.push(pdf.order.id);
  assert.equal(pdf.order.amount, 99900);
  assert.equal((await db.select().from(businessesTable).where(eq(businessesTable.id, pdf.order.id))).length, 0);
  assert.equal((await db.select().from(productEntitlementsTable).where(eq(productEntitlementsTable.orderId, pdf.order.id))).length, 0);
});
test("retries use one local/provider order and reject changed details or credentials", async () => {
  const data = inputs[1];
  const repeated = await createProductOrder(data);
  assert.equal(repeated.order.id, pdf.order.id);
  assert.equal(repeated.razorpayOrderId, pdf.razorpayOrderId);
  await assert.rejects(createProductOrder({ ...data, buyerEmail: "other@example.com" }), /saved details/);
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
test("standee total and shipping persist; reconcile recovers a missed callback", async () => {
  const data = input("NFC_STANDEE"); standee = await create(data);
  assert.equal(standee.order.amount, 187900); assert.equal(standee.order.shippingAmount, 8000);
  makePayment(standee);
  const response = await req(`/product-orders/${standee.order.id}/reconcile`, { accessToken: data.accessToken });
  assert.equal((await response.json() as ProductOrderStatus).provisioningStatus, "READY");
  const [row] = await db.select().from(productOrdersTable).where(eq(productOrdersTable.id, standee.order.id));
  assert.equal(row.shipping?.city, "Jaipur");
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
