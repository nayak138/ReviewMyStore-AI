import { useState } from "react";
import { ArrowUpRight, Check } from "lucide-react";
import { Link } from "wouter";
import { TrialCta, USAGE_GUIDE_URL } from "./hero";

type Currency = "INR" | "USD";

const PRICES = {
  INR: {
    reviews: { monthly: "₹500", annualStandard: "₹6,000", annualOffer: "₹3,000" },
    allFeatures: { monthly: "₹1,000", annualStandard: "₹12,000", annualOffer: "₹6,000" },
    agencyMonthly: "₹15,000",
  },
  USD: {
    reviews: { monthly: "$6", annualStandard: "$72", annualOffer: "$36" },
    allFeatures: { monthly: "$12", annualStandard: "$144", annualOffer: "$72" },
    agencyMonthly: "$180",
  },
} as const;

const BUSINESS_PLANS = [
  {
    id: "reviews",
    name: "Reviews + Feedback",
    description: "For a business that wants to collect genuine Google reviews and catch concerns privately.",
    features: [
      "AI-assisted Google review drafts",
      "Negative Feedback inbox",
    ],
    trialTestId: "button-pricing-trial",
  },
  {
    id: "allFeatures",
    name: "All Features",
    description: "The complete toolkit for managing reviews and social content in one place.",
    features: [
      "Everything in Reviews + Feedback",
      "AI replies to Google reviews",
      "Social media scheduling",
      "All other 5-STAR.AI features",
    ],
    trialTestId: "button-pricing-trial-all-features",
  },
] as const;

export function PricingSection() {
  const [currency, setCurrency] = useState<Currency>("INR");
  const prices = PRICES[currency];

  return (
    <section
      id="pricing"
      aria-labelledby="pricing-heading"
      className="border-y border-border/70 bg-secondary/25 py-20 sm:py-24"
      data-testid="section-pricing"
    >
      <div className="mx-auto max-w-[80rem] px-5 sm:px-8 lg:px-10">
        <div className="flex flex-col gap-7 lg:flex-row lg:items-end lg:justify-between">
          <div className="max-w-3xl">
            <p className="mk-eyebrow">Pricing</p>
            <h2
              id="pricing-heading"
              className="mt-3 font-display text-3xl font-semibold tracking-[-0.04em] text-balance sm:text-5xl"
            >
              Pricing shaped around your business.
            </h2>
            <p className="mt-5 max-w-2xl leading-relaxed text-muted-foreground">
              Choose a focused review plan or get the complete 5-STAR.AI toolkit.
              Agency pricing is shown as a base for up to 100 businesses.
            </p>
          </div>

          <div className="flex flex-col gap-2 lg:items-end">
            <div
              role="group"
              aria-label="Pricing display currency"
              className="inline-flex w-fit rounded-full border border-border bg-background p-1"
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
                      ? "bg-foreground text-background"
                      : "text-muted-foreground hover:text-foreground"
                  }`}
                >
                  {option}
                </button>
              ))}
            </div>
            <p className="text-sm text-muted-foreground">
              Prices include applicable taxes.
            </p>
          </div>
        </div>

        <p className="mt-8 rounded-2xl border border-primary/20 bg-primary/5 px-5 py-4 text-sm leading-relaxed">
          <strong>Early annual offer:</strong> the first 50 annual customers get 50% off
          their first annual term. Annual plans renew at the standard annual price.
        </p>

        <div
          className="mt-7 grid items-stretch gap-5 lg:grid-cols-3"
          aria-live="polite"
          data-testid="pricing-plans"
        >
          {BUSINESS_PLANS.map((plan) => {
            const price = prices[plan.id];
            return (
              <article
                key={plan.id}
                className="mk-card flex h-full flex-col p-6 sm:p-7"
                data-testid={`pricing-plan-${plan.id}`}
              >
                <div>
                  <p className="mk-eyebrow">Per business</p>
                  <h3 className="mt-2 text-xl font-semibold">{plan.name}</h3>
                  <p className="mt-2 min-h-12 text-sm leading-relaxed text-muted-foreground">
                    {plan.description}
                  </p>

                  <div className="mt-6">
                    <p className="font-display text-4xl font-semibold tracking-tight">
                      <span data-testid={`price-${plan.id}-monthly`}>{price.monthly}</span>
                    </p>
                    <p className="mt-1 text-sm text-muted-foreground">per business / month</p>
                  </div>

                  <div className="mt-5 rounded-2xl border border-border bg-background/60 p-4">
                    <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                      Annual · first 50 customers
                    </p>
                    <p className="mt-2 flex flex-wrap items-baseline gap-x-2 gap-y-1">
                      <span
                        className="text-sm text-muted-foreground line-through"
                        data-testid={`price-${plan.id}-annual-standard`}
                      >
                        {price.annualStandard}/year
                      </span>
                      <strong
                        className="font-display text-2xl font-semibold"
                        data-testid={`price-${plan.id}-annual-offer`}
                      >
                        {price.annualOffer}/year
                      </strong>
                    </p>
                    <p className="mt-1 text-xs leading-relaxed text-muted-foreground">
                      50% off the first annual term; standard price applies at renewal.
                    </p>
                  </div>

                  <ul className="mt-6 space-y-3 text-sm">
                    {plan.features.map((feature) => (
                      <li key={feature} className="flex items-start gap-2.5">
                        <Check className="mt-0.5 h-4 w-4 shrink-0 text-primary" aria-hidden />
                        <span>{feature}</span>
                      </li>
                    ))}
                  </ul>
                </div>

                <div className="mt-7">
                  <TrialCta testId={plan.trialTestId} placement="pricing" />
                </div>
              </article>
            );
          })}

          <article
            className="mk-card flex h-full flex-col p-6 sm:p-7"
            data-testid="pricing-plan-agency"
          >
            <div>
              <p className="mk-eyebrow">For agencies</p>
              <h3 className="mt-2 text-xl font-semibold">Agency base</h3>
              <p className="mt-2 text-sm leading-relaxed text-muted-foreground">
                Core review tools for teams managing multiple client businesses.
              </p>

              <div className="mt-6">
                <p className="font-display text-4xl font-semibold tracking-tight">
                  <span data-testid="price-agency-monthly">{prices.agencyMonthly}</span>
                </p>
                <p className="mt-1 text-sm text-muted-foreground">per month · up to 100 businesses</p>
              </div>

              <ul className="mt-6 space-y-3 text-sm">
                {[
                  "AI Google review tools",
                  "Negative Feedback Shield",
                  "AI replies to Google reviews",
                ].map((feature) => (
                  <li key={feature} className="flex items-start gap-2.5">
                    <Check className="mt-0.5 h-4 w-4 shrink-0 text-primary" aria-hidden />
                    <span>{feature}</span>
                  </li>
                ))}
              </ul>

              <p className="mt-6 rounded-xl border border-border bg-background/60 p-4 text-sm leading-relaxed text-muted-foreground">
                Need social media scheduling or a scope beyond 100 businesses? Contact sales
                for a written quote.
              </p>
            </div>

            <Link
              href="/contactus"
              className="mt-7 inline-flex min-h-12 items-center justify-center gap-2 rounded-full border border-border px-5 text-sm font-semibold transition-colors hover:bg-background"
              data-testid="link-pricing-contact-sales"
            >
              Contact sales <ArrowUpRight className="h-4 w-4" aria-hidden />
            </Link>
          </article>
        </div>

        <div className="mt-7 flex flex-wrap gap-x-5 gap-y-2 text-sm font-semibold">
          <Link href="/terms" className="text-primary hover:underline" data-testid="link-pricing-terms">
            Terms
          </Link>
          <a
            href={USAGE_GUIDE_URL}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1 text-primary hover:underline"
            data-testid="link-pricing-usage"
          >
            Usage guide <ArrowUpRight className="h-3.5 w-3.5" aria-hidden />
          </a>
        </div>

        <p className="mt-5 max-w-4xl text-sm leading-relaxed text-muted-foreground">
          The seven-day guided trial is free and never converts or charges automatically.
          Paid service begins only after you choose a plan or accept a written offer.
        </p>
      </div>
    </section>
  );
}