import { useEffect, type FC } from "react";
import { ArrowRight, QrCode, Star, Sparkles, ExternalLink } from "lucide-react";
import type { TrialDialogPlacement } from "@/components/book-demo-dialog";
import { DEFAULT_META } from "../route-meta";
import { usePageMeta } from "../use-page-meta";
import "./repo-landing.css";
import "./landing-refresh.css";
import "./landing-lower.css";
import "./landing-compact.css";
import { ReviewProducts, RestaurantShowcase, RestaurantSetupSection } from "./commerce-sections";
import { CompactDisclosure, landingHashId, revealLandingTarget } from "./compact-disclosure";
import {
  FAQSection,
  Features,
  Footer,
  Header,
  Hero,
  HowItWorks,
  PricingSection,
  ProductPreview,
  ReviewGeneratorDemo,
} from "./index";

export interface RepoLandingPageProps {
  onRequestTrial: (placement: TrialDialogPlacement) => void;
}

const reviewSteps = [
  { icon: QrCode, label: "Scan or tap" },
  { icon: Star, label: "Rate & choose highlights" },
  { icon: Sparkles, label: "Edit AI draft" },
  { icon: ExternalLink, label: "Share on Google" },
] as const;

export const RepoLandingPage: FC<RepoLandingPageProps> = ({ onRequestTrial }) => {
  usePageMeta(DEFAULT_META.title, DEFAULT_META.description, "/");

  useEffect(() => {
    const revealHash = () => {
      const id = landingHashId(window.location.hash);
      if (id) {
        const target = revealLandingTarget(id);
        if (target) requestAnimationFrame(() => target.scrollIntoView({ block: "start" }));
      }
    };
    const onAnchor = (event: MouseEvent) => {
      if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
      const anchor = event.target instanceof Element ? event.target.closest<HTMLAnchorElement>("a[href]") : null;
      if (!anchor || anchor.target === "_blank" || anchor.origin !== window.location.origin ||
          anchor.pathname !== window.location.pathname || anchor.search !== window.location.search) return;
      const id = landingHashId(anchor.hash);
      if (id) {
        const target = revealLandingTarget(id);
        if (target) requestAnimationFrame(() => target.scrollIntoView({ block: "start" }));
      }
    };
    revealHash();
    document.addEventListener("click", onAnchor);
    window.addEventListener("hashchange", revealHash);
    return () => {
      document.removeEventListener("click", onAnchor);
      window.removeEventListener("hashchange", revealHash);
    };
  }, []);

  const scrollToDemo = () => {
    revealLandingTarget("demo-generator")?.scrollIntoView({
      behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth",
      block: "start",
    });
  };

  return (
    <div className="repo-landing repo-scrollbar landing-compact selection:bg-[#1A73E8]/30 selection:text-white">
      <Header onRequestTrial={(placement) => onRequestTrial(placement)} />
      <main data-testid="compact-homepage">
        <Hero onRequestTrial={() => onRequestTrial("hero")} onScrollToDemo={scrollToDemo} />
        <ReviewProducts />
        <RestaurantShowcase />
        <RestaurantSetupSection />

        <div className="landing-v2-lower landing-compact-lower">
          <section className="landing-compact-explore">
            <div className="landing-v2-wrap">
              <div className="landing-compact-flow-header">
                <h2>From scan to review, in four steps.</h2>
                <p>Customers choose their words and whether to post.</p>
              </div>
              <ol className="landing-compact-steps">
                {reviewSteps.map(({ icon: Icon, label }) => (
                  <li key={label}><Icon size={20} aria-hidden="true" /><span>{label}</span></li>
                ))}
              </ol>

              <div className="landing-compact-detail-list">
                <CompactDisclosure title="Try the AI review & reply demo" description="Explore the customer and business owner experience." testId="compact-demo">
                  <CompactDisclosure title="Customer & owner previews" testId="compact-preview">
                    <ProductPreview />
                  </CompactDisclosure>
                  <ReviewGeneratorDemo />
                  <CompactDisclosure title="Detailed workflow" testId="compact-workflow">
                    <HowItWorks onRequestTrial={() => onRequestTrial("final_cta")} />
                  </CompactDisclosure>
                </CompactDisclosure>
                <CompactDisclosure title="Explore all platform capabilities" description="AI replies, optional private feedback, reporting and team access." testId="compact-features">
                  <Features />
                </CompactDisclosure>
                <CompactDisclosure title="Compare software plans" description="Monthly and annual business plans, plus agency pricing. Separate from one-time QR products." testId="compact-pricing">
                  <PricingSection onRequestTrial={() => onRequestTrial("pricing")} />
                </CompactDisclosure>
                <section id="trial-request" className="landing-compact-call">
                  <div><h3>Not sure what fits your business?</h3><p>No commitment. Our team can walk you through your options.</p></div>
                  <button className="landing-lower-primary" type="button" onClick={() => onRequestTrial("final_cta")} data-testid="button-trial-section-request">Request a Call <ArrowRight size={16} aria-hidden="true" /></button>
                </section>
                <CompactDisclosure title="Frequently asked questions" testId="compact-faq">
                  <FAQSection onRequestTrial={() => onRequestTrial("final_cta")} />
                </CompactDisclosure>
              </div>
            </div>
          </section>
        </div>
      </main>
      <Footer onRequestTrial={() => onRequestTrial("footer_team")} />
    </div>
  );
};

export default RepoLandingPage;
