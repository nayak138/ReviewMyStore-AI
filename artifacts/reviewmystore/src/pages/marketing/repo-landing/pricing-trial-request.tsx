import { type FC } from "react";
import { ArrowRight, CheckCircle2, Sparkles } from "lucide-react";
import type { TrialDialogPlacement } from "@/components/book-demo-dialog";
import { BrandIcon } from "./brand";

export const TrialRequestSection: FC<{
  onRequestTrial: (placement: TrialDialogPlacement) => void;
}> = ({ onRequestTrial }) => (
  <section id="trial-request" className="bg-[#070A13] py-20 lg:py-28">
    <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
      <div className="mx-auto grid max-w-5xl grid-cols-1 overflow-hidden rounded-3xl border border-[#1E293B] bg-[#0D1322] shadow-2xl lg:grid-cols-12">
        <div className="flex flex-col justify-between space-y-6 border-b border-[#1E293B] bg-[#090E1B] p-8 lg:col-span-5 lg:border-b-0 lg:border-r lg:p-10">
          <div className="space-y-4">
            <BrandIcon size={36} />
            <h3 className="repo-serif text-2xl text-white sm:text-3xl">
              Request your guided 7-day trial
            </h3>
            <p className="text-sm leading-relaxed text-slate-300">
              Take 5-Star.AI for a test run with your actual team. Our specialists
              handle campaign setup, access activation, and a thoughtful walkthrough.
            </p>
            <div className="space-y-3 pt-3">
              {[
                "No credit card required to request access.",
                "Platform features are free for seven days after access activation.",
                "Customers can be invited from Day 1.",
                "No automatic charge and no review-volume promise.",
              ].map((item, index) => (
                <div key={item} className="flex items-start gap-2.5 text-xs text-slate-300">
                  <CheckCircle2
                    className={`mt-0.5 h-4 w-4 shrink-0 ${
                      index % 2 ? "text-blue-400" : "text-emerald-400"
                    }`}
                    aria-hidden
                  />
                  <span>{item}</span>
                </div>
              ))}
            </div>
          </div>
          <div className="border-t border-[#1E293B] pt-6 font-mono text-[11px] text-slate-500">
            Your request opens the existing guided-trial process. Nothing is submitted on
            this page.
          </div>
        </div>

        <div className="flex items-center p-8 lg:col-span-7 lg:p-10">
          <div className="w-full space-y-5 text-center sm:text-left">
            <div className="inline-flex rounded-2xl bg-blue-500/10 p-3 text-blue-400">
              <Sparkles className="h-7 w-7" aria-hidden />
            </div>
            <h4 className="repo-serif text-2xl text-white sm:text-3xl">
              Start with a real conversation.
            </h4>
            <p className="max-w-md text-sm leading-relaxed text-slate-300">
              Tell us what you are trying to improve. The guided request dialog will
              collect the details our team needs and keep you in control from the first
              click.
            </p>
            <button
              type="button"
              onClick={() => onRequestTrial("final_cta")}
              data-testid="button-trial-section-request"
              className="inline-flex items-center justify-center gap-2 rounded-xl bg-[#1A73E8] px-6 py-3.5 text-sm font-semibold text-white shadow-lg shadow-blue-900/30 transition-colors hover:bg-[#1557B0]"
            >
              Open guided trial request <ArrowRight className="h-4 w-4" aria-hidden />
            </button>
            <div className="flex flex-wrap items-center justify-center gap-2 text-[11px] text-slate-400 sm:justify-start">
              <span className="font-semibold text-emerald-300">No Sign Up</span>
              <span aria-hidden="true">·</span>
              <span>No account is needed merely to request access.</span>
            </div>
          </div>
        </div>
      </div>
    </div>
  </section>
);