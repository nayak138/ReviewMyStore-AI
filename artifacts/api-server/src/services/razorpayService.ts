import { createHmac, timingSafeEqual } from "node:crypto";
import { PlatformBusinessError } from "./platformBusinessAccess";
import { getRazorpayCredentials } from "./razorpayConfig";

export function validSignature(message: string | Buffer, signature: string, secret: string) {
  if (!/^[a-f0-9]{64}$/.test(signature) || !secret) return false;
  return timingSafeEqual(Buffer.from(signature, "hex"), createHmac("sha256", secret).update(message).digest());
}

export interface RazorpayOrder {
  id: string; amount: number; currency: string; receipt: string; status: string;
  created_at?: number;
  attempts?: number;
  amount_paid?: number;
  amount_due?: number;
  notes?: Record<string, string>;
  line_items_total?: number;
  shipping_fee?: number;
  cod_fee?: number;
  offer_id?: string | null;
  offers?: string[];
  promotions?: Array<{
    code?: string;
    type?: string;
    value?: number;
    reference_id?: string;
  }>;
  customer_details?: {
    contact?: string;
    email?: string;
    shipping_address?: {
      city?: string;
      contact?: string;
      country?: string;
      line1?: string;
      line2?: string;
      name?: string;
      state?: string;
      zipcode?: string;
    };
  };
}
export interface RazorpayPayment {
  id: string; order_id: string; amount: number; currency: string;
  status: string; captured: boolean; email: string | null; amount_refunded: number;
  offers?: { count: number; items: Array<{ id: string }> };
}

export async function razorpayRequest<T>(path: string, body?: unknown): Promise<T> {
  const credentials = getRazorpayCredentials();
  if (!credentials) throw new PlatformBusinessError(503, "PAYMENT_NOT_CONFIGURED", "Payments are not configured for this environment.");
  let response: Response;
  try {
    response = await fetch(`https://api.razorpay.com/v1/${path}`, {
      method: body === undefined ? "GET" : "POST",
      headers: { Authorization: `Basic ${Buffer.from(`${credentials.keyId}:${credentials.keySecret}`).toString("base64")}`, "Content-Type": "application/json" },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      signal: AbortSignal.timeout(12000),
    });
  } catch {
    throw new PlatformBusinessError(503, "PAYMENT_PROVIDER_UNAVAILABLE", "Payment confirmation is temporarily unavailable. Check this order again; do not pay again.");
  }
  if (!response.ok) {
    // Never include provider responses or credentials in client errors/logs.
    throw new PlatformBusinessError(503, "PAYMENT_PROVIDER_UNAVAILABLE", "Razorpay could not complete this request. Please retry this order.");
  }
  return await response.json() as T;
}
