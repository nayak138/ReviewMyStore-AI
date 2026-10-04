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
    <ul className="mt-6 space-y-3.5" aria-label={`Features in ${tierName}`}>
      {PRICING_FEATURES.map((feature) => {
        const included = feature.included[tier];
        return (
          <li
            key={feature.id}
            className={`flex gap-3 rounded-xl border px-3 py-3 ${
              included
                ? "border-white/[0.07] bg-white/[0.025]"
                : "border-transparent bg-white/[0.012] opacity-75"
            }`}
            data-testid={`feature-${tier}-${feature.id}`}
            data-included={included}
            aria-label={`${feature.name}: ${included ? "included" : "not included"}`}
          >
            <span
              className={`mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full ${
                included
                  ? "bg-emerald-400/15 text-emerald-300"
                  : "bg-slate-700/50 text-slate-400"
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
                    ? "text-slate-100"
                    : "text-slate-300 line-through decoration-slate-400"
                }`}
              >
                {feature.name}
              </span>
              <span
                className={`mt-1 block text-[11px] leading-relaxed ${
                  included
                    ? "text-slate-400"
                    : "text-slate-400 line-through decoration-slate-500"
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
      className={`pricing-offer-glow relative mt-5 overflow-hidden rounded-2xl border p-4 ${
        tier === "allFeatures"
          ? "border-sky-400/40 bg-gradient-to-br from-sky-500/15 via-blue-500/10 to-indigo-500/10"
          : "border-sky-400/25 bg-gradient-to-br from-sky-500/10 to-blue-500/[0.04]"
      }`}
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-[11px] font-bold uppercase tracking-[0.13em] text-sky-200">
          Early annual offer
        </p>
        <span className="inline-flex items-center gap-1 rounded-full bg-sky-300 px-2.5 py-1 text-[10px] font-extrabold uppercase tracking-wide text-slate-950">
          <Sparkles className="h-3 w-3" aria-hidden="true" />
          50% off
        </span>
      </div>
      <p className="mt-3 text-xs font-medium text-slate-400">First 50 annual customers</p>
      <div className="mt-1 flex flex-wrap items-baseline gap-x-2 gap-y-1">
        <span
          className="text-sm text-slate-400 line-through"
          data-testid={`price-${tier}-annual-standard`}
        >
          {standard}/year
        </span>
        <strong
          className="text-2xl font-bold tracking-tight text-white"
          data-testid={`price-${tier}-annual-offer`}
        >
          {offer}/year
        </strong>
      </div>
      <p className="mt-2 text-[11px] leading-relaxed text-slate-300">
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
      className="relative overflow-hidden border-t border-[#162035]/80 bg-[#090D1A] py-16 lg:py-24"
      data-testid="section-pricing"
    >
      <div
        className="pointer-events-none absolute inset-x-0 top-0 h-96 bg-[radial-gradient(ellipse_at_top,rgba(26,115,232,0.16),transparent_65%)]"
        aria-hidden="true"
      />
      <div className="relative mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
        <div className="mb-8 flex flex-col gap-6 lg:flex-row lg:items-end lg:justify-between">
          <div className="max-w-3xl">
            <p className="text-xs font-bold uppercase tracking-[0.2em] text-sky-300">
              Plans &amp; Pricing
            </p>
            <h2
              id="pricing-heading"
              className="repo-serif mt-3 text-4xl leading-tight text-white sm:text-5xl"
            >
              Pick your way to better reviews.
            </h2>
            <p className="mt-4 max-w-2xl text-sm leading-relaxed text-slate-300 sm:text-base">
              Compare the full feature set across business plans and the agency base.
              Business pricing is per business; Agency base covers up to 100 businesses.
            </p>
          </div>

          <div className="flex flex-col gap-2 lg:items-end">
            <div
              role="group"
              aria-label="Pricing display currency"
              className="inline-flex w-fit rounded-full border border-[#263352] bg-[#0D1322] p-1"
            >
              {(["INR", "USD"] as const).map((option) => (
                <button
                  key={option}
                  type="button"
                  aria-pressed={currency === option}
                  data-testid={`button-pricing-currency-${option}`}
                  onClick={() => setCurrency(option)}
                  className={`min-h-10 rounded-full px-5 text-sm font-semibold transition-colors ${
                    currency === option
                      ? "bg-[#1A73E8] text-white shadow-lg shadow-blue-950/40"
                      : "text-slate-300 hover:bg-[#162035]"
                  }`}
                >
                  {option}
                </button>
              ))}
            </div>
            <p className="text-xs text-slate-400">Prices include applicable taxes.</p>
          </div>
        </div>

        <div className="mb-6 overflow-hidden rounded-2xl border border-sky-300/35 bg-gradient-to-r from-sky-500/15 via-blue-500/10 to-indigo-500/15 p-[1px]">
          <div className="flex flex-col gap-3 rounded-[15px] bg-[#0C1425]/95 px-5 py-4 sm:flex-row sm:items-center sm:justify-between sm:px-6">
            <div className="flex items-start gap-3">
              <span className="mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-sky-300 text-slate-950">
                <Sparkles className="h-4 w-4" aria-hidden="true" />
              </span>
              <div>
                <p className="text-sm font-bold text-white">
                  The first 50 annual customers get 50% off
                </p>
                <p className="mt-1 text-xs leading-relaxed text-slate-300">
                  Offer applies to the first annual term; standard annual pricing applies at renewal.
                </p>
              </div>
            </div>
            <span className="w-fit rounded-full border border-sky-200/25 bg-sky-300/10 px-3 py-1.5 text-[11px] font-bold uppercase tracking-[0.12em] text-sky-200">
              Annual offer
            </span>
          </div>
        </div>

        <div className="mb-5 flex flex-wrap items-center justify-between gap-3">
          <div>
            <p className="text-xs font-bold uppercase tracking-[0.18em] text-slate-400">
              Compare every capability
            </p>
            <p className="mt-1 text-xs text-slate-500">
              The same feature list appears in every plan.
            </p>
          </div>
          <div className="flex items-center gap-4 text-[11px] font-medium text-slate-400">
            <span className="inline-flex items-center gap-1.5">
              <Check className="h-3.5 w-3.5 text-emerald-300" aria-hidden="true" />
              Included
            </span>
            <span className="inline-flex items-center gap-1.5">
              <Minus className="h-3.5 w-3.5 text-slate-500" aria-hidden="true" />
              <span className="line-through decoration-slate-500">Not included</span>
            </span>
          </div>
        </div>

        <div
          className="grid items-stretch gap-4 lg:grid-cols-3 lg:gap-5"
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
                className={`relative flex h-full flex-col rounded-2xl border p-5 transition duration-300 hover:-translate-y-1 sm:p-6 ${
                  isFeatured
                    ? "border-sky-400/45 bg-gradient-to-b from-[#10213A] to-[#0B1221] shadow-xl shadow-sky-950/20"
                    : "border-[#263352] bg-[#0D1322] hover:border-slate-500/70"
                }`}
                data-testid={`pricing-plan-${tier.id}`}
              >
                {isFeatured && (
                  <span className="absolute right-5 top-0 -translate-y-1/2 rounded-full border border-sky-300/50 bg-[#0D2642] px-3 py-1 text-[10px] font-bold uppercase tracking-[0.12em] text-sky-200">
                    Complete toolkit
                  </span>
                )}
                <div>
                  <p className="text-[10px] font-bold uppercase tracking-[0.18em] text-sky-300">
                    {tier.eyebrow}
                  </p>
                  <h3 className="repo-serif mt-2 text-[25px] font-semibold text-white">
                    {tier.name}
                  </h3>
                  <p className="mt-2 min-h-[3.5rem] text-xs leading-relaxed text-slate-300">
                    {tier.description}
                  </p>

                  {businessTier && price ? (
                    <>
                      <div className="mt-5 border-b border-white/[0.08] pb-4">
                        <p className="text-4xl font-semibold tracking-tight text-white">
                          <span data-testid={`price-${businessTier}-monthly`}>{price.monthly}</span>
                        </p>
                        <p className="mt-1 text-xs text-slate-400">per business / month</p>
                      </div>
                      <AnnualOffer
                        tier={businessTier}
                        standard={price.annualStandard}
                        offer={price.annualOffer}
                      />
                    </>
                  ) : (
                    <div className="mt-5 border-b border-white/[0.08] pb-4">
                      <p className="text-4xl font-semibold tracking-tight text-white">
                        <span data-testid="price-agency-monthly">{prices.agencyMonthly}</span>
                      </p>
                      <p className="mt-1 text-xs text-slate-400">
                        per month · up to 100 businesses
                      </p>
                    </div>
                  )}

                  <FeatureList tier={tier.id} tierName={tier.name} />

                  {isAgency && (
                    <p className="mt-4 rounded-xl border border-[#263352] bg-[#11182A] p-3.5 text-xs leading-relaxed text-slate-300">
                      Need social media scheduling or a scope beyond 100 businesses? Contact
                      sales for a written quote.
                    </p>
                  )}
                </div>

                {isAgency ? (
                  <Link
                    href="/contactus"
                    className="mt-6 inline-flex min-h-12 items-center justify-center gap-2 rounded-xl border border-[#34445F] px-4 text-sm font-semibold text-white transition-colors hover:bg-[#162035]"
                    data-testid="link-pricing-contact-sales"
                  >
                    Contact sales <ArrowUpRight className="h-4 w-4" aria-hidden />
                  </Link>
                ) : (
                  <div className="mt-6">
                    <button
                      type="button"
                      onClick={() => onRequestTrial("pricing")}
                      data-testid={`button-pricing-request-${businessTier === "reviews" ? 0 : 1}`}
                      className={`inline-flex min-h-12 w-full items-center justify-center gap-2 rounded-xl px-4 text-sm font-semibold transition-colors ${
                        isFeatured
                          ? "bg-[#1A73E8] text-white shadow-lg shadow-blue-950/35 hover:bg-[#247FEF]"
                          : "border border-[#34445F] bg-[#162035] text-slate-100 hover:bg-[#1B2942]"
                      }`}
                    >
                      Request 7-day trial <ArrowRight className="h-4 w-4" aria-hidden />
                    </button>
                    <p className="mt-2 text-center text-[10px] text-slate-400">
                      Guided setup · No card required
                    </p>
                  </div>
                )}
              </article>
            );
          })}
        </div>

        <div className="mt-7 flex flex-wrap gap-x-5 gap-y-2 text-sm font-semibold">
          <Link href="/terms" className="text-blue-300 hover:underline" data-testid="link-pricing-terms">
            Terms
          </Link>
          <a
            href={USAGE_GUIDE_URL}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1 text-blue-300 hover:underline"
            data-testid="link-pricing-usage"
          >
            Usage guide <ArrowUpRight className="h-3.5 w-3.5" aria-hidden />
          </a>
        </div>

        <p className="mt-5 max-w-4xl text-sm leading-relaxed text-slate-400">
          The seven-day guided trial is free and never converts or charges automatically.
          Paid service begins only after you choose a plan or accept a written offer.
        </p>
      </div>
    </section>
  );
};