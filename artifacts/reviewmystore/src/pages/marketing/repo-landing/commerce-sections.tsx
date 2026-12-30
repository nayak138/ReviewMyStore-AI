import { useEffect, useState } from "react";
import type { ProductOffer } from "@workspace/api-client-react";
import { ArrowRight, CheckCircle2, ChevronRight, Gamepad2, BookOpen, MessageSquare, Nfc, QrCode, Sparkles, Star, Tag, Utensils, Wifi, Contact, Headphones, MapPin, BarChart3 } from "lucide-react";
import { trackEvent } from "@/lib/analytics";
import { loadPublicProductOffer } from "../../product-offer/public-product-offer";
import { formatInr, NFC_STANDEE_ORIGINAL_PRICE_PAISE } from "../../product-offer/offer-display";
import { PRODUCT_CONTENT } from "../../product-offer/product-schema";
import { RestaurantOnboarding } from "./restaurant-onboarding";

const products = [
  { id: "QR_PDF", title: "Standard QR PDF", description: "Print your personalised Google review QR wherever customers can find it.", image: "/product-offer/qr-pdf-examples/canva-fitzone-800.webp", alt: "Example print-ready Google review QR PDF", icon: QrCode, benefits: ["One-time payment", "Unlimited AI review drafts", "Print-ready softcopy"] },
  { id: "NFC_STANDEE", title: "NFC Standee", description: "A customised tabletop standee customers can scan or tap.", image: "/product-offer/standee-examples/mirchi-masala-720.webp", alt: "Example custom QR and NFC standee in a restaurant", icon: Nfc, benefits: ["One-time payment", "Unlimited AI review drafts", "Free delivery"] },
] as const;

const features = [
  { icon: Utensils, name: "Digital Menu", description: "Browse menu categories, dish photos, prices and variants." },
  { icon: Sparkles, name: "Surprise Me", description: "Help guests discover something from the published menu." },
  { icon: Wifi, name: "Guest Wi-Fi", description: "Find connection details without asking the staff." },
  { icon: Gamepad2, name: "Table Games", description: "Tic-Tac-Toe and Memory Match while guests wait." },
  { icon: Tag, name: "Offers & Discounts", description: "Highlight the restaurant's available promotions." },
  { icon: Star, name: "Google Reviews", description: "Invite genuine, customer-controlled review drafts." },
] as const;

export function getCatalogPrice(catalog: ProductOffer | null, id: "QR_PDF" | "NFC_STANDEE"): { amount: number; original: number | null; checkoutDiscountApplied: boolean } | null {
  if (!catalog || catalog.mode !== "LIVE" || !catalog.checkoutEnabled) return null;
  const product = catalog.products.find(p => p.id === id);
  if (!product || !Number.isFinite(product.total) || product.total <= 0) return null;
  const discount = catalog.razorpayKeyId ? catalog.affordabilityOffer?.discountAmount : undefined;
  const checkoutDiscountApplied = typeof discount === "number" && Number.isFinite(discount) && discount > 0 && discount < product.total;
  const amount = checkoutDiscountApplied && typeof discount === "number" ? product.total - discount : product.total;
  const referencePrice = id === "NFC_STANDEE" ? NFC_STANDEE_ORIGINAL_PRICE_PAISE : product.total;
  return { amount, original: referencePrice > amount ? referencePrice : null, checkoutDiscountApplied };
}

function useLiveCatalog() {
  const [catalog, setCatalog] = useState<ProductOffer | null>(null);
  useEffect(() => {
    let controller: AbortController | null = null;
    const refresh = () => {
      controller?.abort();
      const next = new AbortController();
      controller = next;
      void loadPublicProductOffer(next.signal).then(data => {
        if (!next.signal.aborted) setCatalog(data);
      }).catch(() => {
        if (!next.signal.aborted) setCatalog(null);
      });
    };
    refresh();
    const timer = window.setInterval(() => { if (document.visibilityState === "visible") refresh(); }, 60_000);
    const onVisible = () => { if (document.visibilityState === "visible") refresh(); };
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      controller?.abort();
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, []);
  return catalog;
}

export function ProductPathways() {
  return <section className="landing-v2-light landing-v2-pathways" aria-label="Choose a solution">
    <div className="landing-v2-wrap landing-v2-pathway-grid">
      <a href="#review-products" className="landing-v2-pathway" onClick={() => trackEvent("landing_product_clicked", { placement: "pathway" })}>
        <span className="landing-v2-pathway-icon"><QrCode size={25}/></span><div><h2>Google Review QR &amp; NFC</h2><p>One-time purchase for your business.</p></div><ArrowRight size={22} className="landing-v2-pathway-arrow"/>
      </a>
      <a href="#restaurants" className="landing-v2-pathway landing-v2-pathway-restaurant" onClick={() => trackEvent("landing_restaurant_clicked", { placement: "pathway" })}>
        <span className="landing-v2-pathway-icon"><Utensils size={25}/></span><div><h2>Café &amp; Restaurant</h2><p>One QR for the entire guest experience.</p></div><ArrowRight size={22} className="landing-v2-pathway-arrow"/>
      </a>
    </div>
  </section>;
}

export function ReviewProducts() {
  const catalog = useLiveCatalog();
  return (
    <section id="review-products" className="landing-v2-light landing-v2-section">
      <div className="landing-v2-wrap">
        <div className="landing-v2-section-heading">
          <div><p className="landing-v2-eyebrow">For every local business</p><h2>Make every scan count.</h2></div>
          <p>Give customers a simple way to share honest feedback and connect with your business, without downloading an app.</p>
        </div>
        <div className="landing-v2-product-grid">
          {products.map((product) => {
            const price = getCatalogPrice(catalog, product.id);
            return <article key={product.id} className="landing-v2-product">
              <img src={product.image} alt={product.alt} width={720} height={720} loading="lazy" decoding="async"/>
              <div className="landing-v2-product-body">
                <product.icon size={25} className="landing-v2-icon"/>
                <h3>{product.title}</h3>
                <p>{product.description}</p>
                <div className="landing-v2-price" data-testid={"landing-price-" + product.id}>
                  {price ? <><strong>{formatInr(price.amount)}</strong>{price.original !== null && <s>{formatInr(price.original)}</s>}{price.checkoutDiscountApplied && <small>With current checkout offer</small>}</> : <strong>View live price</strong>}
                </div>
                <ul>{product.benefits.map(benefit => <li key={benefit}><CheckCircle2 size={17} aria-hidden="true"/>{benefit}</li>)}</ul>
                <a href={"/product-offer#" + PRODUCT_CONTENT[product.id].fragment} className="landing-v2-btn landing-v2-primary" data-testid={"link-product-" + product.id} onClick={() => trackEvent("landing_product_clicked", { placement: "product_card", product_id: product.id })}>View live offer <ArrowRight size={17}/></a>
              </div>
            </article>;
          })}
        </div>
        <div className="landing-v2-benefits">
          {[
            { icon: Contact, title: "Digital business card", description: "Share contact and social links." },
            { icon: MessageSquare, title: "Private feedback", description: "Listen to concerns without blocking reviews." },
            { icon: Headphones, title: "WhatsApp support", description: "Get help with setup and usage." },
            { icon: Sparkles, title: "Experience highlights", description: "Draft from customers' own experiences." },
          ].map(item => <div key={item.title}><item.icon size={23} className="landing-v2-icon"/><strong>{item.title}</strong><p>{item.description}</p></div>)}
        </div>
        <p className="landing-v2-catalog-note">Prices and any checkout discounts are confirmed on the product-offer page. One-time QR products are separate from business subscription plans.</p>
      </div>
    </section>
  );
}

export function RestaurantShowcase() {
  return (
    <section id="restaurants" className="landing-v2-light landing-v2-section landing-v2-restaurants">
      <div className="landing-v2-wrap">
        <div className="landing-v2-section-heading">
          <div><p className="landing-v2-eyebrow">For cafés &amp; restaurants</p><h2>One QR. Your entire restaurant experience.</h2></div>
          <p>Give guests everything they need, right from their table. Build a mobile-first guest page with your own restaurant branding.</p>
        </div>
        <div className="landing-v2-restaurant-layout">
          <div className="landing-v2-restaurant-visual" id="restaurant-preview">
            <img src="/downloads/cafe-hero-example.webp" width={900} height={650} alt="Example restaurant header photography" loading="lazy" decoding="async"/>
            <div className="landing-v2-guest-phone" aria-label="Illustrative restaurant guest page">
              <div className="landing-v2-guest-phone-photo"><img src="/downloads/cafe-hero-example.webp" alt="" loading="lazy" width={400} height={240}/></div>
              <div className="landing-v2-guest-phone-body"><strong>Saffron Courtyard</strong><span className="landing-v2-guest-example">Illustrative venue</span>
                {features.map(feature => <div className="landing-v2-guest-row" key={feature.name}><feature.icon size={16}/><span>{feature.name}</span><ChevronRight size={14}/></div>)}
              </div>
            </div>
            <span className="landing-v2-example-label">Example guest experience · Customisable venue theme</span>
          </div>
          <div className="landing-v2-restaurant-feature-grid">
            {features.map(feature => <article key={feature.name}><feature.icon size={24} aria-hidden="true"/><h3>{feature.name}</h3><p>{feature.description}</p></article>)}
          </div>
        </div>
        <div className="landing-v2-restaurant-admin">
          <span><CheckCircle2 size={19}/> Custom header &amp; branding</span>
          <span><MapPin size={19}/> Contact, social &amp; directions</span>
          <span><BookOpen size={19}/> Menu &amp; feature management</span>
          <span><BarChart3 size={19}/> Guest engagement analytics</span>
        </div>
        <a className="landing-v2-btn landing-v2-primary" href="#restaurant-onboarding" onClick={() => trackEvent("landing_restaurant_clicked", { placement: "showcase" })}>Set up your restaurant <ArrowRight size={18}/></a>
      </div>
    </section>
  );
}

export function RestaurantSetupSection() {
  return <section id="restaurant-onboarding" className="landing-v2-light landing-v2-section landing-v2-setup">
    <div className="landing-v2-wrap landing-v2-setup-grid">
      <div className="landing-v2-setup-copy">
        <p className="landing-v2-eyebrow">Get started</p>
        <h2>Make your restaurant's next visit a digital experience.</h2>
        <p>Find your restaurant and tell us who to contact. Our team will help you discuss setup and the right features for your venue.</p>
        <ul>{["Your own branded guest page", "QR access to menu and guest tools", "Setup assistance from the 5-STAR.AI team"].map(text => <li key={text}><CheckCircle2 size={21}/>{text}</li>)}</ul>
      </div>
      <RestaurantOnboarding />
    </div>
  </section>;
}
