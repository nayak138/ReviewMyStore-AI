import { useState } from "react";
import { ArrowRight, ArrowUpRight, Check } from "lucide-react";
import {
  BUSINESS_PLANS,
  AGENCY_FEATURES,
  PRICE_TABLE,
  type PricingCurrency,
} from "./pricing-data";
import "./_group.css";

export default function CurrentPricingSection() {
  const [currency, setCurrency] = useState<PricingCurrency>("INR");
  const prices = PRICE_TABLE[currency];

  return (
    <div className="repo-landing min-h-screen">
      <section
        id="pricing"
        aria-labelledby="pricing-heading"
        className="border-t border-[#162035]/80 bg-[#090D1A] py-20 lg:py-28"
      >
        <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
          <div className="mb-9 flex flex-col gap-6 lg:flex-row lg:items-end lg:justify-between">
            <div className="max-w-3xl">
              <p className="text-xs font-semibold uppercase tracking-wider text-blue-400">
                Plans &amp; Pricing
              </p>
              <h2
                id="pricing-heading"
                className="repo-serif mt-3 text-3xl text-[#F8FAFC] sm:text-4xl lg:text-5xl"
              >
                Plans for businesses and agencies.
              </h2>
              <p className="mt-4 max-w-2xl text-sm leading-relaxed text-slate-300 sm:text-base">
                Business plans are priced per business. Agency pricing shows the base
                charge for up to 100 businesses.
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
                    onClick={() => setCurrency(option)}
                    className={`min-h-10 rounded-full px-5 text-sm font-semibold transition-colors ${
                      currency === option
                        ? "bg-[#1A73E8] text-white"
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

          <p className="mb-7 rounded-2xl border border-blue-500/30 bg-blue-500/10 px-5 py-4 text-sm leading-relaxed text-slate-200">
            <strong className="text-white">Early annual offer:</strong> the first 50 annual
            customers get 50% off their first annual term. Standard annual prices apply at
            renewal.
          </p>

          <div className="grid items-stretch gap-5 lg:grid-cols-3" aria-live="polite">
            {BUSINESS_PLANS.map((plan, index) => {
              const price = prices[plan.id];
              return (
                <article
                  key={plan.id}
                  className={`flex h-full flex-col justify-between rounded-2xl border p-6 sm:p-7 ${
                    index === 1
                      ? "border-blue-500/60 bg-[#0D1528] shadow-xl shadow-blue-950/30"
                      : "border-[#1E293B] bg-[#0D1322]"
                  }`}
                >
                  <div>
                    <p className="text-xs font-semibold uppercase tracking-wider text-blue-300">
                      Per business
                    </p>
                    <h3 className="repo-serif mt-2 text-2xl font-bold text-white">
                      {plan.name}
                    </h3>
                    <p className="mt-2 min-h-12 text-sm leading-relaxed text-slate-300">
                      {plan.description}
                    </p>

                    <div className="mt-6">
                      <p className="text-4xl font-semibold tracking-tight text-white">
                        {price.monthly}
                      </p>
                      <p className="mt-1 text-sm text-slate-400">per business / month</p>
                    </div>

                    <div className="mt-5 rounded-2xl border border-[#263352] bg-[#11182A] p-4">
                      <p className="text-xs font-semibold uppercase tracking-wide text-slate-400">
                        Annual · first 50 customers
                      </p>
                      <p className="mt-2 flex flex-wrap items-baseline gap-x-2 gap-y-1">
                        <span className="text-sm text-slate-400 line-through">
                          {price.annualStandard}/year
                        </span>
                        <strong className="text-2xl font-semibold text-white">
                          {price.annualOffer}/year
                        </strong>
                      </p>
                      <p className="mt-1 text-xs leading-relaxed text-slate-400">
                        50% off the first annual term; standard price applies at renewal.
                      </p>
                    </div>

                    <ul className="mt-6 space-y-3 text-sm text-slate-200">
                      {plan.features.map((feature) => (
                        <li key={feature} className="flex items-start gap-2.5">
                          <Check
                            className="mt-0.5 h-4 w-4 shrink-0 text-emerald-400"
                            aria-hidden
                          />
                          <span>{feature}</span>
                        </li>
                      ))}
                    </ul>
                  </div>

                  <div className="mt-7">
                    <button
                      type="button"
                      className={`inline-flex min-h-12 w-full items-center justify-center gap-2 rounded-xl px-4 text-sm font-semibold transition-colors ${
                        index === 1
                          ? "bg-[#1A73E8] text-white hover:bg-[#1557B0]"
                          : "border border-[#263352] bg-[#162035] text-slate-100 hover:bg-[#1B2942]"
                      }`}
                    >
                      Request 7-day trial <ArrowRight className="h-4 w-4" aria-hidden />
                    </button>
                    <p className="mt-2.5 text-center text-[11px] text-slate-400">
                      Guided setup · No card required
                    </p>
                  </div>
                </article>
              );
            })}

            <article className="flex h-full flex-col justify-between rounded-2xl border border-[#1E293B] bg-[#0D1322] p-6 sm:p-7">
              <div>
                <p className="text-xs font-semibold uppercase tracking-wider text-blue-300">
                  For agencies
                </p>
                <h3 className="repo-serif mt-2 text-2xl font-bold text-white">Agency base</h3>
                <p className="mt-2 text-sm leading-relaxed text-slate-300">
                  Core Google review tools for teams managing multiple client businesses.
                </p>

                <div className="mt-6">
                  <p className="text-4xl font-semibold tracking-tight text-white">
                    {prices.agencyMonthly}
                  </p>
                  <p className="mt-1 text-sm text-slate-400">per month · up to 100 businesses</p>
                </div>

                <ul className="mt-6 space-y-3 text-sm text-slate-200">
                  {AGENCY_FEATURES.map((feature) => (
                    <li key={feature} className="flex items-start gap-2.5">
                      <Check
                        className="mt-0.5 h-4 w-4 shrink-0 text-emerald-400"
                        aria-hidden
                      />
                      <span>{feature}</span>
                    </li>
                  ))}
                </ul>

                <p className="mt-6 rounded-xl border border-[#263352] bg-[#11182A] p-4 text-sm leading-relaxed text-slate-300">
                  Need social media scheduling or a scope beyond 100 businesses? Contact
                  sales for a written quote.
                </p>
              </div>

              <a
                href="/contactus"
                className="mt-7 inline-flex min-h-12 items-center justify-center gap-2 rounded-xl border border-[#263352] px-5 text-sm font-semibold text-white transition-colors hover:bg-[#162035]"
              >
                Contact sales <ArrowUpRight className="h-4 w-4" aria-hidden />
              </a>
            </article>
          </div>

          <div className="mt-7 flex flex-wrap gap-x-5 gap-y-2 text-sm font-semibold">
            <a href="/terms" className="text-blue-300 hover:underline">Terms</a>
            <a
              href="https://docs.5-star.ai/usage-and-social"
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1 text-blue-300 hover:underline"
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
    </div>
  );
}