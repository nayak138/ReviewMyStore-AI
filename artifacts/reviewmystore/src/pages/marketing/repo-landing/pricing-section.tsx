import { useState, type FC } from "react";
import { ArrowRight, ArrowUpRight, Check, Minus, Sparkles } from "lucide-react";
import { Link } from "wouter";
import type { TrialDialogPlacement } from "@/components/book-demo-dialog";
import { USAGE_GUIDE_URL } from "../hero";
import {
  BUSINESS_PLANS,
  PRICING_FEATURES,
  PRICE_TABLE,
  type PricingCurrency,
  type PricingFeatureTier,
} from "../pricing-data";

const PRICING_TIERS = [
  {
    id: "reviews",
    name: BUSINESS_PLANS[0].name,
    eyebrow: "Per business",
    description: BUSINESS_PLANS[0].description,
  },
  {
    id: "allFeatures",
    name: BUSINESS_PLANS[1].name,
    eyebrow: "Per business",
    description: BUSINESS_PLANS[1].description,
  },
  {
    id: "agency",
    name: "Agency base",
    eyebrow: "For agencies",
    description: "Core Google review tools for teams managing multiple client businesses.",
  },
] as const;

function FeatureList({
  tier,
  tierName,
}: {
  tier: PricingFeatureTier;
  tierName: string;
}) {
  return (
    <ul className="landing-lower-feature-list" aria-label={`Features in ${tierName}`}>
      {PRICING_FEATURES.map((feature) => {
        const included = feature.included[tier];
        return (
          <li
            key={feature.id}
            className={`landing-lower-feature-row flex gap-2 ${
              included
                ? "text-[#101b31]"
                : "text-[#52647f]"
            }`}
            data-testid={`feature-${tier}-${feature.id}`}
            data-included={included}
            aria-label={`${feature.name}: ${included ? "included" : "not included"}`}
          >
            <span
              className={`mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full ${
                included
                  ? "bg-[#e9f8ef] text-[#08774a]"
                  : "bg-[#edf1f6] text-[#52647f]"
              }`}
              aria-hidden="true"
            >
              {included ? (
                <Check className="h-3.5 w-3.5" />
              ) : (
                <Minus className="h-3.5 w-3.5" />
              )}
            </span>
            <span className="min-w-0">
              <span
                className={`block text-[13px] font-semibold leading-snug ${
                  included
                    ? "text-[#101b31]"
                    : "text-[#465369] line-through decoration-[#52647f]"
                }`}
              >
                {feature.name}
              </span>
              <span
                className={`mt-1 block text-xs leading-relaxed ${
                  included
                    ? "text-[#52647f]"
                    : "text-[#52647f] line-through decoration-[#52647f]"
                }`}
              >
                {feature.detail}
              </span>
              {!included && <span className="sr-only">Not included in this plan.</span>}
            </span>
          </li>
        );
      })}
    </ul>
  );
}

function AnnualOffer({
  tier,
  standard,
  offer,
}: {
  tier: "reviews" | "allFeatures";
  standard: string;
  offer: string;
}) {
  return (
    <div
      className={`landing-lower-annual relative mt-4 rounded-xl border p-4 ${
        tier === "allFeatures"
          ? "border-[#92a7d4] bg-[#edf3ff]"
          : "border-[#dbe1e9] bg-[#f6f8fc]"
      }`}
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-[11px] font-bold uppercase tracking-[0.13em] text-[#234faf]">
          Early annual offer
        </p>
        <span className="inline-flex items-center gap-1 rounded-full bg-[#e4edff] px-2.5 py-1 text-[10px] font-extrabold uppercase tracking-wide text-[#14213c]">
          <Sparkles className="h-3 w-3" aria-hidden="true" />
          50% off
        </span>
      </div>
      <p className="mt-3 text-xs font-medium text-[#52647f]">First 50 annual customers</p>
      <div className="mt-1 flex flex-wrap items-baseline gap-x-2 gap-y-1">
        <span
          className="text-sm text-[#52647f] line-through"
          data-testid={`price-${tier}-annual-standard`}
        >
          {standard}/year
        </span>
        <strong
          className="text-2xl font-bold tracking-tight text-[#101b31]"
          data-testid={`price-${tier}-annual-offer`}
        >
          {offer}/year
        </strong>
      </div>
      <p className="mt-2 text-[11px] leading-relaxed text-[#465369]">
        50% off the first annual term. Standard price applies at renewal.
      </p>
    </div>
  );
}

export const PricingSection: FC<{
  onRequestTrial: (placement: TrialDialogPlacement) => void;
}> = ({ onRequestTrial }) => {
  const [currency, setCurrency] = useState<PricingCurrency>("INR");
  const prices = PRICE_TABLE[currency];

  return (
    <section
      id="pricing"
      aria-labelledby="pricing-heading"
      className="relative border-t border-[#dbe1e9] bg-white landing-lower-section"
      data-testid="section-pricing"
    >
      <div className="relative mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
        <div className="mb-8 flex flex-col gap-6 lg:flex-row lg:items-end lg:justify-between">
          <div className="max-w-3xl">
            <p className="text-xs font-bold uppercase tracking-[0.2em] text-[#234faf]">
              Plans &amp; Pricing
            </p>
            <h2
              id="pricing-heading"
              className="landing-lower-heading mt-3 text-4xl leading-tight text-[#101b31] sm:text-5xl"
            >
              Pick your way to better reviews.
            </h2>
            <p className="mt-4 max-w-2xl text-sm leading-relaxed text-[#465369] sm:text-base">
              Compare the full feature set across business plans and the agency base.
              Business pricing is per business; Agency base covers up to 100 businesses.
            </p>
          </div>

          <div className="flex flex-col gap-2 lg:items-end">
            <div
              role="group"
              aria-label="Pricing display currency"
              className="inline-flex w-fit rounded-full border border-[#cbd5e1] bg-white p-1"
            >
              {(["INR", "USD"] as const).map((option) => (
                <button
                  key={option}
                  type="button"
                  aria-pressed={currency === option}
                  data-testid={`button-pricing-currency-${option}`}
                  onClick={() => setCurrency(option)}
                  className={`min-h-11 rounded-full px-5 text-sm font-semibold transition-colors ${
                    currency === option
                      ? "landing-lower-primary shadow-lg "
                      : "text-[#465369] hover:bg-[#edf2f9]"
                  }`}
                >
                  {option}
                </button>
              ))}
            </div>
            <p className="text-xs text-[#52647f]">Prices include applicable taxes.</p>
          </div>
        </div>

        <div className="mb-6 rounded-2xl border border-[#b4c7f4] bg-[#edf3ff]">
          <div className="flex flex-col gap-3 rounded-[15px] bg-[#edf3ff] px-5 py-4 sm:flex-row sm:items-center sm:justify-between sm:px-6">
            <div className="flex items-start gap-3">
              <span className="mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-[#e4edff] text-[#14213c]">
                <Sparkles className="h-4 w-4" aria-hidden="true" />
              </span>
              <div>
                <p className="text-sm font-bold text-[#101b31]">
                  The first 50 annual customers get 50% off
                </p>
                <p className="mt-1 text-xs leading-relaxed text-[#465369]">
                  Offer applies to the first annual term; standard annual pricing applies at renewal.
                </p>
              </div>
            </div>
            <span className="w-fit rounded-full border border-[#b4c7f4] bg-white px-3 py-1.5 text-[11px] font-bold uppercase tracking-[0.12em] text-[#234faf]">
              Annual offer
            </span>
          </div>
        </div>

        <div className="mb-5 flex flex-wrap items-center justify-between gap-3">
          <div>
            <p className="text-xs font-bold uppercase tracking-[0.18em] text-[#52647f]">
              Compare every capability
            </p>
            <p className="mt-1 text-xs text-[#57677e]">
              The same feature list appears in every plan.
            </p>
          </div>
          <div className="flex items-center gap-4 text-[11px] font-medium text-[#52647f]">
            <span className="inline-flex items-center gap-1.5">
              <Check className="h-3.5 w-3.5 text-[#08774a]" aria-hidden="true" />
              Included
            </span>
            <span className="inline-flex items-center gap-1.5">
              <Minus className="h-3.5 w-3.5 text-[#57677e]" aria-hidden="true" />
              <span className="line-through decoration-[#52647f]">Not included</span>
            </span>
          </div>
        </div>

        <div
          className="landing-lower-pricing-grid grid items-start gap-5 lg:grid-cols-3"
          aria-live="polite"
          data-testid="pricing-plans"
        >
          {PRICING_TIERS.map((tier) => {
            const isAgency = tier.id === "agency";
            const isFeatured = tier.id === "allFeatures";
            const businessTier = tier.id === "agency" ? null : tier.id;
            const price = businessTier ? prices[businessTier] : null;
            return (
              <article
                key={tier.id}
                className={`landing-lower-plan relative flex min-w-0 flex-col rounded-2xl border p-5 sm:p-6 ${
                  isFeatured
                    ? "border-[#8ba9eb] bg-[#f4f7ff] landing-lower-elevation"
                    : "border-[#cbd5e1] bg-white hover:border-[#92a7d4]"
                }`}
                data-testid={`pricing-plan-${tier.id}`}
              >
                {isFeatured && (
                  <span className="mb-3 w-fit rounded-full border border-[#b4c7f4] bg-[#e5edff] px-3 py-1 text-[10px] font-bold uppercase tracking-[0.12em] text-[#234faf]">
                    Complete toolkit
                  </span>
                )}
                <div>
                  <p className="text-[10px] font-bold uppercase tracking-[0.18em] text-[#234faf]">
                    {tier.eyebrow}
                  </p>
                  <h3 className="landing-lower-heading mt-2 text-[25px] font-semibold text-[#101b31]">
                    {tier.name}
                  </h3>
                  <p className="mt-2 text-sm leading-relaxed text-[#465369]">
                    {tier.description}
                  </p>

                  {businessTier && price ? (
                    <>
                      <div className="mt-5 border-b border-[#dbe1e9] pb-4">
                        <p className="text-4xl font-semibold tracking-tight text-[#101b31]">
                          <span data-testid={`price-${businessTier}-monthly`}>{price.monthly}</span>
                        </p>
                        <p className="mt-1 text-xs text-[#52647f]">per business / month</p>
                      </div>
                      <AnnualOffer
                        tier={businessTier}
                        standard={price.annualStandard}
                        offer={price.annualOffer}
                      />
                    </>
                  ) : (
                    <div className="mt-5 border-b border-[#dbe1e9] pb-4">
                      <p className="text-4xl font-semibold tracking-tight text-[#101b31]">
                        <span data-testid="price-agency-monthly">{prices.agencyMonthly}</span>
                      </p>
                      <p className="mt-1 text-xs text-[#52647f]">
                        per month · up to 100 businesses
                      </p>
                    </div>
                  )}

                  {isAgency ? (
                    <button
                      type="button"
                      onClick={() => onRequestTrial("pricing")}
                      className="mt-6 inline-flex min-h-12 w-full items-center justify-center gap-2 rounded-xl border border-[#92a7d4] px-4 text-sm font-semibold text-[#101b31] transition-colors hover:bg-[#edf2f9]"
                      data-testid="button-pricing-contact-sales"
                    >
                      Request a Call <ArrowUpRight className="h-4 w-4" aria-hidden />
                    </button>
                  ) : (
                    <div className="mt-6">
                      <button
                        type="button"
                        onClick={() => onRequestTrial("pricing")}
                        data-testid={`button-pricing-request-${businessTier === "reviews" ? 0 : 1}`}
                        className={`inline-flex min-h-12 w-full items-center justify-center gap-2 rounded-xl px-4 text-sm font-semibold transition-colors ${
                          isFeatured
                            ? "landing-lower-primary shadow-lg hover:bg-[#1741b8]"
                            : "border border-[#92a7d4] bg-[#edf2f9] text-[#101b31] hover:bg-[#e4ecff]"
                        }`}
                      >
                        Request a Call <ArrowRight className="h-4 w-4" aria-hidden />
                      </button>
                      <p className="mt-2 text-center text-[10px] text-[#52647f]">
                        Talk with our team about setup
                      </p>
                    </div>
                  )}

                  <FeatureList tier={tier.id} tierName={tier.name} />

                  {isAgency && (
                    <p className="mt-4 rounded-xl border border-[#cbd5e1] bg-[#f1f5fb] p-3.5 text-xs leading-relaxed text-[#465369]">
                      Need social media scheduling or a scope beyond 100 businesses? Contact
                      sales for a written quote.
                    </p>
                  )}
                </div>

              </article>
            );
          })}
        </div>

        <div className="mt-7 flex flex-wrap gap-x-5 gap-y-2 text-sm font-semibold">
          <Link href="/terms" className="text-[#234faf] hover:underline" data-testid="link-pricing-terms">
            Terms
          </Link>
          <a
            href={USAGE_GUIDE_URL}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1 text-[#234faf] hover:underline"
            data-testid="link-pricing-usage"
          >
            Usage guide <ArrowUpRight className="h-3.5 w-3.5" aria-hidden />
          </a>
        </div>

        <p className="mt-5 max-w-4xl text-sm leading-relaxed text-[#52647f]">
          Want help choosing the right plan? Request a call and our team can walk you through the options.
        </p>
      </div>
    </section>
  );
};