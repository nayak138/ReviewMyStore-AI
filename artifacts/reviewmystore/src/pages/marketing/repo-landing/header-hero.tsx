import { useEffect, useState, type FC } from "react";
import { ModalSurface } from "@/components/ui/dialog";
import { ArrowRight, ArrowDown, Check, Menu, MessageSquare, Nfc, QrCode, Sparkles, Utensils, X } from "lucide-react";
import type { TrialDialogPlacement } from "@/components/book-demo-dialog";
import { BRAND_LOGO_LIGHT } from "@/components/brand-logo";
import { trackEvent } from "@/lib/analytics";

type ActionProps = { onRequestTrial: (placement: TrialDialogPlacement) => void };
const nav = [
  { label: "Review QR & NFC", href: "/product-offer", key: "product" },
  { label: "For Restaurants", href: "#restaurants", key: "for-restaurants" },
  { label: "How It Works", href: "#how-it-works", key: "how-it-works" },
  { label: "For Agencies", href: "#for-agencies", key: "for-agencies" },
  { label: "Pricing", href: "#pricing", key: "pricing" },
  { label: "Resources", href: "/resources", key: "resources" },
] as const;

export const Header: FC<ActionProps> = ({ onRequestTrial }) => {
  const [open, setOpen] = useState(false);
  useEffect(() => {
    const desktop = window.matchMedia("(min-width: 1180px)");
    const closeOnDesktop = () => { if (desktop.matches) setOpen(false); };
    desktop.addEventListener("change", closeOnDesktop);
    return () => desktop.removeEventListener("change", closeOnDesktop);
  }, []);
  return (
    <header className="landing-v2-header">
      <div className="landing-v2-header-inner">
        <a href="#top" aria-label="5-Star.AI Home" data-testid="link-brand-home">
          <img src={BRAND_LOGO_LIGHT} alt="5-Star.AI" width={800} height={200} className="landing-v2-logo" data-testid="img-marketing-brand-header" />
        </a>
        <nav aria-label="Main Navigation" className="landing-v2-desktop-nav">
          {nav.map((item) => (
            <a key={item.key} href={item.href} onClick={() => setOpen(false)} data-testid={"link-nav-" + item.key}>{item.label}</a>
          ))}
        </nav>
        <button onClick={() => onRequestTrial("header_desktop")} data-testid="button-header-request-trial" className="landing-v2-btn landing-v2-outline landing-v2-desktop-call">Request a Call <ArrowRight size={16} /></button>
        <button type="button" onClick={() => setOpen(!open)} data-testid="button-mobile-menu" className="landing-v2-menu-trigger" aria-expanded={open} aria-label="Toggle navigation menu">{open ? <X size={24} /> : <Menu size={24} />}</button>
      </div>
      {open && (
        <ModalSurface label="Mobile Navigation Menu" onClose={() => setOpen(false)} className="landing-v2-drawer">
          <button type="button" onClick={() => setOpen(false)} aria-label="Close navigation menu" className="landing-v2-drawer-close"><X size={24} /></button>
          <nav aria-label="Mobile navigation">
            {nav.map((item) => (
              <a key={item.key} href={item.href} onClick={() => setOpen(false)} data-testid={"link-mobile-" + item.key}>{item.label}</a>
            ))}
          </nav>
          <button onClick={() => { setOpen(false); onRequestTrial("header_mobile"); }} data-testid="button-mobile-request-trial" className="landing-v2-btn landing-v2-primary">Request a Call <ArrowRight size={16} /></button>
        </ModalSurface>
      )}
    </header>
  );
};

export const Hero: FC<{ onRequestTrial: () => void; onScrollToDemo: () => void }> = ({ onRequestTrial, onScrollToDemo }) => (
  <section id="top" className="landing-v2-light landing-v2-hero">
    <div className="landing-v2-wrap landing-v2-hero-grid">
      <div className="landing-v2-hero-copy">
        <p className="landing-v2-eyebrow"><span className="landing-v2-dot" /> Customer experience &amp; reputation management</p>
        <h1>Turn every customer visit into an <span>opportunity.</span></h1>
        <p className="landing-v2-lede">AI-assisted Google review drafts, smart QR &amp; NFC standees, and a complete digital guest experience for your business.</p>
        <div className="landing-v2-hero-actions">
          <a href="/product-offer" className="landing-v2-btn landing-v2-primary" data-testid="link-hero-buy-qr" onClick={() => trackEvent("landing_product_clicked", { placement: "hero" })}>Get your Review QR <ArrowRight size={18} /></a>
          <a href="#restaurants" className="landing-v2-btn landing-v2-outline" data-testid="link-hero-restaurants" onClick={() => trackEvent("landing_restaurant_clicked", { placement: "hero" })}>For Restaurants <Utensils size={17} /></a>
        </div>
        <div className="landing-v2-hero-secondary">
          <button type="button" onClick={onScrollToDemo} data-testid="button-hero-see-demo">See how it works <ArrowDown size={15} /></button>
          <span aria-hidden="true">·</span>
          <button type="button" onClick={onRequestTrial} data-testid="button-hero-request-trial">Request a Call</button>
        </div>
        <p className="landing-v2-note"><Check size={15} aria-hidden="true" /> No Commitment when requesting a call. Personalized setup available.</p>
      </div>
      <div className="landing-v2-hero-visual">
        <img src="/product-offer/standee-examples/brightsmile-720.webp" srcSet="/product-offer/standee-examples/brightsmile-320.webp 320w, /product-offer/standee-examples/brightsmile-720.webp 720w, /product-offer/standee-examples/brightsmile-1200.webp 1200w" sizes="(min-width: 900px) 530px, 90vw" width={720} height={720} alt="Example customized Google review QR and NFC standee at a dental practice" fetchPriority="high" decoding="async" className="landing-v2-hero-photo" />
        <div className="landing-v2-phone" aria-label="Illustrative customer review preview">
          <div className="landing-v2-phone-top"><QrCode size={17} /> Share your experience</div>
          <span className="landing-v2-preview-label">Illustrative preview</span>
          <p>What stood out?</p>
          <div className="landing-v2-chips"><span><Check size={12}/> Helpful staff</span><span><Check size={12}/> Great service</span><span>Clean space</span></div>
          <div className="landing-v2-draft"><Sparkles size={15} /><div><strong>AI-assisted draft</strong><p>“The staff were helpful and made my visit comfortable.”</p></div></div>
          <div className="landing-v2-phone-footer"><MessageSquare size={13}/> Your words. Your choice.</div>
        </div>
        <div className="landing-v2-image-label"><Nfc size={16}/> Tap or scan</div>
      </div>
    </div>
  </section>
);
