import { Component, lazy, Suspense, useEffect, useMemo, useState, type ReactNode } from "react";
import type { ProductOffer as Catalog } from "@workspace/api-client-react";
import {
  ArrowUpRight,
  Check,
  ChevronLeft,
  ChevronRight,
  Loader2,
  MessageSquareLock,
  Nfc,
  QrCode,
  ShieldCheck,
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
  "Digital business card",
  "Unlimited AI-assisted Google review drafts",
  "Private Feedback Management",
  "One-time payment",
  "Lifetime hosting and customer support",
  "SEO keywords",
  "Google Search visibility support",
  "QR Code PDF included with NFC standee",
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
          loading="lazy"
          decoding="async"
          className="aspect-[4/3] w-full object-cover sm:aspect-square"
          data-testid={`img-gallery-${activeIndex}`}
        />
        <div className="absolute inset-x-0 bottom-0 flex items-end justify-between gap-3 bg-gradient-to-t from-[#171b22]/80 via-[#171b22]/35 to-transparent p-4 pt-12 text-white sm:p-5 sm:pt-16">
          <div>
            <span className="text-[10px] font-bold uppercase tracking-[0.14em] text-white/75">Example {activeIndex + 1} of 4</span>
            <p className="mt-1 font-display text-lg font-semibold sm:text-xl">{active.label}</p>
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
             <img src={example.src} alt="" loading="lazy" decoding="async" className="aspect-square w-full object-cover" />
          </button>
        ))}
      </div>
      <p className="mt-3 text-center text-xs leading-relaxed text-muted-foreground" data-testid="text-gallery-disclaimer">
        {productId === "NFC_STANDEE" ? "Examples only. Your standee is custom designed after purchase." : "Standee examples. Your QR PDF is custom configured after purchase."}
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
        <div className="mx-auto grid max-w-[80rem] gap-7 px-4 py-7 sm:px-8 sm:py-12 lg:grid-cols-[1.05fr_0.95fr] lg:items-start lg:gap-12 lg:px-10 lg:py-14">
          <div className="order-2 lg:order-1">
            <ProductGallery productId={productId} />
          </div>
          <div className="order-1 lg:order-2">
            <h1 className="max-w-2xl font-display text-[2.35rem] font-semibold leading-[1.05] tracking-tight text-foreground text-balance sm:text-5xl xl:text-[3.55rem]">
              Make it easy for happy customers to find you.
            </h1>
            <p className="mt-3 max-w-xl text-sm leading-relaxed text-muted-foreground sm:mt-4 sm:text-base">
              Get a custom Google review QR for your business. Choose a print-ready PDF or a tap-and-scan NFC standee.
            </p>

            <div className="mt-5 grid gap-2 sm:flex sm:flex-wrap sm:gap-3">
              <a href={DEMO_URL} target="_blank" rel="noopener noreferrer" className="inline-flex min-h-11 w-full items-center justify-center gap-2 rounded-full bg-primary px-5 text-sm font-semibold text-primary-foreground transition hover:bg-primary/90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 sm:w-auto" data-testid="link-review-demo">
                AI Review Page Demo <ArrowUpRight className="h-4 w-4" aria-hidden="true" />
              </a>
              <a href={WHATSAPP_URL} target="_blank" rel="noopener noreferrer" className="inline-flex min-h-11 w-full items-center justify-center gap-2 rounded-full border border-border bg-card px-5 text-sm font-semibold text-foreground transition hover:border-primary/50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 sm:w-auto" data-testid="link-whatsapp-support">
                <MessageSquareLock className="h-4 w-4 text-success" /> WhatsApp +91 82609 58168
              </a>
            </div>

            <div className="mt-6 rounded-2xl border border-card-border bg-card p-4 sm:mt-8 sm:p-6">
              <p id="product-choice-label" className="text-xs font-bold uppercase tracking-[0.16em] text-muted-foreground">Choose your format</p>
              <p className="mt-1 text-sm text-foreground/75">One-time payment, set up by our team.</p>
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
          </div>
        </div>
      </section>

      <section className="mx-auto max-w-[80rem] px-4 py-8 sm:px-8 sm:py-10 lg:px-10" id="features">
        <h2 className="font-display text-2xl font-semibold tracking-tight text-foreground sm:text-3xl">Features included</h2>
        <ul className="mt-4 grid gap-2 sm:grid-cols-2 lg:grid-cols-4" data-testid="features-checklist">
          {FEATURES.map((feature) => (
            <li key={feature} className="flex min-h-12 items-center gap-3 rounded-xl border border-border bg-card px-3 py-2.5 text-sm font-medium text-foreground">
              <span className="grid h-5 w-5 shrink-0 place-items-center rounded-full bg-success/10 text-success">
                <Check className="h-3.5 w-3.5" aria-hidden="true" />
              </span>
              <span>{feature}</span>
            </li>
          ))}
        </ul>
        <p className="mt-3 text-xs text-muted-foreground">Google rankings and review outcomes are not guaranteed.</p>
      </section>
      {island}
    </MarketingLayout>
  );
}
