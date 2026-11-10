import type { RequestHandler } from "express";
import { createHash } from "node:crypto";
import { db, productOrdersTable, productPaymentEventsTable } from "@workspace/db";
import { eq } from "drizzle-orm";
import { validSignature, razorpayRequest, type RazorpayPayment } from "../services/razorpayService";
import { getRazorpayCredentials } from "../services/razorpayConfig";
import { applyVerifiedPayment } from "../services/productOrderService";

/** Mounted with express.raw BEFORE JSON/Clerk. Store no provider PII or raw payload. */
export const razorpayWebhook: RequestHandler = async (req, res) => {
  const raw: unknown = req.body;
  const credentials = getRazorpayCredentials();
  if (!credentials) { res.status(503).json({ code: "PAYMENT_NOT_CONFIGURED" }); return; }
  if (!Buffer.isBuffer(raw) || !validSignature(raw, req.get("x-razorpay-signature") ?? "", credentials.webhookSecret)) {
    res.status(400).json({ code: "INVALID_WEBHOOK_SIGNATURE" }); return;
  }
  const bodyHash = createHash("sha256").update(raw).digest("hex");
  // The event header isn't covered by the body signature; body-hash identity
  // prevents a forged header from suppressing a different valid event.
  const eventId = bodyHash;
  const [processed] = await db.select().from(productPaymentEventsTable).where(eq(productPaymentEventsTable.id, eventId));
  if (processed) { res.json({ received: true }); return; }
  let event: { event?: string; payload?: { payment?: { entity?: { id?: string } }; refund?: { entity?: { payment_id?: string } }; dispute?: { entity?: { payment_id?: string } } } };
  try { event = JSON.parse(raw.toString("utf8")); } catch { res.status(400).json({ code: "INVALID_WEBHOOK" }); return; }
  const type = typeof event?.event === "string" ? event.event : "";
  if (!["payment.captured", "payment.authorized", "payment.failed", "order.paid", "refund.processed",
    "payment.dispute.created", "payment.dispute.lost", "payment.dispute.won", "payment.dispute.closed"].includes(type)) {
    res.json({ received: true }); return;
  }
  const paymentId = event.payload?.payment?.entity?.id ??
    event.payload?.refund?.entity?.payment_id ?? event.payload?.dispute?.entity?.payment_id;
  if (!paymentId || !/^pay_[a-zA-Z0-9]+$/.test(paymentId)) {
    res.status(400).json({ code: "INVALID_WEBHOOK_PAYMENT" }); return;
  }
  // API lookup, rather than taking amounts/order IDs from the event snapshot.
  const payment = await razorpayRequest<RazorpayPayment>(`payments/${paymentId}`);
  const [order] = await db.select().from(productOrdersTable).where(eq(productOrdersTable.razorpayOrderId, payment.order_id));
  if (order) await applyVerifiedPayment(order.id, paymentId, type.startsWith("payment.dispute."));
  await db.insert(productPaymentEventsTable).values({ id: eventId, bodyHash }).onConflictDoNothing();
  res.json({ received: true });
};
