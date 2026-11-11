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
  "Standard QR PDF included with NFC standee",
];

type GalleryExample = {
  src: string;
  srcSet?: string;
  sizes?: string;
  thumbnailSrc?: string;
  thumbnailSrcSet?: string;
  thumbnailSizes?: string;
  alt: string;
  label: string;
};

function standeeExample(name: string, alt: string, label: string): GalleryExample {
  const base = `/product-offer/standee-examples/${name}`;
  return {
    src: `${base}-720.webp`,
    srcSet: `${base}-720.webp 720w, ${base}-1200.webp 1200w`,
    sizes: "(min-width: 768px) 512px, 92vw",
    thumbnailSrc: `${base}-160.webp`,
    thumbnailSrcSet: `${base}-160.webp 160w, ${base}-320.webp 320w`,
    thumbnailSizes: "(min-width: 640px) 118px, 22vw",
    alt,
    label,
  };
}

const STANDEE_EXAMPLES: GalleryExample[] = [
  standeeExample("mirchi-masala", "Illustrative NFC standee for an Indian restaurant", "Restaurant"),
  standeeExample("blush-glow", "Illustrative NFC standee for a beauty salon", "Beauty salon"),
  standeeExample("brightsmile", "Illustrative NFC standee for a dental practice", "Dental practice"),
  standeeExample("fitzone", "Illustrative NFC standee for a fitness business", "Fitness studio"),
];

const QR_PDF_EXAMPLES: GalleryExample[] = [
  {
    src: "/product-offer/qr-pdf-examples/icon-fitness-800.webp",
    srcSet: "/product-offer/qr-pdf-examples/icon-fitness-400.webp 400w, /product-offer/qr-pdf-examples/icon-fitness-800.webp 800w, /product-offer/qr-pdf-examples/icon-fitness.webp 1200w",
    sizes: "(min-width: 640px) 248px, 44vw",
    alt: "Example standard QR PDF for ICON Fitness; not a buyer-specific QR",
    label: "ICON Fitness",
  },
  {
    src: "/product-offer/qr-pdf-examples/mirchi-masala-800.webp",
    srcSet: "/product-offer/qr-pdf-examples/mirchi-masala-400.webp 400w, /product-offer/qr-pdf-examples/mirchi-masala-800.webp 800w, /product-offer/qr-pdf-examples/mirchi-masala.webp 1200w",
    sizes: "(min-width: 640px) 248px, 44vw",
    alt: "Example standard QR PDF for Mirchi Masala; not a buyer-specific QR",
    label: "Mirchi Masala",
  },
  {
    src: "/product-offer/qr-pdf-examples/diva-beauty-800.webp",
    srcSet: "/product-offer/qr-pdf-examples/diva-beauty-400.webp 400w, /product-offer/qr-pdf-examples/diva-beauty-800.webp 800w, /product-offer/qr-pdf-examples/diva-beauty.webp 1200w",
    sizes: "(min-width: 640px) 248px, 44vw",
    alt: "Example standard QR PDF for Diva Beauty Salon; not a buyer-specific QR",
    label: "Diva Beauty Salon",
  },
  {
    src: "/product-offer/qr-pdf-examples/smilex-dental-800.webp",
    srcSet: "/product-offer/qr-pdf-examples/smilex-dental-400.webp 400w, /product-offer/qr-pdf-examples/smilex-dental-800.webp 800w, /product-offer/qr-pdf-examples/smilex-dental.webp 1200w",
    sizes: "(min-width: 640px) 248px, 44vw",
    alt: "Example standard QR PDF for SmileX Dental Clinic; not a buyer-specific QR",
    label: "SmileX Dental Clinic",
  },
];

const DEMO_URL = "https://5-star.ai/r/1CbS9esanN";
const WHATSAPP_URL = "https://wa.me/918260958168";

function ProductGallery({ productId }: { productId: ProductId }) {
  const [activeIndex, setActiveIndex] = useState(0);
  const isPdf = productId === "QR_PDF";
  const examples = isPdf ? QR_PDF_EXAMPLES : STANDEE_EXAMPLES;
  const active = examples[activeIndex];
  const go = (direction: number) => setActiveIndex((index) => (index + direction + examples.length) % examples.length);
  useEffect(() => setActiveIndex(0), [productId]);

  if (isPdf) {
    return (
      <div className="mx-auto w-[92%] max-w-[32rem]" data-testid="gallery-product">
        <div className="grid grid-cols-2 gap-3 sm:gap-4" data-testid="qr-pdf-product-grid">
          {QR_PDF_EXAMPLES.map((example, index) => (
            <article
              key={example.label}
              className="overflow-hidden rounded-2xl border border-card-border bg-card shadow-sm"
              data-testid={`qr-pdf-product-card-${index}`}
            >
              <div className="aspect-[4/5] bg-white p-2.5 sm:p-3">
                <img
                  src={example.src}
                  srcSet={example.srcSet}
                  sizes={example.sizes}
                  alt={example.alt}
                  loading={index === 0 ? "eager" : "lazy"}
                  fetchPriority={index === 0 ? "high" : "low"}
                  decoding="async"
                  className="h-full w-full object-contain drop-shadow-[0_8px_12px_rgba(0,0,0,0.12)]"
                />
              </div>
              <p className="truncate border-t border-card-border px-3 py-2 text-center text-xs font-semibold text-foreground sm:text-sm">
                {example.label}
              </p>
            </article>
          ))}
        </div>
        <p className="mt-3 text-center text-xs leading-relaxed text-muted-foreground" data-testid="text-gallery-note">
           Examples only. Both products include the same standard QR PDF with your business name and review link. The ₹1,799 order also includes the NFC standee.
        </p>
      </div>
    );
  }

  return (
    <div className="mx-auto w-[92%] max-w-[32rem]" data-testid="gallery-product">
      <div className="relative overflow-hidden rounded-[1.7rem] border border-card-border bg-[#e9e4d9] shadow-[0_24px_70px_-36px_hsl(var(--foreground)/0.36)]">
        <img
          src={active.src}
          srcSet={active.srcSet}
          sizes={active.sizes}
          alt={active.alt}
          loading="eager"
          fetchPriority="high"
          decoding="async"
          className={cn(
            "w-full",
            isPdf ? "aspect-[4/5] bg-white object-contain" : "aspect-[9/8] object-fill sm:aspect-square",
          )}
          data-testid={`img-gallery-${activeIndex}`}
        />
        <div
          className={cn(
            "flex items-center justify-between gap-3",
            isPdf
              ? "border-t border-card-border bg-background px-4 py-3 text-foreground"
              : "absolute inset-x-0 bottom-0 items-end bg-gradient-to-t from-[#171b22]/80 via-[#171b22]/35 to-transparent p-4 pt-12 text-white sm:p-5 sm:pt-16",
          )}
          data-testid="gallery-controls"
        >
          <div>
            <span className={cn("text-[10px] font-bold uppercase tracking-[0.14em]", isPdf ? "text-muted-foreground" : "text-white/75")}>
              Example {activeIndex + 1} of 4
            </span>
            <p className="mt-1 font-display text-lg font-semibold sm:text-xl">{active.label}</p>
          </div>
          <div className="flex gap-2">
            <button
              type="button"
              onClick={() => go(-1)}
              aria-label="Previous standee example"
              className={cn(
                "grid h-10 w-10 place-items-center rounded-full border transition focus-visible:outline-none focus-visible:ring-2",
                isPdf
                  ? "border-card-border bg-background text-foreground hover:bg-muted focus-visible:ring-ring"
                  : "border-white/40 bg-white/15 text-white backdrop-blur hover:bg-white/30 focus-visible:ring-white",
              )}
              data-testid="button-gallery-previous"
            >
              <ChevronLeft className="h-5 w-5" />
            </button>
            <button
              type="button"
              onClick={() => go(1)}
              aria-label="Next standee example"
              className={cn(
                "grid h-10 w-10 place-items-center rounded-full border transition focus-visible:outline-none focus-visible:ring-2",
                isPdf
                  ? "border-card-border bg-background text-foreground hover:bg-muted focus-visible:ring-ring"
                  : "border-white/40 bg-white/15 text-white backdrop-blur hover:bg-white/30 focus-visible:ring-white",
              )}
              data-testid="button-gallery-next"
            >
              <ChevronRight className="h-5 w-5" />
            </button>
          </div>
        </div>
      </div>
      <div className="mt-3 grid grid-cols-4 gap-2" role="group" aria-label="Choose a standee example">
        {examples.map((example, index) => (
          <button
            key={example.label}
            type="button"
            onClick={() => setActiveIndex(index)}
            aria-label={`Show ${example.label} standee example`}
            aria-pressed={index === activeIndex}
            className={cn("overflow-hidden rounded-xl border-2 transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2", index === activeIndex ? "border-primary" : "border-transparent opacity-75 hover:opacity-100")}
            data-testid={`button-gallery-thumb-${index}`}
          >
             <img
               src={example.thumbnailSrc ?? example.src}
               srcSet={example.thumbnailSrcSet}
               sizes={example.thumbnailSizes}
               alt=""
               loading="lazy"
                fetchPriority="low"
               decoding="async"
               className={cn(
                 "w-full",
                 isPdf ? "aspect-[3/4] bg-white object-contain" : "aspect-square object-cover",
               )}
             />
          </button>
        ))}
      </div>
      <p className="mt-3 text-center text-xs leading-relaxed text-muted-foreground" data-testid="text-gallery-note">
        {isPdf
          ? "Examples only. Both products include the same standard QR PDF with your business name and review link. The ₹1,799 order also includes the NFC standee."
          : "Illustrative standee examples. The ₹1,799 order includes an NFC standee and the same standard QR PDF personalized with your business name and review link."}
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
  const checkoutReady = !!catalog && catalog.checkoutEnabled && catalog.mode !== "UNAVAILABLE";
  const buyLabel = loadFailed ? "Checkout unavailable" : !islandMounted || !catalog ? "Loading secure checkout…" : "Buy now";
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
        <div className="mx-auto grid max-w-[80rem] gap-4 px-4 py-4 sm:gap-7 sm:px-8 sm:py-12 lg:grid-cols-[1.05fr_0.95fr] lg:items-start lg:gap-12 lg:px-10 lg:py-14">
          <div className="order-1 lg:col-start-1 lg:row-span-3">
            <ProductGallery productId={productId} />
          </div>
          <div className="order-2 lg:col-start-2 lg:row-start-1">
            <h1 className="sr-only max-w-2xl font-display text-[2.35rem] font-semibold leading-[1.05] tracking-tight text-foreground text-balance lg:not-sr-only sm:text-5xl xl:text-[3.55rem]">
              Make it easy for happy customers to find you.
            </h1>
            <p className="mt-3 hidden max-w-xl text-sm leading-relaxed text-muted-foreground sm:mt-4 sm:text-base lg:block">
              Choose the standard QR PDF for ₹999, or get the same personalized PDF with an NFC standee for ₹1,799.
            </p>
          </div>
          <div className="order-3 grid grid-cols-2 gap-2 lg:col-start-2 lg:row-start-2" data-testid="product-quick-links">
            <a href={DEMO_URL} target="_blank" rel="noopener noreferrer" className="inline-flex min-h-11 min-w-0 items-center justify-center gap-1.5 whitespace-nowrap rounded-full bg-primary px-2.5 text-xs font-semibold text-primary-foreground transition hover:bg-primary/90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 sm:px-5 sm:text-sm" data-testid="link-review-demo">
              Review demo <ArrowUpRight className="h-4 w-4 shrink-0" aria-hidden="true" />
            </a>
            <a href={WHATSAPP_URL} target="_blank" rel="noopener noreferrer" className="inline-flex min-h-11 min-w-0 items-center justify-center gap-1.5 whitespace-nowrap rounded-full border border-border bg-card px-2.5 text-xs font-semibold text-foreground transition hover:border-primary/50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 sm:px-5 sm:text-sm" data-testid="link-whatsapp-support">
              <MessageSquareLock className="h-4 w-4 shrink-0 text-success" /> WhatsApp support
            </a>
          </div>
          <div className="order-4 rounded-2xl border border-card-border bg-card p-3 sm:p-6 lg:col-start-2 lg:row-start-3">
            <div role="radiogroup" aria-label="Choose PDF or NFC standee" className="grid grid-cols-2 gap-2 sm:gap-3" data-testid="product-choice-group">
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
                    className={cn("flex min-h-[88px] flex-col items-center justify-center gap-1.5 rounded-xl border-2 p-2 text-center transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 sm:min-h-24 sm:p-3", active ? "border-primary bg-primary/5" : "border-border bg-background hover:border-primary/40")}
                    data-testid={`pill-product-${p.id}`}
                  >
                    <span className={cn("grid h-8 w-8 place-items-center rounded-lg", active ? "bg-primary text-primary-foreground" : "bg-secondary text-foreground")}><Icon className="h-4 w-4" /></span>
                    <span className="text-xs font-bold text-foreground sm:text-sm">{p.id === "NFC_STANDEE" ? "NFC Standee" : "Standard QR PDF"}</span>
                    <span className="text-xs font-bold tabular-nums text-foreground">{formatInr(p.price)}</span>
                  </button>
                );
              })}
            </div>
            <p className="mt-3 text-center text-xs leading-relaxed text-muted-foreground" data-testid="text-product-delivery-copy">
              {productId === "QR_PDF"
                ? "Automatically generated standard-layout PDF, personalized with your business name and review link."
                : "NFC standee plus the same automatically generated, personalized standard QR PDF."}
            </p>
            <button
              type="button"
              onClick={openCheckout}
              disabled={!checkoutReady}
              className="mt-3 inline-flex min-h-14 w-full items-center justify-center gap-2 rounded-xl bg-primary px-6 py-3.5 text-base font-bold text-primary-foreground shadow-sm transition hover:-translate-y-0.5 hover:bg-primary/90 disabled:cursor-not-allowed disabled:opacity-60 disabled:hover:translate-y-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
              data-testid="button-buy-now"
            >
              {buyLabel.startsWith("Loading") && <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />}
              {buyLabel}
              {checkoutReady && <ArrowUpRight className="h-4 w-4" aria-hidden="true" />}
            </button>
            {catalog && !checkoutReady && <p className="mt-2 text-center text-xs text-muted-foreground" role="status" data-testid="text-unavailable">{catalog.message}</p>}
            {retryPanel}
            <div className="mt-3 flex items-start gap-2 border-t border-border pt-3 text-[11px] leading-relaxed text-muted-foreground">
              <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-success" />
              <p>Secure payment. Shipping is shown at checkout. No refund after order confirmation, subject to applicable law.</p>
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
