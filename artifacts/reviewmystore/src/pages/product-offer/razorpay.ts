export const RAZORPAY_SRC = "https://checkout.razorpay.com/v1/checkout.js";

export interface RazorpaySuccess {
  razorpay_order_id: string;
  razorpay_payment_id: string;
  razorpay_signature: string;
}

export interface RazorpayFailure {
  error?: { description?: string; reason?: string };
}

export interface RazorpayOptions {
  key: string;
  amount: number;
  currency: string;
  order_id: string;
  one_click_checkout?: boolean;
  show_coupons?: boolean;
  name: string;
  description: string;
  prefill: { email?: string; contact?: string; coupon_code?: string };
  readonly?: { email?: boolean };
  theme: { color: string };
  handler: (response: RazorpaySuccess) => void;
  modal: { ondismiss: () => void; escape: boolean; confirm_close: boolean };
}

interface RazorpayInstance {
  open: () => void;
  on: (event: "payment.failed", cb: (response: RazorpayFailure) => void) => void;
}

type RazorpayCtor = new (options: RazorpayOptions) => RazorpayInstance;

declare global {
  interface Window {
    Razorpay?: RazorpayCtor;
  }
}

let pending: Promise<RazorpayCtor> | null = null;

function injectOnce(timeoutMs: number): Promise<RazorpayCtor> {
  return new Promise((resolve, reject) => {
    if (window.Razorpay) return resolve(window.Razorpay);
    document.querySelectorAll(`script[src="${RAZORPAY_SRC}"]`).forEach((s) => s.remove());
    const script = document.createElement("script");
    script.src = RAZORPAY_SRC;
    script.async = true;
    const timer = window.setTimeout(() => {
      script.remove();
      reject(new Error("timeout"));
    }, timeoutMs);
    script.onload = () => {
      window.clearTimeout(timer);
      if (window.Razorpay) resolve(window.Razorpay);
      else reject(new Error("missing"));
    };
    script.onerror = () => {
      window.clearTimeout(timer);
      script.remove();
      reject(new Error("network"));
    };
    document.head.appendChild(script);
  });
}

/** Lazy-load the official checkout script with a timeout and one automatic retry. */
export function loadRazorpay(timeoutMs = 12000): Promise<RazorpayCtor> {
  if (!pending) {
    pending = injectOnce(timeoutMs)
      .catch(() => injectOnce(timeoutMs))
      .catch((err) => {
        pending = null;
        throw err;
      });
  }
  return pending;
}
