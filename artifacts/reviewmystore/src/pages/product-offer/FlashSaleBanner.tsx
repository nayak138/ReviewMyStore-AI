import { useEffect, useState } from "react";
import { Zap } from "lucide-react";
import { formatInr } from "./offer-model";

type FlashSaleBannerProps = {
  endsAt: string | null;
  serverNow: string;
  receivedAt: number;
  salePrice: number;
  originalPrice: number;
};

function countdownParts(milliseconds: number) {
  const seconds = Math.max(0, Math.floor(milliseconds / 1000));
  return {
    days: Math.floor(seconds / 86_400),
    hours: Math.floor((seconds % 86_400) / 3_600),
    minutes: Math.floor((seconds % 3_600) / 60),
    seconds: seconds % 60,
  };
}

export function FlashSaleBanner({
  endsAt,
  serverNow,
  receivedAt,
  salePrice,
  originalPrice,
}: FlashSaleBannerProps) {
  const [clientNow, setClientNow] = useState(() => Date.now());

  useEffect(() => {
    const timer = window.setInterval(() => setClientNow(Date.now()), 1_000);
    return () => window.clearInterval(timer);
  }, []);

  const endsAtMs = endsAt ? Date.parse(endsAt) : Number.NaN;
  const serverNowMs = Date.parse(serverNow);
  if (!Number.isFinite(endsAtMs) || !Number.isFinite(serverNowMs)) return null;

  const elapsedSinceResponse = Math.max(0, clientNow - receivedAt);
  const remainingMs = endsAtMs - (serverNowMs + elapsedSinceResponse);
  if (remainingMs <= 0) return null;

  const time = countdownParts(remainingMs);
  const blocks = [
    ["DAYS", time.days],
    ["HRS", time.hours],
    ["MIN", time.minutes],
    ["SEC", time.seconds],
  ] as const;

  return (
    <section
      className="po-flash-sale"
      aria-label={`Flash sale. Limited offer ${formatInr(salePrice)}. Offer ends in ${time.days} days, ${time.hours} hours, ${time.minutes} minutes, ${time.seconds} seconds.`}
      data-testid="banner-flash-sale"
      data-ends-at={endsAt}
    >
      <div className="po-flash-sale-top">
        <div className="po-flash-sale-copy">
          <h2><Zap aria-hidden="true" /> FLASH SALE</h2>
          <p>Limited Offer</p>
        </div>
        <div className="po-flash-sale-prices">
          <strong data-testid="text-flash-sale-price">{formatInr(salePrice)}</strong>
          <s data-testid="text-flash-sale-original-price">{formatInr(originalPrice)}</s>
        </div>
      </div>
      <div className="po-flash-sale-timer">
        <p>Offer Ends In</p>
        <div className="po-flash-sale-countdown" role="timer" aria-live="off">
          {blocks.map(([label, value]) => (
            <div className="po-flash-sale-time-block" key={label} data-testid={`countdown-${label.toLowerCase()}`}>
              <strong>{String(value).padStart(2, "0")}</strong>
              <span>{label}</span>
            </div>
          ))}
        </div>
      </div>
    </section>
  );
}
