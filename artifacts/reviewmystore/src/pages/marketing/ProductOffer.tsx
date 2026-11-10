import { Component, lazy, Suspense, useEffect, useMemo, useState, type ReactNode } from "react";
import type { ProductOffer as Catalog } from "@workspace/api-client-react";
import {
  ArrowUpRight,
  BadgeCheck,
  Check,
  ChevronLeft,
  ChevronRight,
  FileText,
  Infinity as InfinityIcon,
  Loader2,
  MessageSquareLock,
  Nfc,
  QrCode,
  Search,
  ShieldCheck,
  Sparkles,
  Truck,
  UserRound,
  Wrench,
} from "lucide-react";
import { MarketingLayout } from "./layout";
import { usePageMeta } from "./use-page-meta";
import { PRODUCT_OFFER_META } from "./route-meta";
import { FALLBACK_PRODUCTS, formatInr, loadAttempt, type ProductId } from "../product-offer/offer-model";
import type { IslandView } from "../product-offer/offer-island";
import { trackEvent } from "@/lib/analytics";
import { cn } from "@/lib/utils";

class IslandBoundary extends Component<{ onError: () => void; children: ReactNode }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  componentDidCatch() {
    this.props.onError();
  }
  render() {
    return this.state.failed ? null : this.props.children;
  }
}

const FEATURES = [
  { icon: UserRound, title: "Digital business card", body: "One scan opens your shop’s card with phone, WhatsApp, directions and social links." },
  { icon: Sparkles, title: "Unlimited AI-assisted review drafts", body: "Drafts are available without a monthly allowance. Per-session and rate safeguards help prevent abuse. Customers choose their own words; reviews are never guaranteed." },
  { icon: MessageSquareLock, title: "Private Feedback Management", body: "Hear concerns privately without blocking anyone from leaving a negative public review." },
  { icon: InfinityIcon, title: "One-time payment. Lifetime hosting.", body: "Pay once for hosting and abuse-protected AI. No subscription or renewals." },
  { icon: Search, title: "SEO keywords", body: "Add relevant search terms that describe your business and services." },
  { icon: Search, title: "Google Search visibility", body: "A search-friendly review page supports visibility. Google rankings are never guaranteed." },
  { icon: Wrench, title: "Lifetime customer support", body: "Our team custom designs and configures your QR after purchase, then contacts you to confirm the details." },
  { icon: FileText, title: "QR Code PDF included with standee", body: "The printable soft-copy QR PDF is included at no extra cost when you order the NFC standee." },
];

const DESIGN_EXAMPLES = [
  { src: "/api/storage/public-objects/product-offer/fitzone.webp?inline=true", alt: "Illustrative standee design for a fitness business", label: "Fitness studio" },
  { src: "/api/storage/public-objects/product-offer/brightsmile.webp?inline=true", alt: "Illustrative standee design for a dental practice", label: "Dental practice" },
  { src: "/api/storage/public-objects/product-offer/blush-glow.webp?inline=true", alt: "Illustrative standee design for a beauty salon", label: "Beauty salon" },
  { src: "/api/storage/public-objects/product-offer/mirchi-masala.webp?inline=true", alt: "Illustrative standee design for an Indian restaurant", label: "Restaurant" },
];

const DEMO_URL = "https://5-star.ai/r/1CbS9esanN";
const WHATSAPP_URL = "https://wa.me/918260958168";

function ProductGallery({ productId }: { productId: ProductId }) {
  const [activeIndex, setActiveIndex] = useState(0);
  const active = DESIGN_EXAMPLES[activeIndex];
  const go = (direction: number) => setActiveIndex((index) => (index + direction + DESIGN_EXAMPLES.length) % DESIGN_EXAMPLES.length);

  return (
    <div className="mx-auto w-full max-w-[36rem]" data-testid="gallery-product">
      <div className="relative overflow-hidden rounded-[1.7rem] border border-card-border bg-[#e9e4d9] shadow-[0_24px_70px_-36px_hsl(var(--foreground)/0.36)]">
        <img
          src={active.src}
          alt={active.alt}
          loading="eager"
          fetchPriority="high"
          decoding="async"
          className="aspect-[1/1] w-full object-cover"
          data-testid={`img-gallery-${activeIndex}`}
        />
        <div className="absolute inset-x-0 bottom-0 flex items-end justify-between gap-3 bg-gradient-to-t from-[#171b22]/80 via-[#171b22]/35 to-transparent p-5 pt-16 text-white">
          <div>
            <span className="text-[10px] font-bold uppercase tracking-[0.18em] text-white/75">Design example {String(activeIndex + 1).padStart(2, "0")} / 04</span>
            <p className="mt-1 font-display text-xl font-semibold">{active.label}</p>
          </div>
          <div className="flex gap-2">
            <button type="button" onClick={() => go(-1)} aria-label="Previous design example" className="grid h-10 w-10 place-items-center rounded-full border border-white/40 bg-white/15 backdrop-blur transition hover:bg-white/30 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white" data-testid="button-gallery-previous">
              <ChevronLeft className="h-5 w-5" />
            </button>
            <button type="button" onClick={() => go(1)} aria-label="Next design example" className="grid h-10 w-10 place-items-center rounded-full border border-white/40 bg-white/15 backdrop-blur transition hover:bg-white/30 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white" data-testid="button-gallery-next">
              <ChevronRight className="h-5 w-5" />
            </button>
          </div>
        </div>
        <div className="absolute left-4 top-4 rounded-full bg-background/90 px-3 py-1.5 text-[10px] font-bold uppercase tracking-[0.12em] text-foreground shadow-sm">Illustrative example</div>
      </div>
      <div className="mt-3 grid grid-cols-4 gap-2" role="group" aria-label="Choose a design example">
        {DESIGN_EXAMPLES.map((example, index) => (
          <button
            key={example.label}
            type="button"
            onClick={() => setActiveIndex(index)}
            aria-label={`Show ${example.label} design example`}
            aria-pressed={index === activeIndex}
            className={cn("overflow-hidden rounded-xl border-2 transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2", index === activeIndex ? "border-primary" : "border-transparent opacity-75 hover:opacity-100")}
            data-testid={`button-gallery-thumb-${index}`}
          >
            <img src={example.src} alt="" className="aspect-square w-full object-cover" />
          </button>
        ))}
      </div>
      <p className="mt-3 text-center text-xs leading-relaxed text-muted-foreground" data-testid="text-gallery-disclaimer">
        {productId === "NFC_STANDEE" ? "Design inspiration only. The pictured businesses and QR codes are not your final design." : "These are standee design examples, shown for inspiration. Your QR PDF is custom configured for your business."}
      </p>
    </div>
  );
}

export default function ProductOffer() {
  const [productId, setProductId] = useState<ProductId>("QR_PDF");
  const [view, setView] = useState<IslandView>("offer");
  const [islandMounted, setIslandMounted] = useState(false);
  const [checkoutOpen, setCheckoutOpen] = useState(false);
  const [catalog, setCatalog] = useState<Catalog | null>(null);
  const [catalogFailed, setCatalogFailed] = useState(false);
  const [islandFailed, setIslandFailed] = useState(false);
  const [islandAttempt, setIslandAttempt] = useState(0);
  const OfferIsland = useMemo(() => {
    void islandAttempt;
    return lazy(() => import("../product-offer/offer-island"));
  }, [islandAttempt]);
  const retryIsland = () => {
    setIslandFailed(false);
    setCatalogFailed(false);
    setCatalog(null);
    setIslandAttempt((n) => n + 1);
  };
  const loadFailed = islandFailed || catalogFailed;

  usePageMeta(PRODUCT_OFFER_META.title, PRODUCT_OFFER_META.description, "/product-offer", view === "status" ? "noindex,nofollow" : undefined);

  useEffect(() => {
    if (loadAttempt()?.orderId) setView("status");
    setIslandMounted(true);
  }, []);

  const products = catalog?.products.length ? catalog.products : FALLBACK_PRODUCTS;
  const product = products.find((p) => p.id === productId) ?? products[0];
  const checkoutReady = !!catalog && catalog.checkoutEnabled && catalog.mode !== "UNAVAILABLE";
  const buyLabel = loadFailed ? "Checkout unavailable" : !islandMounted || !catalog ? "Loading secure checkout…" : checkoutReady ? "Continue to secure checkout" : "Currently unavailable";
  const chooseProduct = (nextProductId: ProductId) => {
    if (nextProductId === productId) return;
    setProductId(nextProductId);
    if (catalog?.mode === "LIVE") {
      trackEvent("qr_product_selected", { product_id: nextProductId });
    }
  };
  const openCheckout = () => {
    if (catalog?.mode === "LIVE") {
      trackEvent("qr_checkout_opened", { product_id: productId });
    }
    setCheckoutOpen(true);
  };

  const island = islandMounted && !islandFailed && (
    <IslandBoundary key={islandAttempt} onError={() => setIslandFailed(true)}>
      <Suspense fallback={view === "status" ? <div className="mx-auto h-80 max-w-2xl animate-pulse rounded-3xl bg-muted" role="status" aria-label="Loading order" /> : null}>
        <OfferIsland
          view={view}
          productId={productId}
          checkoutOpen={checkoutOpen}
          onCheckoutOpenChange={setCheckoutOpen}
          onCatalog={(c, failed) => {
            setCatalog(c);
            setCatalogFailed(failed);
          }}
          onViewChange={(v) => {
            setView(v);
            window.scrollTo({ top: 0 });
          }}
        />
      </Suspense>
    </IslandBoundary>
  );
  const retryPanel = loadFailed && (
    <div className="mt-3 flex flex-col items-center gap-2 text-center" role="alert" data-testid="text-catalog-error">
      <p className="text-xs text-destructive">Checkout could not load. Check your connection and try again.</p>
      <button type="button" onClick={retryIsland} className="min-h-10 rounded-full border border-border bg-background px-4 py-1.5 text-xs font-semibold text-foreground hover:border-primary/50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring" data-testid="button-retry-checkout">Retry</button>
    </div>
  );

  if (view === "status") {
    return <MarketingLayout><section className="review-noise relative min-h-[70dvh] px-5 py-14 sm:py-20"><h1 className="sr-only">Your 5-STAR.AI QR order</h1>{island}{islandFailed && <div className="mx-auto max-w-md">{retryPanel}</div>}</section></MarketingLayout>;
  }

  return (
    <MarketingLayout>
      {catalog?.mode === "TEST" && (
        <div className="border-b border-warning/40 bg-warning/15 px-5 py-2 text-center text-xs font-semibold uppercase tracking-[0.12em] text-foreground" role="status" data-testid="banner-test-mode">
          Test mode. Payments here are simulated and no real money is charged.
        </div>
      )}
      <section className="review-noise relative overflow-hidden bg-background">
        <div className="editorial-grid pointer-events-none absolute inset-0 opacity-25 [mask-image:linear-gradient(to_bottom,black,transparent_78%)]" aria-hidden="true" />
        <div className="relative mx-auto grid max-w-[80rem] gap-9 px-5 py-9 sm:px-8 sm:py-14 lg:grid-cols-[1.05fr_0.95fr] lg:items-start lg:gap-14 lg:px-10 lg:py-16">
          <div className="order-2 lg:order-1">
            <ProductGallery productId={productId} />
          </div>
          <div className="order-1 lg:order-2">
            <div className="flex flex-wrap items-center gap-x-3 gap-y-2 text-xs font-semibold text-foreground/70">
              <span className="inline-flex items-center gap-1.5 rounded-full border border-success/20 bg-success/10 px-3 py-1.5 text-success"><BadgeCheck className="h-4 w-4" /> Made for Indian businesses</span>
              <span className="inline-flex items-center gap-1.5"><ShieldCheck className="h-4 w-4 text-primary" /> Secure checkout with Razorpay</span>
            </div>
            <p className="mt-5 text-[11px] font-bold uppercase tracking-[0.2em] text-primary">A little more trust at your counter</p>
            <h1 className="mt-3 max-w-2xl font-display text-[2.65rem] font-semibold leading-[1.03] tracking-tight text-foreground text-balance sm:text-5xl xl:text-[3.55rem]">
              Make it easy for happy customers to find you.
            </h1>
            <p className="mt-4 max-w-xl text-base leading-relaxed text-muted-foreground sm:text-lg">
              We create a custom review QR for your business, then configure it with you. Choose a print-ready PDF or a tap-and-scan counter standee.
            </p>

            <div className="mt-6 flex flex-wrap gap-3">
              <a href={DEMO_URL} target="_blank" rel="noopener noreferrer" className="inline-flex min-h-11 items-center justify-center gap-2 rounded-full bg-primary px-5 text-sm font-semibold text-primary-foreground transition hover:bg-primary/90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2" data-testid="link-review-demo">
                AI Review Page Demo <ArrowUpRight className="h-4 w-4" aria-hidden="true" />
              </a>
              <a href={WHATSAPP_URL} target="_blank" rel="noopener noreferrer" className="inline-flex min-h-11 items-center justify-center gap-2 rounded-full border border-border bg-card px-5 text-sm font-semibold text-foreground transition hover:border-primary/50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2" data-testid="link-whatsapp-support">
                <MessageSquareLock className="h-4 w-4 text-success" /> WhatsApp +91 82609 58168
              </a>
            </div>

            <div className="mt-8 rounded-[1.5rem] border border-card-border bg-card p-5 shadow-[0_24px_70px_-52px_hsl(var(--foreground)/0.45)] sm:p-6">
              <div className="flex items-start justify-between gap-4">
                <div>
                  <p id="product-choice-label" className="text-xs font-bold uppercase tracking-[0.16em] text-muted-foreground">Choose your format</p>
                  <p className="mt-1 text-sm text-foreground/75">One-time payment, set up by our team.</p>
                </div>
                <span className="hidden rounded-full bg-secondary px-3 py-1 text-[11px] font-semibold text-foreground sm:inline-flex">No subscription</span>
              </div>
              <div role="radiogroup" aria-labelledby="product-choice-label" className="mt-4 grid gap-2 sm:grid-cols-2">
                {products.map((p) => {
                  const active = p.id === productId;
                  const Icon = p.id === "NFC_STANDEE" ? Nfc : QrCode;
                  return (
                    <button
                      key={p.id}
                      type="button"
                      role="radio"
                      aria-checked={active}
                      onClick={() => chooseProduct(p.id)}
                      className={cn("flex min-h-[76px] items-center gap-3 rounded-xl border-2 p-3 text-left transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2", active ? "border-primary bg-primary/5" : "border-border bg-background hover:border-primary/40")}
                      data-testid={`pill-product-${p.id}`}
                    >
                      <span className={cn("grid h-10 w-10 shrink-0 place-items-center rounded-lg", active ? "bg-primary text-primary-foreground" : "bg-secondary text-foreground")}><Icon className="h-5 w-5" /></span>
                      <span className="min-w-0 flex-1">
                        <span className="block text-sm font-bold text-foreground">{p.id === "NFC_STANDEE" ? "NFC + QR standee" : "QR Code PDF"}</span>
                        <span className="mt-0.5 block text-xs text-muted-foreground">{p.id === "NFC_STANDEE" ? "Finished counter display" : "Print it your way"}</span>
                      </span>
                      <span className="shrink-0 text-sm font-bold tabular-nums text-foreground">{formatInr(p.price)}</span>
                    </button>
                  );
                })}
              </div>

              <div className="mt-5 flex items-end justify-between gap-4 border-t border-border pt-4">
                <div>
                  <p className="text-xs font-semibold text-muted-foreground">Your one-time item price</p>
                  <p className="mt-0.5 font-display text-4xl font-semibold tracking-tight text-foreground" data-testid="text-offer-price">{formatInr(product.price)}</p>
                </div>
                {productId === "NFC_STANDEE" && <span className="max-w-[10rem] text-right text-xs font-semibold leading-snug text-primary">QR PDF included with the standee</span>}
              </div>
              {productId === "NFC_STANDEE" ? (
                <p className="mt-2 text-xs leading-relaxed text-muted-foreground" data-testid="text-shipping-note">
                  Razorpay checks PIN-code serviceability and shows delivery details before payment. India only; estimated delivery 7–10 days.
                </p>
              ) : (
                <p className="mt-2 text-xs leading-relaxed text-muted-foreground" data-testid="text-pdf-price-note">
                  Digital soft-copy PDF only. Print it yourself; no delivery address is needed.
                </p>
              )}

              <button
                type="button"
                onClick={openCheckout}
                disabled={!checkoutReady}
                className="mt-5 inline-flex min-h-14 w-full items-center justify-center gap-2 rounded-xl bg-primary px-6 py-3.5 text-base font-bold text-primary-foreground shadow-sm transition hover:-translate-y-0.5 hover:bg-primary/90 disabled:cursor-not-allowed disabled:opacity-60 disabled:hover:translate-y-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
                data-testid="button-buy-now"
              >
                {buyLabel.startsWith("Loading") && <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />}
                {buyLabel}
                {checkoutReady && <ArrowUpRight className="h-4 w-4" aria-hidden="true" />}
              </button>
              {catalog && !checkoutReady && <p className="mt-2 text-center text-xs text-muted-foreground" role="status" data-testid="text-unavailable">{catalog.message}</p>}
              {retryPanel}
              <div className="mt-4 flex items-start gap-2 border-t border-border pt-3 text-[11px] leading-relaxed text-muted-foreground">
                <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-success" />
                <p>Secure payment. Delivery charges are added separately at checkout. Not refundable once your order is confirmed, subject to your rights under applicable law.</p>
              </div>
            </div>
            <div className="mt-4 flex flex-wrap gap-x-5 gap-y-2 text-xs font-medium text-foreground/70">
              <span className="inline-flex items-center gap-1.5"><Check className="h-3.5 w-3.5 text-success" /> Setup handled for you</span>
              <span className="inline-flex items-center gap-1.5"><Check className="h-3.5 w-3.5 text-success" /> Lifetime hosting</span>
              <span className="inline-flex items-center gap-1.5"><Truck className="h-3.5 w-3.5 text-success" /> Standee shipping within India</span>
            </div>
          </div>
        </div>
      </section>

      <section className="mx-auto max-w-[80rem] px-5 py-14 sm:px-8 sm:py-20 lg:px-10" id="features">
        <div className="max-w-xl">
          <p className="text-[11px] font-bold uppercase tracking-[0.2em] text-primary">Useful, not complicated</p>
          <h2 className="mt-3 font-display text-3xl font-semibold tracking-tight text-foreground sm:text-4xl">A thoughtful setup for the way local shops work.</h2>
        </div>
        <div className="mt-9 grid gap-x-10 gap-y-8 sm:grid-cols-2 lg:grid-cols-3">
          {FEATURES.map(({ icon: Icon, title, body }) => (
            <div key={title} className="border-t border-border pt-5">
              <span className="grid h-10 w-10 place-items-center rounded-xl bg-primary/10 text-primary"><Icon className="h-5 w-5" /></span>
              <h3 className="mt-4 text-lg font-semibold text-foreground">{title}</h3>
              <p className="mt-1.5 text-sm leading-relaxed text-muted-foreground">{body}</p>
            </div>
          ))}
        </div>
      </section>

      <section className="border-y border-border bg-card/65">
        <div className="mx-auto grid max-w-[80rem] gap-8 px-5 py-12 sm:px-8 md:grid-cols-2 lg:px-10 lg:py-14">
          <div className="rounded-2xl border border-card-border bg-background p-6 sm:p-7">
            <span className="grid h-11 w-11 place-items-center rounded-xl bg-primary/10 text-primary"><FileText className="h-5 w-5" /></span>
            <h2 className="mt-4 font-display text-2xl font-semibold text-foreground">QR Code PDF <span className="text-primary">₹999</span></h2>
            <p className="mt-2 text-sm leading-relaxed text-muted-foreground">A custom, print-ready QR configured for your shop. Print locally and place it on your counter, menu or bill. It is not automatically emailed; our team contacts you after purchase.</p>
          </div>
          <div className="rounded-2xl border border-card-border bg-background p-6 sm:p-7">
            <span className="grid h-11 w-11 place-items-center rounded-xl bg-accent/15 text-accent"><Nfc className="h-5 w-5" /></span>
            <h2 className="mt-4 font-display text-2xl font-semibold text-foreground">NFC + QR standee <span className="text-primary">₹1,799</span></h2>
            <p className="mt-2 text-sm leading-relaxed text-muted-foreground">A finished counter standee customers can scan or tap. Razorpay checks PIN-code coverage and shows the delivery fee before payment. India only, estimated delivery 7–10 days. Includes your QR PDF.</p>
          </div>
        </div>
      </section>

      <section className="mx-auto max-w-[80rem] px-5 py-14 sm:px-8 sm:py-20 lg:px-10" id="how-it-works">
        <div className="flex flex-col justify-between gap-5 sm:flex-row sm:items-end">
          <div>
            <p className="text-[11px] font-bold uppercase tracking-[0.2em] text-primary">Simple from first click</p>
            <h2 className="mt-3 font-display text-3xl font-semibold tracking-tight text-foreground sm:text-4xl">Your QR, made with you.</h2>
          </div>
          <a href={DEMO_URL} target="_blank" rel="noopener noreferrer" className="inline-flex min-h-10 items-center gap-2 text-sm font-semibold text-primary underline decoration-primary/40 underline-offset-4 hover:decoration-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring" data-testid="link-how-demo">AI Review Page Demo <ArrowUpRight className="h-4 w-4" /></a>
        </div>
        <ol className="mt-8 grid gap-4 md:grid-cols-3">
          {[
            { icon: Search, t: "Tell us about your business", b: "Our team confirms your Google Business details with you and fixes anything missing." },
            { icon: ShieldCheck, t: "Pay securely once", b: "Razorpay shows your final item and delivery amount before you approve payment." },
            { icon: BadgeCheck, t: "We configure your QR", b: "Our team contacts you to create the design. Nothing is generated or emailed automatically." },
          ].map(({ icon: Icon, t, b }, i) => (
            <li key={t} className="rounded-2xl border border-card-border bg-card p-6">
              <span className="flex items-center justify-between"><span className="font-display text-sm font-semibold text-primary">0{i + 1}</span><Icon className="h-5 w-5 text-foreground/80" /></span>
              <h3 className="mt-5 text-lg font-semibold text-foreground">{t}</h3>
              <p className="mt-1.5 text-sm leading-relaxed text-muted-foreground">{b}</p>
            </li>
          ))}
        </ol>
        <div className="mt-8 rounded-2xl bg-[#222b39] p-6 text-[#f8f4eb] sm:flex sm:items-center sm:justify-between sm:gap-8 sm:p-8">
          <div>
            <p className="text-[10px] font-bold uppercase tracking-[0.18em] text-[#e7b79d]">Need a hand deciding?</p>
            <h3 className="mt-2 font-display text-2xl font-semibold">Ask us before you order.</h3>
            <p className="mt-1 text-sm text-white/70">We’re happy to help you choose the right format for your counter.</p>
          </div>
          <a href={WHATSAPP_URL} target="_blank" rel="noopener noreferrer" className="mt-5 inline-flex min-h-12 shrink-0 items-center justify-center gap-2 rounded-full bg-[#f8f4eb] px-5 text-sm font-bold text-[#222b39] transition hover:-translate-y-0.5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white sm:mt-0" data-testid="link-whatsapp-cta">WhatsApp +91 82609 58168 <ArrowUpRight className="h-4 w-4" /></a>
        </div>
      </section>
      {island}
    </MarketingLayout>
  );
}
