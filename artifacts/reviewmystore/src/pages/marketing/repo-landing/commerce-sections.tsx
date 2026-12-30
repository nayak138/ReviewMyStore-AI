import { useEffect, useRef, useState } from "react";
import type { ProductOffer } from "@workspace/api-client-react";
import { ArrowRight, CheckCircle2, ChevronRight, Gamepad2, BookOpen, MessageSquare, Nfc, QrCode, Sparkles, Star, Tag, Utensils, Wifi, Contact, Headphones, MapPin, BarChart3, ZoomIn } from "lucide-react";
import { trackEvent } from "@/lib/analytics";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { loadPublicProductOffer } from "../../product-offer/public-product-offer";
import { formatInr, NFC_STANDEE_ORIGINAL_PRICE_PAISE } from "../../product-offer/offer-display";
import { PRODUCT_CONTENT } from "../../product-offer/product-schema";
import { RestaurantOnboarding } from "./restaurant-onboarding";
import { CompactDisclosure } from "./compact-disclosure";

const products = [
  { id: "QR_PDF", title: "Standard QR PDF", description: "Print your personalised Google review QR wherever customers can find it.", image: "/product-offer/qr-pdf-examples/canva-fitzone-800.webp", alt: "Example print-ready Google review QR PDF", icon: QrCode, benefits: ["Print-ready softcopy"] },
  { id: "NFC_STANDEE", title: "NFC Standee", description: "A customised tabletop standee customers can scan or tap.", image: "/product-offer/standee-examples/mirchi-masala-720.webp", alt: "Example custom QR and NFC standee in a restaurant", icon: Nfc, benefits: ["Free delivery"] },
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
  const [enlargedProduct, setEnlargedProduct] = useState<(typeof products)[number] | null>(null);
  const openerRef = useRef<HTMLButtonElement | null>(null);
  return (
    <>
      <section id="review-products" className="landing-v2-light landing-v2-section">
        <div className="landing-v2-wrap">
          <div className="landing-v2-section-heading">
            <div><p className="landing-v2-eyebrow">For every local business</p><h2>Make every scan count.</h2></div>
            <p>One-time payment · Unlimited AI review drafts · No app download</p>
          </div>
          <div className="landing-v2-product-grid">
            {products.map((product) => {
              const price = getCatalogPrice(catalog, product.id);
              return <article key={product.id} className="landing-v2-product">
                <div className="landing-v2-product-photo-frame">
                  <button
                    className="landing-v2-product-photo-button"
                    type="button"
                    aria-label={`Enlarge ${product.title} example photo`}
                    data-testid={`button-enlarge-product-${product.id}`}
                    onClick={(event) => { openerRef.current = event.currentTarget; setEnlargedProduct(product); }}
                  >
                    <img
                      src={product.image}
                      alt={product.alt}
                      width={720}
                      height={720}
                      loading="lazy"
                      decoding="async"
                      data-testid={`img-product-${product.id}`}
                    />
                    <span className="landing-v2-product-photo-hint"><ZoomIn size={14} aria-hidden="true" /> View full photo</span>
                  </button>
                </div>
                <div className="landing-v2-product-body">
                  <h3>{product.title}</h3>
                  <p>{product.description}</p>
                  <div className="landing-v2-price" data-testid={"landing-price-" + product.id}>
                    {price ? <><strong>{formatInr(price.amount)}</strong>{price.original !== null && <s>{formatInr(price.original)}</s>}{price.checkoutDiscountApplied && <small>With current checkout offer</small>}</> : <strong>View live price</strong>}
                  </div>
                  <ul>{product.benefits.map(benefit => <li key={benefit}><CheckCircle2 size={17} aria-hidden="true"/>{benefit}</li>)}</ul>
                  <a href={"/product-offer#" + PRODUCT_CONTENT[product.id].fragment} className="landing-v2-btn landing-v2-primary" data-testid={"link-product-" + product.id} onClick={() => trackEvent("landing_product_clicked", { placement: "product_card", product_id: product.id })}>View offer <ArrowRight size={17}/></a>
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
            ].map(item => <div key={item.title}><item.icon size={23} className="landing-v2-icon"/><strong>{item.title}</strong></div>)}
          </div>
          <p className="landing-v2-catalog-note">Live prices and checkout discounts are confirmed on the offer page. QR products are separate from software subscriptions.</p>
        </div>
      </section>
      <Dialog open={enlargedProduct !== null} onOpenChange={(open) => { if (!open) setEnlargedProduct(null); }}>
        <DialogContent
          className="landing-product-image-dialog"
          onCloseAutoFocus={(event) => { event.preventDefault(); openerRef.current?.focus(); }}
        >
          {enlargedProduct && <>
            <DialogHeader className="landing-product-image-dialog-header">
              <DialogTitle data-testid="dialog-product-image-title">{enlargedProduct.title} example</DialogTitle>
              <DialogDescription>Full product photograph. Checkout details are shown on the offer page.</DialogDescription>
            </DialogHeader>
            <img
              src={enlargedProduct.image}
              alt={enlargedProduct.alt}
              data-testid="img-enlarged-product"
            />
          </>}
        </DialogContent>
      </Dialog>
    </>
  );
}

export function RestaurantShowcase() {
  return (
    <section id="restaurants" className="landing-v2-light landing-v2-section landing-v2-restaurants">
      <div className="landing-v2-wrap">
        <div className="landing-v2-section-heading">
          <div><p className="landing-v2-eyebrow">For cafés &amp; restaurants</p><h2>One QR. Your entire restaurant experience.</h2></div>
          <p>A branded digital guest page that brings everything to the table.</p>
        </div>
        <div className="landing-v2-restaurant-layout">
          <div className="landing-v2-restaurant-visual" id="restaurant-preview">
            <img src="/downloads/cafe-hero-example.webp" width={900} height={650} alt="Example restaurant header photography" loading="lazy" decoding="async"/>
            <div className="landing-v2-guest-phone" aria-label="Illustrative restaurant guest page">
              
              <div className="landing-v2-guest-phone-body"><strong>Saffron Courtyard</strong><span className="landing-v2-guest-example">Illustrative venue</span>
                {features.map(feature => <div className="landing-v2-guest-row" key={feature.name}><feature.icon size={16}/><span>{feature.name}</span><ChevronRight size={14}/></div>)}
              </div>
            </div>
            <span className="landing-v2-example-label">Illustrative guest experience · Your own venue branding</span>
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
  return <section id="restaurant-onboarding" className="landing-v2-light landing-compact-setup">
    <div className="landing-v2-wrap">
      <CompactDisclosure title="Restaurant setup form" description="Find your venue and let us help you get started." testId="compact-restaurant-form">
        <div className="landing-v2-setup-grid landing-compact-form-open">
          <div className="landing-v2-setup-copy">
            <h2>Bring your restaurant online.</h2>
            <p>Find your restaurant and tell us who to contact. Our team can help with your branded guest page, menu and setup.</p>
          </div>
          <RestaurantOnboarding />
        </div>
      </CompactDisclosure>
    </div>
  </section>;
}
