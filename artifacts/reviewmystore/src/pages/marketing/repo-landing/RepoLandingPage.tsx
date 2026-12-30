import { type FC } from "react";
import type { TrialDialogPlacement } from "@/components/book-demo-dialog";
import { DEFAULT_META } from "../route-meta";
import { usePageMeta } from "../use-page-meta";
import "./repo-landing.css";
import "./landing-refresh.css";
import "./landing-lower.css";
import { ProductPathways, ReviewProducts, RestaurantShowcase, RestaurantSetupSection } from "./commerce-sections";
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
  TrialRequestSection,
} from "./index";

export interface RepoLandingPageProps {
  onRequestTrial: (placement: TrialDialogPlacement) => void;
}

export const RepoLandingPage: FC<RepoLandingPageProps> = ({ onRequestTrial }) => {
  usePageMeta(DEFAULT_META.title, DEFAULT_META.description, "/");
  const scrollToDemo = () => document.getElementById("demo-generator")?.scrollIntoView({ behavior: "smooth" });
  return (
    <div className="repo-landing repo-scrollbar selection:bg-[#1A73E8]/30 selection:text-white">
      <Header onRequestTrial={(placement) => onRequestTrial(placement)} />
      <main>
        <Hero onRequestTrial={() => onRequestTrial("hero")} onScrollToDemo={scrollToDemo} />
        <ProductPathways />
        <ReviewProducts />
        <RestaurantShowcase />
        <RestaurantSetupSection />
        <div className="landing-v2-lower">
          <ProductPreview />
          <ReviewGeneratorDemo />
          <HowItWorks onRequestTrial={() => onRequestTrial("final_cta")} />
          <Features />
          <PricingSection onRequestTrial={() => onRequestTrial("pricing")} />
          <TrialRequestSection onRequestTrial={() => onRequestTrial("final_cta")} />
          <FAQSection onRequestTrial={() => onRequestTrial("final_cta")} />
        </div>
      </main>
      <Footer onRequestTrial={() => onRequestTrial("footer_team")} />
    </div>
  );
};

export default RepoLandingPage;