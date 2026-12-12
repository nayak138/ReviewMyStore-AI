import { Webhook } from "standardwebhooks";

export type ResendWebhookHeaders = {
  id: string;
  timestamp: string;
  signature: string;
};

export function verifyResendWebhookPayload(
  raw: Buffer,
  headers: ResendWebhookHeaders,
  secret: string,
): unknown {
  return new Webhook(secret).verify(raw, {
    "webhook-id": headers.id,
    "webhook-timestamp": headers.timestamp,
    "webhook-signature": headers.signature,
  });
}
