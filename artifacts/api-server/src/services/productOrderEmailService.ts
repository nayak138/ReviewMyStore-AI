import { and, eq, inArray, sql } from "drizzle-orm";
import { ReplitConnectors } from "@replit/connectors-sdk";
import {
  db,
  businessesTable,
  campaignsTable,
  productOrdersTable,
  type ProductOrder,
} from "@workspace/db";
import { getProductOrderOrigin } from "../lib/publicAppOrigin";
import { logger } from "../lib/logger";
import { generateQrPdf } from "./qrService";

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

const RETRYABLE_STATUSES = [
  "WAITING_FOR_PAYMENT",
  "WAITING_FOR_SETUP",
  "FAILED",
  "MISSING_EMAIL",
] as const;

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

function emailMarkup(
  businessName: string,
  orderId: string,
  campaignUrl: string,
  productId: ProductOrder["productId"],
  publicOrigin: string,
) {
  const safeName = escapeHtml(businessName);
  const safeOrderId = escapeHtml(orderId);
  const safeUrl = escapeHtml(campaignUrl);
  const safeLogoUrl = escapeHtml(new URL("/brand/dark-logo.png", publicOrigin).toString());
  const safeIconUrl = escapeHtml(new URL("/brand/favicon.png", publicOrigin).toString());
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
        html: "Your ₹1,799 NFC standee will be dispatched soon to the shipping address provided at checkout. Your standard QR PDF is attached.",
        text: `Your ₹1,799 NFC standee order for ${subjectName} is confirmed. It will be dispatched soon to the shipping address provided at checkout. Your standard QR PDF is attached.`,
      };
  return {
    subject: emailContent.subject,
    html: `<!doctype html>
<html><body style="margin:0;background:#f4f6fb;font-family:Arial,sans-serif;color:#172033">
  <div style="max-width:600px;margin:32px auto;padding:32px 24px;background:#fff;border:1px solid #e3e8f1;border-radius:16px">
    <p style="margin:0 0 20px"><img src="${safeLogoUrl}" alt="5-STAR.AI" width="190" style="display:block;width:190px;max-width:100%;height:auto;border:0" /></p>
    <h1 style="margin:0 0 16px;font-size:24px">${emailContent.heading}</h1>
    <p style="line-height:1.6">The campaign link for <strong>${safeName}</strong> is ready to share with customers.</p>
    <p style="margin:24px 0"><a href="${safeUrl}" style="display:inline-block;padding:13px 20px;border-radius:10px;background:#2563eb;color:#fff;text-decoration:none;font-weight:700">Open your campaign link</a></p>
    <p style="line-height:1.6">${emailContent.html}</p>
    <p style="color:#64748b;font-size:13px">Order reference: ${safeOrderId}</p>
    <p style="color:#64748b;font-size:13px">If the button does not work, copy this link:<br><a href="${safeUrl}" style="color:#2563eb;word-break:break-all">${safeUrl}</a></p>
    <table role="presentation" cellpadding="0" cellspacing="0" border="0" style="margin:24px 0 0"><tr>
      <td style="padding-right:9px;vertical-align:middle"><img src="${safeIconUrl}" alt="" width="24" height="24" style="display:block;width:24px;height:24px;border:0" /></td>
      <td style="vertical-align:middle"><a href="${safeWhatsappUrl}" style="display:inline-block;padding:12px 18px;border-radius:10px;background:#15803d;color:#fff;text-decoration:none;font-weight:700">WhatsApp support · +91 82609 58168</a></td>
    </tr></table>
  </div>
</body></html>`,
    text: [
      "5-STAR.AI",
      "",
      emailContent.text,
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
): Promise<void> {
  // The payment test suite must never send real mail through the connected account.
  if (process.env.NODE_ENV === "test" && !sender) return;

  const [order] = await db.select().from(productOrdersTable)
    .where(eq(productOrdersTable.id, orderId)).limit(1);
  if (!order || order.paymentStatus !== "PAID" || order.provisioningStatus !== "READY") return;
  if (!RETRYABLE_STATUSES.includes(order.emailStatus as typeof RETRYABLE_STATUSES[number])) return;

  const recipient = order.paymentEmail?.trim() ?? "";
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(recipient) || recipient.length > 254) {
    await db.update(productOrdersTable).set({
      emailStatus: "MISSING_EMAIL",
      emailErrorCode: "MISSING_PAYMENT_EMAIL",
      updatedAt: new Date(),
    }).where(and(
      eq(productOrdersTable.id, orderId),
      inArray(productOrdersTable.emailStatus, [...RETRYABLE_STATUSES]),
    ));
    return;
  }

  if (!order.businessId || !order.campaignId) {
    await db.update(productOrdersTable).set({
      emailStatus: "FAILED",
      emailErrorCode: "CAMPAIGN_LINK_UNAVAILABLE",
      updatedAt: new Date(),
    }).where(and(
      eq(productOrdersTable.id, orderId),
      inArray(productOrdersTable.emailStatus, [...RETRYABLE_STATUSES]),
    ));
    return;
  }

  const [campaign] = await db.select({
    businessSlug: businessesTable.slug,
    campaignSlug: campaignsTable.slug,
    businessName: businessesTable.name,
  }).from(businessesTable)
    .innerJoin(campaignsTable, eq(campaignsTable.businessId, businessesTable.id))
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
      inArray(productOrdersTable.emailStatus, [...RETRYABLE_STATUSES]),
    ));
    return;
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
      inArray(productOrdersTable.emailStatus, [...RETRYABLE_STATUSES]),
    ));
    return;
  }

  const [claimed] = await db.update(productOrdersTable).set({
    emailStatus: "SENDING",
    emailErrorCode: null,
    emailLastAttemptAt: new Date(),
    emailAttempts: sql`${productOrdersTable.emailAttempts} + 1`,
    updatedAt: new Date(),
  }).where(and(
    eq(productOrdersTable.id, orderId),
    eq(productOrdersTable.paymentStatus, "PAID"),
    eq(productOrdersTable.provisioningStatus, "READY"),
    inArray(productOrdersTable.emailStatus, [...RETRYABLE_STATUSES]),
  )).returning({ id: productOrdersTable.id });

  if (!claimed) return;

  const campaignUrl = new URL(
    `/review/${encodeURIComponent(campaign.businessSlug)}/${encodeURIComponent(campaign.campaignSlug)}`,
    origin,
  ).toString();
  const message = emailMarkup(campaign.businessName, order.id, campaignUrl, order.productId, origin);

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
      to: recipient,
      subject: message.subject,
      html: message.html,
      text: message.text,
      ...(attachments ? { attachments } : {}),
    };
    const delivered = await (sender ?? sendWithResend)(payload, `product-order-confirmation-v3-${order.id}`);
    await db.update(productOrdersTable).set({
      emailStatus: "SENT",
      emailSentAt: new Date(),
      emailMessageId: delivered.id,
      emailErrorCode: null,
      updatedAt: new Date(),
    }).where(and(
      eq(productOrdersTable.id, orderId),
      eq(productOrdersTable.emailStatus, "SENDING"),
    ));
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
  }
}
