import { useEffect, useRef, useState } from "react";

interface WidgetConfig {
  key: string;
  amount: number;
  display: {
    offers: { offerIds: string[] };
    emi: false;
    cardlessEmi: false;
    paylater: false;
  };
}

declare global {
  interface Window {
    RazorpayAffordabilitySuite?: new (config: WidgetConfig) => { render: () => void };
  }
}

const SCRIPT_URL = "https://cdn.razorpay.com/widgets/affordability/affordability.js";
let scriptPromise: Promise<void> | null = null;

function loadWidget() {
  if (window.RazorpayAffordabilitySuite) return Promise.resolve();
  if (scriptPromise) return scriptPromise;
  scriptPromise = new Promise<void>((resolve, reject) => {
    const script = document.createElement("script");
    script.src = SCRIPT_URL;
    script.async = true;
    const timeout = window.setTimeout(() => fail(), 12000);
    const fail = () => {
      window.clearTimeout(timeout);
      script.remove();
      scriptPromise = null;
      reject(new Error("Razorpay offer widget unavailable"));
    };
    script.onload = () => {
      if (!window.RazorpayAffordabilitySuite) return fail();
      window.clearTimeout(timeout);
      resolve();
    };
    script.onerror = fail;
    document.head.appendChild(script);
  });
  return scriptPromise;
}

/** The native Razorpay widget is informational; payment eligibility stays at Checkout. */
export function RazorpayOfferWidget({ keyId, amount, offerId }: {
  keyId: string;
  amount: number;
  offerId: string;
}) {
  const hostRef = useRef<HTMLDivElement>(null);
  const [unavailable, setUnavailable] = useState(false);
  useEffect(() => {
    let cancelled = false;
    const host = hostRef.current;
    if (!host) return;
    setUnavailable(false);
    host.replaceChildren();
    const timeout = window.setTimeout(() => {
      if (!cancelled && host.childElementCount === 0) setUnavailable(true);
    }, 14000);
    void loadWidget().then(() => {
      if (cancelled || !window.RazorpayAffordabilitySuite) return;
      new window.RazorpayAffordabilitySuite({
        key: keyId,
        amount,
        display: {
          offers: { offerIds: [offerId] },
          emi: false,
          cardlessEmi: false,
          paylater: false,
        },
      }).render();
    }).catch(() => { if (!cancelled) setUnavailable(true); });
    return () => {
      cancelled = true;
      window.clearTimeout(timeout);
      host.replaceChildren();
    };
  }, [keyId, amount, offerId]);
  return (
    <div data-testid="razorpay-offer-widget" className="min-w-0">
      <div ref={hostRef} id="razorpay-affordability-widget" aria-label="Razorpay offer details" />
      {unavailable && (
        <p role="status" className="text-xs text-muted-foreground">
          Offer details couldn’t load. Check availability in Razorpay Checkout.
        </p>
      )}
    </div>
  );
}
