import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { test } from "node:test";
import { Webhook } from "standardwebhooks";
import { verifyResendWebhookPayload } from "./resendWebhookVerification";

const secret = `whsec_${Buffer.from("local-resend-webhook-test-key").toString("base64")}`;

test("Resend webhook verification accepts a signed raw payload and rejects changes", () => {
  const body = Buffer.from(JSON.stringify({
    type: "email.bounced",
    created_at: new Date().toISOString(),
    data: { email_id: "email_fixture" },
  }));
  const id = `msg_${randomUUID()}`;
  const timestamp = new Date();
  const signer = new Webhook(secret);
  const headers = {
    id,
    timestamp: String(Math.floor(timestamp.getTime() / 1000)),
    signature: signer.sign(id, timestamp, body),
  };

  const event = verifyResendWebhookPayload(body, headers, secret) as { type: string };
  assert.equal(event.type, "email.bounced");
  assert.throws(
    () => verifyResendWebhookPayload(Buffer.from(`${body.toString()} `), headers, secret),
    /signature/i,
  );
  assert.throws(
    () => verifyResendWebhookPayload(body, { ...headers, signature: "v1,invalid" }, secret),
    /signature/i,
  );
});
