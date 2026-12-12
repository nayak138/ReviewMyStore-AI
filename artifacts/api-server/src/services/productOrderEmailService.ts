import { createHash } from "node:crypto";
import { and, eq, inArray } from "drizzle-orm";
import { ReplitConnectors } from "@replit/connectors-sdk";
import {
  db,
  businessesTable,
  campaignsTable,
  productOrdersTable,
  productOrderEmailEventsTable,
  platformBusinessAuditTable,
  redirectLinksTable,
  type ProductOrder,
} from "@workspace/db";
import { getProductOrderOrigin } from "../lib/publicAppOrigin";
import { logger } from "../lib/logger";
import { generateQrPdf } from "./qrService";
import { normalizeProductOrderEmail } from "./productOrderEmailAddress";
import { redirectPathForCode } from "./redirectService";

export type ProductOrderEmailPayload = {
  from: string;
  to: string;
  subject: string;
  html: string;
  text: string;
  attachments?: Array<{
    filename: string;
    content: string;
    content_type: "application/pdf";
  }>;
};

export type ProductOrderEmailSender = (
  payload: ProductOrderEmailPayload,
  idempotencyKey: string,
) => Promise<{ id: string }>;

export type ProductOrderRecoveryEmailSender = (
  payload: Pick<ProductOrderEmailPayload, "from" | "to" | "subject" | "html" | "text">,
  idempotencyKey: string,
) => Promise<{ id: string }>;

const RETRYABLE_STATUSES = [
  "WAITING_FOR_PAYMENT",
  "WAITING_FOR_SETUP",
  "FAILED",
  "MISSING_EMAIL",
] as const;
const ADMIN_RESEND_STATUSES = [
  "DEFERRED",
  ...RETRYABLE_STATUSES,
  "SENT",
  "BOUNCED",
] as const;

export type ProductOrderEmailSendOptions = {
  force?: boolean;
  recipientEmail?: string;
  actorId?: string;
};

class EmailDeliveryError extends Error {
  constructor(readonly code: string) {
    super(code);
  }
}

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function formatInr(amount: number) {
  return new Intl.NumberFormat("en-IN", {
    style: "currency",
    currency: "INR",
    maximumFractionDigits: 0,
  }).format(amount / 100);
}

async function sendWithResend(
  payload: ProductOrderEmailPayload,
  idempotencyKey: string,
): Promise<{ id: string }> {
  const connectors = new ReplitConnectors();
  const response = await connectors.proxy("resend", "/emails", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "Idempotency-Key": idempotencyKey,
    },
    body: JSON.stringify(payload),
  });

  let result: { id?: unknown } | null = null;
  try {
    result = await response.json() as { id?: unknown };
  } catch {
    // Report only the HTTP status below; provider response bodies may contain
    // recipient details and are intentionally not persisted or logged.
  }

  if (!response.ok) {
    throw new EmailDeliveryError(`RESEND_HTTP_${response.status}`);
  }
  if (typeof result?.id !== "string" || !result.id) {
    throw new EmailDeliveryError("RESEND_RESPONSE_INVALID");
  }
  return { id: result.id };
}

export async function sendProductOrderRecoveryCode(
  email: string,
  code: string,
  sender?: ProductOrderRecoveryEmailSender,
): Promise<void> {
  if (process.env.NODE_ENV === "test" && !sender) return;
  const payload = {
    from: process.env.RESEND_FROM_EMAIL?.trim() || "5-STAR.AI <hello@5-star.ai>",
    to: email,
    subject: "Your 5-STAR.AI order recovery code",
    text: `Your one-time order recovery code is ${code}. It expires in 10 minutes. If you did not request this code, you can ignore this email.`,
    html: `<!doctype html><html><body style="margin:0;background:#f4f6fb;font-family:Arial,sans-serif;color:#172033"><div style="max-width:520px;margin:32px auto;padding:32px 24px;background:#fff;border:1px solid #e3e8f1;border-radius:16px"><p style="margin:0 0 12px;color:#2563eb;font-weight:700">5-STAR.AI</p><h1 style="margin:0 0 16px;font-size:22px">Recover your order</h1><p>Enter this one-time code to see eligible orders for this email address:</p><p style="padding:16px;text-align:center;border-radius:10px;background:#f4f6fb;font-size:30px;font-weight:700;letter-spacing:0.25em">${code}</p><p style="color:#64748b;font-size:13px">This code expires in 10 minutes. If you did not request it, you can ignore this email.</p></div></body></html>`,
  };
  const idempotencyDigest = createHash("sha256").update(`${email}\0${code}`).digest("hex");
  await (sender ?? sendWithResend)(payload, `product-order-recovery-${idempotencyDigest}`);
}

function emailMarkup(
  businessName: string,
  orderId: string,
  campaignUrl: string,
  productId: ProductOrder["productId"],
  amount: number,
) {
  const safeName = escapeHtml(businessName);
  const safeOrderId = escapeHtml(orderId);
  const safeUrl = escapeHtml(campaignUrl);
  const subjectName = businessName.replace(/[\r\n]/g, " ").trim().slice(0, 80) || "your business";
  const isPdfOrder = productId === "QR_PDF";
  const whatsappUrl = `https://wa.me/918260958168?text=${encodeURIComponent(`Hi 5-STAR.AI, I need help with order ${orderId}.`)}`;
  const safeWhatsappUrl = escapeHtml(whatsappUrl);
  const emailContent = isPdfOrder
    ? {
        subject: "Your QR PDF and campaign link are ready",
        heading: "Your QR PDF is ready",
        html: "Your standard-layout, print-ready QR PDF is attached.",
        text: `Your standard-layout QR PDF for ${subjectName} is attached and ready to print.`,
      }
    : {
        subject: "Your NFC standee order is confirmed",
        heading: "Your NFC standee order is confirmed",
        html: `Your ${escapeHtml(formatInr(amount))} NFC standee will be dispatched to the shipping address provided at checkout after customization. Your standard QR PDF is attached.`,
        text: `Your ${formatInr(amount)} NFC standee order for ${subjectName} is confirmed. It will be dispatched to the shipping address provided at checkout after customization. Your standard QR PDF is attached.`,
        noticeHtml: `<p style="margin:16px 0;color:#b91c1c;font-weight:700;line-height:1.6">Shipping update: Due to high order volumes, dispatch may take longer than usual while we customize your NFC Standee. Thank you for your patience.</p>`,
        noticeText: "Shipping update: Due to high order volumes, dispatch may take longer than usual while we customize your NFC Standee. Thank you for your patience.",
      };
  return {
    subject: emailContent.subject,
    html: `<!doctype html>
<html><body style="margin:0;background:#f4f6fb;font-family:Arial,sans-serif;color:#172033">
  <div style="max-width:600px;margin:32px auto;padding:32px 24px;background:#fff;border:1px solid #e3e8f1;border-radius:16px">
    <p style="margin:0 0 12px;color:#2563eb;font-weight:700">5-STAR.AI</p>
    <h1 style="margin:0 0 16px;font-size:24px">${emailContent.heading}</h1>
    <p style="line-height:1.6">The campaign link for <strong>${safeName}</strong> is ready to share with customers.</p>
    <p style="margin:24px 0"><a href="${safeUrl}" style="display:inline-block;padding:13px 20px;border-radius:10px;background:#2563eb;color:#fff;text-decoration:none;font-weight:700">Open your campaign link</a></p>
    <p style="line-height:1.6">${emailContent.html}</p>
    ${"noticeHtml" in emailContent ? emailContent.noticeHtml : ""}
    <p style="color:#64748b;font-size:13px">Order reference: ${safeOrderId}</p>
    <p style="color:#64748b;font-size:13px">If the button does not work, copy this link:<br><a href="${safeUrl}" style="color:#2563eb;word-break:break-all">${safeUrl}</a></p>
    <p style="margin:24px 0 0"><a href="${safeWhatsappUrl}" style="display:inline-block;padding:12px 18px;border-radius:10px;background:#15803d;color:#fff;text-decoration:none;font-weight:700">WhatsApp support · +91 82609 58168</a></p>
  </div>
</body></html>`,
    text: [
      "5-STAR.AI",
      "",
      emailContent.text,
      ...("noticeText" in emailContent ? ["", emailContent.noticeText] : []),
      `Open your campaign link: ${campaignUrl}`,
      "",
      `Order reference: ${orderId}`,
      `WhatsApp support: ${whatsappUrl}`,
    ].join("\n"),
  };
}

/**
 * Send the order email after a captured payment and successful campaign setup.
 * Both product orders attach the automatically generated standard QR PDF.
 * The standee email also confirms upcoming dispatch. The claim plus Resend idempotency key prevents
 * webhook and browser-verification retries from sending duplicate messages.
 */
export async function sendProductOrderConfirmationEmail(
  orderId: string,
  sender?: ProductOrderEmailSender,
  options: ProductOrderEmailSendOptions = {},
): Promise<boolean> {
  // The payment test suite must never send real mail through the connected account.
  if (process.env.NODE_ENV === "test" && !sender) return false;

  const [order] = await db.select().from(productOrdersTable)
    .where(eq(productOrdersTable.id, orderId)).limit(1);
  if (!order || order.paymentStatus !== "PAID" || order.provisioningStatus !== "READY" || order.personalDataScrubbedAt) return false;
  const allowedStatuses: readonly ProductOrder["emailStatus"][] = options.force
    ? ADMIN_RESEND_STATUSES
    : RETRYABLE_STATUSES;
  if (!allowedStatuses.includes(order.emailStatus)) return false;

  const recipient = options.recipientEmail !== undefined
    ? normalizeProductOrderEmail(options.recipientEmail)
    : normalizeProductOrderEmail(order.emailRecipientOverride) ??
      normalizeProductOrderEmail(order.paymentEmail) ??
      normalizeProductOrderEmail(order.buyerEmail);
  if (!recipient) {
    await db.update(productOrdersTable).set({
      emailStatus: "MISSING_EMAIL",
      emailErrorCode: "MISSING_PAYMENT_EMAIL",
      updatedAt: new Date(),
    }).where(and(
      eq(productOrdersTable.id, orderId),
      inArray(productOrdersTable.emailStatus, [...allowedStatuses]),
    ));
    return false;
  }

  if (!order.businessId || !order.campaignId) {
    await db.update(productOrdersTable).set({
      emailStatus: "FAILED",
      emailErrorCode: "CAMPAIGN_LINK_UNAVAILABLE",
      updatedAt: new Date(),
    }).where(and(
      eq(productOrdersTable.id, orderId),
      inArray(productOrdersTable.emailStatus, [...allowedStatuses]),
    ));
    return false;
  }

  const [campaign] = await db.select({
    businessSlug: businessesTable.slug,
    campaignSlug: campaignsTable.slug,
    businessName: businessesTable.name,
    redirectCode: redirectLinksTable.code,
  }).from(businessesTable)
    .innerJoin(campaignsTable, eq(campaignsTable.businessId, businessesTable.id))
    .leftJoin(redirectLinksTable, and(
      eq(redirectLinksTable.campaignId, campaignsTable.id),
      eq(redirectLinksTable.sourceType, "QR"),
    ))
    .where(and(
      eq(businessesTable.id, order.businessId),
      eq(campaignsTable.id, order.campaignId),
    )).limit(1);

  if (!campaign) {
    await db.update(productOrdersTable).set({
      emailStatus: "FAILED",
      emailErrorCode: "CAMPAIGN_LINK_UNAVAILABLE",
      updatedAt: new Date(),
    }).where(and(
      eq(productOrdersTable.id, orderId),
      inArray(productOrdersTable.emailStatus, [...allowedStatuses]),
    ));
    return false;
  }

  let origin: string | undefined;
  try {
    origin = getProductOrderOrigin();
  } catch {
    origin = undefined;
  }
  if (!origin) {
    await db.update(productOrdersTable).set({
      emailStatus: "FAILED",
      emailErrorCode: "PUBLIC_ORIGIN_NOT_CONFIGURED",
      updatedAt: new Date(),
    }).where(and(
      eq(productOrdersTable.id, orderId),
      inArray(productOrdersTable.emailStatus, [...allowedStatuses]),
    ));
    return false;
  }

  const claim = await db.transaction(async tx => {
    const [current] = await tx.select().from(productOrdersTable)
      .where(eq(productOrdersTable.id, orderId)).for("update");
    if (!current || current.paymentStatus !== "PAID" || current.provisioningStatus !== "READY" ||
        current.personalDataScrubbedAt ||
        !allowedStatuses.includes(current.emailStatus)) return null;

    const currentRecipient = options.recipientEmail !== undefined
      ? normalizeProductOrderEmail(options.recipientEmail)
      : normalizeProductOrderEmail(current.emailRecipientOverride) ??
        normalizeProductOrderEmail(current.paymentEmail) ??
        normalizeProductOrderEmail(current.buyerEmail);
    if (!currentRecipient) return null;

    const nextAttempt = current.emailAttempts + 1;
    // Automatic retries retain their idempotency key so an ambiguous network
    // result cannot duplicate a send. An explicit admin resend starts a new
    // intent and gets a distinct key.
    const sendKey = options.force
      ? `product-order-confirmation-v4-${current.id}-${nextAttempt}`
      : current.emailSendKey ?? `product-order-confirmation-v3-${current.id}`;
    const [claimed] = await tx.update(productOrdersTable).set({
      emailStatus: "SENDING",
      emailErrorCode: null,
      emailLastAttemptAt: new Date(),
      emailAttempts: nextAttempt,
      emailSendKey: sendKey,
      ...(options.recipientEmail !== undefined ? { emailRecipientOverride: currentRecipient } : {}),
      updatedAt: new Date(),
    }).where(and(
      eq(productOrdersTable.id, orderId),
      eq(productOrdersTable.paymentStatus, "PAID"),
      eq(productOrdersTable.provisioningStatus, "READY"),
      inArray(productOrdersTable.emailStatus, [...allowedStatuses]),
    )).returning({ id: productOrdersTable.id });
    if (!claimed) return null;

    if (options.actorId) {
      await tx.insert(platformBusinessAuditTable).values({
        actorUserId: options.actorId,
        action: "ORDER_EMAIL_RESENT",
        targetId: orderId,
      });
    }
    return { recipient: currentRecipient, sendKey };
  });

  if (!claim) return false;

  const campaignPath = campaign.redirectCode
    ? redirectPathForCode(campaign.redirectCode)
    : `/review/${encodeURIComponent(campaign.businessSlug)}/${encodeURIComponent(campaign.campaignSlug)}`;
  const campaignUrl = new URL(campaignPath, origin).toString();
  const message = emailMarkup(campaign.businessName, order.id, campaignUrl, order.productId, order.amount);

  try {
    const attachments = [{
      filename: `5-STAR-AI-QR-${campaign.businessSlug.replace(/[^a-z0-9-]/gi, "-").slice(0, 64) || "review"}.pdf`,
      content: (await generateQrPdf({
        url: campaignUrl,
        businessName: campaign.businessName,
        campaignName: campaign.campaignSlug,
      })).toString("base64"),
      content_type: "application/pdf" as const,
    }];
    const payload: ProductOrderEmailPayload = {
      from: process.env.RESEND_FROM_EMAIL?.trim() || "5-STAR.AI <hello@5-star.ai>",
      to: claim.recipient,
      subject: message.subject,
      html: message.html,
      text: message.text,
      ...(attachments ? { attachments } : {}),
    };
    const delivered = await (sender ?? sendWithResend)(payload, claim.sendKey);
    await db.transaction(async tx => {
      const [saved] = await tx.update(productOrdersTable).set({
        emailStatus: "SENT",
        emailSentAt: new Date(),
        emailMessageId: delivered.id,
        emailErrorCode: null,
        updatedAt: new Date(),
      }).where(and(
        eq(productOrdersTable.id, orderId),
        eq(productOrdersTable.emailStatus, "SENDING"),
      )).returning({ id: productOrdersTable.id });
      if (!saved) return;

      // A very fast webhook can arrive before Resend's response ID is saved.
      // Reconcile any already-received bounce against this newly stored ID.
      const [bounce] = await tx.select({ providerEventId: productOrderEmailEventsTable.providerEventId })
        .from(productOrderEmailEventsTable)
        .where(and(
          eq(productOrderEmailEventsTable.emailId, delivered.id),
          eq(productOrderEmailEventsTable.eventType, "email.bounced"),
        )).limit(1);
      if (bounce) {
        await tx.update(productOrderEmailEventsTable).set({ orderId })
          .where(eq(productOrderEmailEventsTable.providerEventId, bounce.providerEventId));
        await tx.update(productOrdersTable).set({
          emailStatus: "BOUNCED",
          emailErrorCode: "RESEND_EMAIL_BOUNCED",
          updatedAt: new Date(),
        }).where(and(
          eq(productOrdersTable.id, orderId),
          eq(productOrdersTable.emailMessageId, delivered.id),
          eq(productOrdersTable.emailStatus, "SENT"),
        ));
      }
    });
    return true;
  } catch (error) {
    const code = error instanceof EmailDeliveryError ? error.code : "RESEND_REQUEST_FAILED";
    await db.update(productOrdersTable).set({
      emailStatus: "FAILED",
      emailErrorCode: code,
      updatedAt: new Date(),
    }).where(and(
      eq(productOrdersTable.id, orderId),
      eq(productOrdersTable.emailStatus, "SENDING"),
    ));
    logger.error({ orderId, code }, "Product order campaign email failed");
    return true;
  }
}

export async function recordProductOrderEmailBounce(
  providerEventId: string,
  emailId: string,
  createdAt: Date,
): Promise<boolean> {
  return db.transaction(async tx => {
    const [order] = await tx.select({
      id: productOrdersTable.id,
      emailStatus: productOrdersTable.emailStatus,
    }).from(productOrdersTable)
      .where(eq(productOrdersTable.emailMessageId, emailId))
      .for("update")
      .limit(1);

    const [inserted] = await tx.insert(productOrderEmailEventsTable).values({
      providerEventId,
      orderId: order?.id ?? null,
      emailId,
      eventType: "email.bounced",
      createdAt,
    }).onConflictDoNothing().returning({ providerEventId: productOrderEmailEventsTable.providerEventId });
    if (!inserted) return false;

    if (order?.emailStatus === "SENT") {
      await tx.update(productOrdersTable).set({
        emailStatus: "BOUNCED",
        emailErrorCode: "RESEND_EMAIL_BOUNCED",
        updatedAt: new Date(),
      }).where(and(
        eq(productOrdersTable.id, order.id),
        eq(productOrdersTable.emailMessageId, emailId),
        eq(productOrdersTable.emailStatus, "SENT"),
      ));
    }
    return true;
  });
}
