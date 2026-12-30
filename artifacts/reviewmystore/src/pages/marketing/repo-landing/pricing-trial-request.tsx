import { type FC } from "react";
import { ArrowRight, CheckCircle2, Sparkles } from "lucide-react";
import type { TrialDialogPlacement } from "@/components/book-demo-dialog";
import { BrandIcon } from "./brand";

export const TrialRequestSection: FC<{
  onRequestTrial: (placement: TrialDialogPlacement) => void;
}> = ({ onRequestTrial }) => (
  <section id="trial-request" className="bg-[#f9f8f4] landing-lower-section">
    <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
      <div className="landing-lower-consultation mx-auto grid grid-cols-1 overflow-hidden rounded-2xl border border-[#dbe1e9] bg-white landing-lower-elevation lg:grid-cols-12">
        <div className="flex flex-col justify-between space-y-6 border-b border-[#dbe1e9] bg-white p-5 sm:p-7 lg:col-span-5 lg:border-b-0 lg:border-r lg:p-8">
          <div className="space-y-4">
            <BrandIcon size={36} />
            <h3 className="landing-lower-heading text-2xl text-[#101b31] sm:text-3xl">
              Request a Call
            </h3>
            <p className="text-sm leading-relaxed text-[#465369]">
              Tell us about your business and the results you want. Our team will call
              to answer questions and discuss a setup that fits.
            </p>
            <div className="space-y-3 pt-3">
              {[
                "Talk directly with our team.",
                "Get a walkthrough tailored to your business.",
                "Discuss setup for one or many locations.",
                "No commitment when you request a call.",
              ].map((item, index) => (
                <div key={item} className="flex items-start gap-2.5 text-xs text-[#465369]">
                  <CheckCircle2
                    className={`mt-0.5 h-4 w-4 shrink-0 ${
                      index % 2 ? "text-[#2155d9]" : "text-[#08774a]"
                    }`}
                    aria-hidden
                  />
                  <span>{item}</span>
                </div>
              ))}
            </div>
          </div>
          <div className="border-t border-[#dbe1e9] pt-6 font-mono text-xs text-[#57677e]">
            Your request opens our callback form. Nothing is submitted on
            this page.
          </div>
        </div>

        <div className="flex items-center bg-[#edf3ff] p-5 sm:p-7 lg:col-span-7 lg:p-10">
          <div className="w-full space-y-4 text-left">
            <div className="inline-flex rounded-2xl bg-[#e8efff] p-3 text-[#2155d9]">
              <Sparkles className="h-7 w-7" aria-hidden />
            </div>
            <h4 className="landing-lower-heading text-2xl text-[#101b31] sm:text-3xl">
              Start with a real conversation.
            </h4>
            <p className="max-w-md text-sm leading-relaxed text-[#465369]">
              Tell us what you are trying to improve. The request form will
              collect the details our team needs and keep you in control from the first
              click.
            </p>
            <button
              type="button"
              onClick={() => onRequestTrial("final_cta")}
              data-testid="button-trial-section-request"
              className="inline-flex items-center justify-center gap-2 rounded-xl landing-lower-primary px-6 py-3.5 text-sm font-semibold shadow-lg transition-colors hover:bg-[#1741b8]"
            >
              Request a Call <ArrowRight className="h-4 w-4" aria-hidden />
            </button>
            <div className="flex flex-wrap items-center justify-center gap-2 text-[11px] text-[#52647f] sm:justify-start">
              <span className="font-semibold text-[#08774a]">No Commitment</span>
              <span aria-hidden="true">·</span>
              <span>Share your details and our team will get in touch.</span>
            </div>
          </div>
        </div>
      </div>
    </div>
  </section>
);