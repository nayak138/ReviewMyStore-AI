import type { RequestHandler } from "express";
import { recordProductOrderEmailBounce } from "../services/productOrderEmailService";
import { verifyResendWebhookPayload } from "../services/resendWebhookVerification";

type ResendWebhookEvent = {
  type?: unknown;
  created_at?: unknown;
  data?: {
    email_id?: unknown;
  };
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value && typeof value === "object" && !Array.isArray(value));
}

/** Mounted with express.raw before JSON parsing; never log or persist the payload. */
export const resendEmailWebhook: RequestHandler = async (req, res): Promise<void> => {
  const raw: unknown = req.body;
  const secret = process.env.RESEND_WEBHOOK_SECRET?.trim();
  if (!secret) {
    res.status(503).json({ code: "EMAIL_WEBHOOK_NOT_CONFIGURED" });
    return;
  }
  if (!Buffer.isBuffer(raw)) {
    res.status(400).json({ code: "INVALID_WEBHOOK_BODY" });
    return;
  }

  const eventId = req.get("svix-id") ?? "";
  const timestamp = req.get("svix-timestamp") ?? "";
  const signature = req.get("svix-signature") ?? "";
  let event: unknown;
  try {
    // Resend uses the Svix header names; verification maps them to the
    // standard webhook header names without changing the signed raw body.
    event = verifyResendWebhookPayload(raw, {
      id: eventId,
      timestamp,
      signature,
    }, secret);
  } catch {
    res.status(400).json({ code: "INVALID_WEBHOOK_SIGNATURE" });
    return;
  }

  if (!isRecord(event) || event.type !== "email.bounced") {
    res.json({ received: true });
    return;
  }

  const data = event.data as ResendWebhookEvent["data"];
  const emailId = data?.email_id;
  const createdAt = typeof event.created_at === "string" ? new Date(event.created_at) : null;
  if (typeof emailId !== "string" || !emailId || emailId.length > 255 ||
      !eventId || eventId.length > 255 || !createdAt || Number.isNaN(createdAt.getTime())) {
    res.status(400).json({ code: "INVALID_WEBHOOK_EVENT" });
    return;
  }

  await recordProductOrderEmailBounce(eventId, emailId, createdAt);
  res.json({ received: true });
};
