import { ArrowRight, ArrowUpRight } from "lucide-react";
import { Link } from "wouter";
import { Accordion, AccordionContent, AccordionItem, AccordionTrigger } from "@/components/ui/accordion";
import { USAGE_GUIDE_URL } from "./hero";

const CALL_STEPS = [
  { day: "01", title: "Tell us about your business", body: "Share your business type, goals, and the review workflow you want to improve." },
  { day: "02", title: "Talk with our team", body: "We’ll call to answer questions and learn what your team needs." },
  { day: "03", title: "Explore your options", body: "Get a tailored walkthrough and discuss a setup that fits your business." },
];

/** Section 11. */
export function TrialJourney() {
  return (
    <section id="trial" aria-labelledby="trial-heading" className="py-20 sm:py-24" data-testid="section-trial">
      <div className="mx-auto max-w-[80rem] px-5 sm:px-8 lg:px-10">
        <p className="mk-eyebrow">Start a conversation</p>
        <h2 id="trial-heading" className="mt-3 max-w-2xl font-display text-3xl font-semibold tracking-[-0.04em] text-balance sm:text-5xl">A simple path to the right setup.</h2>
        <ol className="relative mt-12 grid gap-4 md:grid-cols-3">
          <span className="mk-hairline absolute left-0 right-0 top-[1.1rem] hidden md:block" aria-hidden />
          {CALL_STEPS.map((d) => (
            <li key={d.day} className="relative">
              <span className="relative inline-flex h-9 items-center rounded-full border border-primary/40 bg-background px-4 text-xs font-bold uppercase tracking-[0.14em] text-primary">{d.day}</span>
              <h3 className="mt-5 text-lg font-semibold">{d.title}</h3>
              <p className="mt-2 text-sm leading-relaxed text-muted-foreground">{d.body}</p>
            </li>
          ))}
        </ol>
        <p className="mt-10 max-w-2xl text-sm text-muted-foreground">Request a call to discuss your goals, see a tailored walkthrough, and learn about pricing and setup.</p>
      </div>
    </section>
  );
}

/** Section 13 — content-ready, no invented quotes, names or ratings. */
export function TestimonialsSection() {
  return (
    <section id="stories" aria-labelledby="stories-heading" className="vr-chapter vr-feedback" data-testid="section-stories">
      <div className="vr-section-wrap">
        <p className="mk-eyebrow">What the flow can sound like</p>
        <h2 id="stories-heading" className="vr-section-title font-display">Real voices are the point.</h2>
        <p className="vr-body vr-feedback-intro">
          These fictional examples illustrate the kind of specific, human feedback a customer might write. They are not customer testimonials or published reviews. We only publish customer stories with permission.
        </p>
        <div className="vr-feedback-grid">
          <article className="vr-feedback-card">
            <small>Illustrative feedback / fictional example</small>
            <p>“The team remembered we were celebrating, and the view from our room made the whole weekend feel special. I’d come back for that kind of care.”</p>
            <footer>Example of a customer-owned review draft · Not a testimonial</footer>
          </article>
          <article className="vr-feedback-card">
            <small>Illustrative feedback / fictional example</small>
            <p>“We had to wait a little longer than expected, but the staff checked in with us and made sure everything was right by the end.”</p>
            <footer>Example of balanced, honest feedback · Not a testimonial</footer>
          </article>
        </div>
        <a href="#experience" className="vr-feedback-link">Try the live preview <ArrowRight className="h-4 w-4" aria-hidden="true" /></a>
      </div>
    </section>
  );
}

export const FAQS = [
  { q: "What is 5-Star.AI?", a: "A review and reputation workflow for local businesses, agencies, and multiple locations: QR codes and links, customer-assisted drafts, a review inbox, reply drafts, and reporting." },
  { q: "How can I get a walkthrough?", a: "Request a call and our team will learn about your business, answer questions, and arrange a walkthrough tailored to your needs." },
  { q: "What happens after I request a call?", a: "Our team will use the contact details you provide to get in touch and discuss your goals and next steps." },
  { q: "Can customers edit or discard the AI draft?", a: "Yes. The draft is a suggestion based on their experience; customers control the final words and whether to continue to Google. Nothing posts automatically." },
  { q: "Do customers need an app? Can they use QR or a direct link?", a: "QR codes and shareable links open in their normal browser. No app installation is required." },
  { q: "Can agencies manage multiple businesses and locations?", a: "Yes. The agency base plan covers up to 100 businesses and includes AI Google review tools, the Negative Feedback Shield, and AI replies. Request a call to discuss social media scheduling or a larger scope." },
  { q: "Will AI replies publish without approval?", a: "No. Your team reviews and edits the draft, then deliberately publishes it through the supported connected review workflow." },
  { q: "How much does it cost?", a: "The Pricing section lists monthly and annual prices in INR and USD, including taxes. The first 50 annual customers receive 50% off their first annual term; the standard annual price applies at renewal. The agency base price covers up to 100 businesses. See the Terms and usage guide for details." },
];

/** Section 14. */
export function FaqSection() {
  return (
    <section id="faq" aria-labelledby="faq-heading" className="py-20 sm:py-24" data-testid="section-faq">
      <div className="mx-auto max-w-3xl px-5 sm:px-8">
        <h2 id="faq-heading" className="font-display text-3xl font-semibold tracking-[-0.04em] sm:text-5xl">Questions, answered plainly.</h2>
        <Accordion type="single" collapsible className="mt-10 w-full">
          {FAQS.map((faq, i) => (
            <AccordionItem key={faq.q} value={`item-${i}`} className="border-border">
              <AccordionTrigger className="min-h-[44px] py-5 text-left text-base font-semibold hover:text-primary hover:no-underline" data-testid={`faq-trigger-${i}`}>{faq.q}</AccordionTrigger>
              <AccordionContent className="pb-5 leading-relaxed text-muted-foreground">{faq.a}</AccordionContent>
            </AccordionItem>
          ))}
        </Accordion>
        <p className="mt-8 text-sm text-muted-foreground">
          More detail: <Link href="/terms" className="font-semibold text-primary hover:underline">Terms</Link> ·{" "}
          <a href={USAGE_GUIDE_URL} target="_blank" rel="noopener noreferrer" className="font-semibold text-primary hover:underline">Usage guide</a> ·{" "}
          <a href="mailto:hello@5-star.ai" className="font-semibold text-primary hover:underline">Contact</a>
        </p>
      </div>
    </section>
  );
}
