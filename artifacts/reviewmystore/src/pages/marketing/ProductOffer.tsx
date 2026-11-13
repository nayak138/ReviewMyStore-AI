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
} from "lucide-react";
import { MarketingLayout } from "./layout";
import { usePageMeta } from "./use-page-meta";
import { PRODUCT_OFFER_META } from "./route-meta";
import { FALLBACK_PRODUCTS, formatInr, loadAttempt, type ProductId } from "../product-offer/offer-model";
import type { IslandView } from "../product-offer/offer-island";
import { RazorpayOfferWidget } from "../product-offer/razorpay-offer-widget";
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
  "Digital Business Card",
  "Unlimited AI Google Reviews",
  "Negative Review Blocker",
  "One-Time Payment",
  "Lifetime WhatsApp Support",
  "SEO Keywords",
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
  standeeExample("blush-glow", "Illustrative NFC standee for a beauty salon", "Beauty Salon"),
  standeeExample("brightsmile", "Illustrative NFC standee for a dental practice", "Dental Practice"),
  standeeExample("fitzone", "Illustrative NFC standee for a fitness business", "Fitness Studio"),
];

const QR_PDF_EXAMPLES: GalleryExample[] = [
  {
    src: "/product-offer/qr-pdf-examples/icon-fitness-800.webp",
    srcSet: "/product-offer/qr-pdf-examples/icon-fitness-400.webp 400w, /product-offer/qr-pdf-examples/icon-fitness-800.webp 800w, /product-offer/qr-pdf-examples/icon-fitness.webp 1200w",
    sizes: "(min-width: 640px) 248px, 44vw",
    thumbnailSrc: "/product-offer/qr-pdf-examples/icon-fitness-400.webp",
    thumbnailSrcSet: "/product-offer/qr-pdf-examples/icon-fitness-400.webp 400w, /product-offer/qr-pdf-examples/icon-fitness-800.webp 800w",
    thumbnailSizes: "(min-width: 640px) 118px, 22vw",
    alt: "Example standard QR PDF for ICON Fitness; not a buyer-specific QR",
    label: "ICON Fitness",
  },
  {
    src: "/product-offer/qr-pdf-examples/mirchi-masala-800.webp",
    srcSet: "/product-offer/qr-pdf-examples/mirchi-masala-400.webp 400w, /product-offer/qr-pdf-examples/mirchi-masala-800.webp 800w, /product-offer/qr-pdf-examples/mirchi-masala.webp 1200w",
    sizes: "(min-width: 640px) 248px, 44vw",
    thumbnailSrc: "/product-offer/qr-pdf-examples/mirchi-masala-400.webp",
    thumbnailSrcSet: "/product-offer/qr-pdf-examples/mirchi-masala-400.webp 400w, /product-offer/qr-pdf-examples/mirchi-masala-800.webp 800w",
    thumbnailSizes: "(min-width: 640px) 118px, 22vw",
    alt: "Example standard QR PDF for Mirchi Masala; not a buyer-specific QR",
    label: "Mirchi Masala",
  },
  {
    src: "/product-offer/qr-pdf-examples/diva-beauty-800.webp",
    srcSet: "/product-offer/qr-pdf-examples/diva-beauty-400.webp 400w, /product-offer/qr-pdf-examples/diva-beauty-800.webp 800w, /product-offer/qr-pdf-examples/diva-beauty.webp 1200w",
    sizes: "(min-width: 640px) 248px, 44vw",
    thumbnailSrc: "/product-offer/qr-pdf-examples/diva-beauty-400.webp",
    thumbnailSrcSet: "/product-offer/qr-pdf-examples/diva-beauty-400.webp 400w, /product-offer/qr-pdf-examples/diva-beauty-800.webp 800w",
    thumbnailSizes: "(min-width: 640px) 118px, 22vw",
    alt: "Example standard QR PDF for Diva Beauty Salon; not a buyer-specific QR",
    label: "Diva Beauty Salon",
  },
  {
    src: "/product-offer/qr-pdf-examples/smilex-dental-800.webp",
    srcSet: "/product-offer/qr-pdf-examples/smilex-dental-400.webp 400w, /product-offer/qr-pdf-examples/smilex-dental-800.webp 800w, /product-offer/qr-pdf-examples/smilex-dental.webp 1200w",
    sizes: "(min-width: 640px) 248px, 44vw",
    thumbnailSrc: "/product-offer/qr-pdf-examples/smilex-dental-400.webp",
    thumbnailSrcSet: "/product-offer/qr-pdf-examples/smilex-dental-400.webp 400w, /product-offer/qr-pdf-examples/smilex-dental-800.webp 800w",
    thumbnailSizes: "(min-width: 640px) 118px, 22vw",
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

  return (
    <div className="mx-auto w-full max-w-[32rem] lg:sticky lg:top-24" data-testid="gallery-product">
      <div className="relative overflow-hidden rounded-lg border border-surface-tint-border bg-surface-tint shadow-[0_18px_40px_-28px_hsl(var(--primary)/0.55)]">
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
            isPdf ? "aspect-[4/5] bg-card object-contain" : "aspect-[9/8] object-fill sm:aspect-square",
          )}
          data-testid={`img-gallery-${activeIndex}`}
        />
        <div
          className={cn(
            "flex items-center justify-between gap-3",
            isPdf
              ? "border-t border-surface-tint-border bg-card px-4 py-3 text-foreground"
              : "absolute inset-x-0 bottom-0 items-end bg-gradient-to-t from-[#171b22]/80 via-[#171b22]/35 to-transparent p-4 pt-12 text-white sm:p-5 sm:pt-16",
          )}
          data-testid="gallery-controls"
        >
          <div>
            <span className={cn("text-[10px] font-bold uppercase tracking-[0.14em]", isPdf ? "text-primary" : "text-white/80")}>
              Example {activeIndex + 1} of 4
            </span>
            <p className="mt-1 font-display text-lg font-semibold sm:text-xl">{active.label}</p>
          </div>
          <div className="flex gap-2">
            <button
              type="button"
              onClick={() => go(-1)}
              aria-label={`Previous ${isPdf ? "QR PDF" : "standee"} example`}
              className={cn(
                "grid h-11 w-11 place-items-center rounded-full border transition duration-150 active:scale-95 focus-visible:outline-none focus-visible:ring-2",
                isPdf
                  ? "border-surface-tint-border bg-surface-tint text-primary hover:bg-primary hover:text-primary-foreground focus-visible:ring-ring"
                  : "border-white/40 bg-white/15 text-white backdrop-blur hover:bg-white/30 focus-visible:ring-white",
              )}
              data-testid="button-gallery-previous"
            >
              <ChevronLeft className="h-5 w-5" />
            </button>
            <button
              type="button"
              onClick={() => go(1)}
              aria-label={`Next ${isPdf ? "QR PDF" : "standee"} example`}
              className={cn(
                "grid h-11 w-11 place-items-center rounded-full border transition duration-150 active:scale-95 focus-visible:outline-none focus-visible:ring-2",
                isPdf
                  ? "border-surface-tint-border bg-surface-tint text-primary hover:bg-primary hover:text-primary-foreground focus-visible:ring-ring"
                  : "border-white/40 bg-white/15 text-white backdrop-blur hover:bg-white/30 focus-visible:ring-white",
              )}
              data-testid="button-gallery-next"
            >
              <ChevronRight className="h-5 w-5" />
            </button>
          </div>
        </div>
      </div>
      <div className="mt-3 grid grid-cols-4 gap-2" role="group" aria-label={`Choose a ${isPdf ? "QR PDF" : "standee"} example`}>
        {examples.map((example, index) => (
          <button
            key={example.label}
            type="button"
            onClick={() => setActiveIndex(index)}
            aria-label={`Show ${example.label} ${isPdf ? "QR PDF" : "standee"} example`}
            aria-pressed={index === activeIndex}
            className={cn("overflow-hidden rounded-md border-2 bg-surface-tint transition duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2", index === activeIndex ? "border-primary shadow-[0_0_0_3px_hsl(var(--primary)/0.18)]" : "border-border opacity-80 hover:opacity-100 hover:border-primary/50")}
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
                 isPdf ? "aspect-[3/4] bg-card object-contain" : "aspect-square object-cover",
               )}
             />
          </button>
        ))}
      </div>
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
  const promotion = catalog?.promotion?.code === "SAVE200" ? catalog.promotion : null;
  const nativeOffer = catalog?.affordabilityOffer;
  const selectedProduct = products.find(p => p.id === productId) ?? products[0];
  const pdfPrice = products.find(p => p.id === "QR_PDF")?.price ?? 99900;
  const standeePrice = products.find(p => p.id === "NFC_STANDEE")?.price ?? 179900;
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
      <button type="button" onClick={retryIsland} className="min-h-10 rounded-md border border-border bg-background px-4 py-1.5 text-xs font-semibold text-foreground hover:border-primary/50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring" data-testid="button-retry-checkout">Retry</button>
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
      <section className="relative bg-background">
        <div className="mx-auto grid max-w-[80rem] gap-4 px-4 py-4 sm:gap-7 sm:px-8 sm:py-12 lg:grid-cols-[1.05fr_0.95fr] lg:grid-rows-[auto_auto_1fr] lg:items-start lg:gap-y-5 lg:gap-12 lg:px-10 lg:py-14">
          <div className="order-1 lg:col-start-1 lg:row-span-3">
            <ProductGallery productId={productId} />
          </div>
          <div className="order-2 lg:col-start-2 lg:row-start-1">
            <h1 className="sr-only max-w-2xl font-display text-[2.35rem] font-semibold leading-[1.05] tracking-tight text-primary text-balance lg:not-sr-only sm:text-5xl xl:text-[3.55rem]">
              Make it easy for happy customers to find you.
            </h1>
            <p className="mt-3 hidden max-w-xl text-sm leading-relaxed text-muted-foreground sm:mt-4 sm:text-base lg:block">
              {promotion
                ? "Get ₹200 off with SAVE200 at Razorpay Checkout: the QR PDF is ₹799, or the NFC standee is ₹1,799 plus ₹100 shipping."
                : `Choose the standard QR PDF for ${formatInr(pdfPrice)}, or get the same personalized PDF with an NFC standee for ${formatInr(standeePrice)} plus ₹100 shipping.`}
            </p>
            <h2
              className="mx-auto mt-1 max-w-2xl border-l-4 border-star pl-3 text-left font-display text-[1.2rem] font-semibold leading-snug tracking-tight text-foreground text-balance sm:text-2xl lg:mx-0 lg:mt-5 xl:text-[1.7rem]"
              data-testid="selected-product-name"
            >
              {productId === "QR_PDF"
                ? "Unlimited AI Google Reviews QR (Only PDF File, Print Yourself)"
                : "Unlimited AI Google Reviews QR Scan & NFC Tap Table Standee"}
            </h2>
          </div>
          <div className="order-3 grid grid-cols-2 gap-2 lg:col-start-2 lg:row-start-2" data-testid="product-quick-links">
            <a href={DEMO_URL} target="_blank" rel="noopener noreferrer" className="inline-flex min-h-11 min-w-0 items-center justify-center gap-1.5 whitespace-normal text-center leading-tight rounded-md bg-primary px-2.5 text-sm font-semibold text-primary-foreground transition duration-150 hover:bg-primary/90 active:scale-[0.98] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 sm:px-5 sm:text-sm sm:whitespace-nowrap" data-testid="link-review-demo">
              <span>AI Google Review Demo</span> <ArrowUpRight className="h-4 w-4 shrink-0" aria-hidden="true" />
            </a>
            <a href={WHATSAPP_URL} target="_blank" rel="noopener noreferrer" className="inline-flex min-h-11 min-w-0 items-center justify-center gap-1.5 whitespace-nowrap rounded-md border border-success/45 bg-success/10 px-2.5 text-sm font-semibold text-foreground transition duration-150 hover:bg-success/15 active:scale-[0.98] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 sm:px-5 sm:text-sm" data-testid="link-whatsapp-support">
              <MessageSquareLock className="h-4 w-4 shrink-0 text-success" /> WhatsApp Support
            </a>
          </div>
          <div className="order-4 rounded-lg border border-card-border bg-card p-3 shadow-[0_1px_2px_hsl(var(--foreground)/0.06)] sm:p-5 lg:col-start-2 lg:row-start-3">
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
                    className={cn("flex relative min-h-[112px] flex-col items-center justify-center gap-2 rounded-md border-2 p-2.5 text-center transition duration-150 active:scale-[0.98] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 sm:gap-2.5 sm:p-3", promotion ? "min-h-[142px] sm:min-h-36" : "sm:min-h-28", active ? "border-primary bg-surface-tint" : "border-border bg-background hover:border-primary/50")}
                    data-testid={`pill-product-${p.id}`}
                  >
                    {active && <span className="absolute right-1.5 top-1.5 grid h-5 w-5 place-items-center rounded-full bg-primary text-primary-foreground" aria-hidden="true"><Check className="h-3 w-3" strokeWidth={3} /></span>}
                    <span className={cn("grid h-8 w-8 place-items-center rounded-md", active ? "bg-primary text-primary-foreground" : "bg-muted text-muted-foreground")}><Icon className="h-4 w-4" aria-hidden="true" /></span>
                    <span className="text-xs font-bold text-foreground sm:text-sm">{p.id === "NFC_STANDEE" ? "NFC Standee" : "Standard QR PDF"}</span>
                    <span className={cn("text-lg font-extrabold tabular-nums leading-none sm:text-xl", active ? "text-foreground" : "text-foreground/80", promotion && "text-sm text-muted-foreground line-through sm:text-base")} data-testid={`text-product-price-${p.id}`}>
                      {formatInr(p.price)}
                    </span>
                    {promotion && (
                      <span className={cn("text-xl font-extrabold tabular-nums leading-none sm:text-2xl", active ? "text-success" : "text-foreground")} data-testid={`text-product-sale-price-${p.id}`}>
                        {formatInr(p.price - promotion.discountAmount)}
                      </span>
                    )}
                    {promotion && p.shipping > 0 && (
                      <span className="text-[10px] font-medium text-muted-foreground sm:text-xs">
                        + {formatInr(p.shipping)} shipping
                      </span>
                    )}
                  </button>
                );
              })}
            </div>
            {promotion && (
              <div className="mt-3 flex flex-col gap-1 rounded-md border border-success/30 bg-success/10 px-3 py-2.5 text-center sm:flex-row sm:items-center sm:justify-between sm:text-left" data-testid="banner-save200">
                <span className="text-sm font-bold text-foreground">Flat ₹200 off · code {promotion.code}</span>
                <span className="text-xs text-muted-foreground">Apply in Razorpay Checkout by 15 Jan 2027</span>
              </div>
            )}
            {nativeOffer && catalog?.razorpayKeyId && (catalog.mode === "LIVE" || catalog.mode === "TEST") && (
              <div className="mt-3 space-y-2 rounded-md border border-primary/20 bg-surface-tint px-3 py-3" data-testid="banner-razorpay-offer">
                <p className="text-sm font-bold text-foreground">
                  Extra {formatInr(nativeOffer.discountAmount)} off with the Razorpay offer
                </p>
                <RazorpayOfferWidget
                  keyId={catalog.razorpayKeyId}
                  offerId={nativeOffer.offerId}
                  amount={selectedProduct.total - (promotion?.discountAmount ?? 0)}
                />
                <p className="text-xs leading-relaxed text-muted-foreground">
                  {promotion ? `Combine with ${promotion.code} at checkout. ` : ""}
                  Subject to Razorpay’s offer validity and payment-method eligibility.
                  {promotion && <> With both discounts: <strong className="text-foreground">{formatInr(selectedProduct.total - promotion.discountAmount - nativeOffer.discountAmount)}</strong>{selectedProduct.shipping > 0 ? " including ₹100 shipping." : " total, no shipping fee."}</>}
                </p>
              </div>
            )}
            <button
              type="button"
              onClick={openCheckout}
              disabled={!checkoutReady}
              className="mt-3 inline-flex min-h-14 w-full items-center justify-center gap-2 rounded-md bg-success px-6 py-3.5 text-base font-bold tracking-wide text-success-foreground shadow-[0_10px_24px_-14px_hsl(var(--success))] transition duration-150 active:scale-[0.99] hover:-translate-y-0.5 hover:bg-success/90 disabled:cursor-not-allowed disabled:opacity-60 disabled:hover:translate-y-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
              data-testid="button-buy-now"
            >
              {buyLabel.startsWith("Loading") && <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />}
              {buyLabel}
              {checkoutReady && <ArrowUpRight className="h-4 w-4" aria-hidden="true" />}
            </button>
            {catalog && !checkoutReady && <p className="mt-2 text-center text-xs text-muted-foreground" role="status" data-testid="text-unavailable">{catalog.message}</p>}
            {retryPanel}
          </div>
        </div>
      </section>

      <section className="mx-auto max-w-[80rem] px-4 py-8 sm:px-8 sm:py-10 lg:px-10" id="features">
        <h2 className="flex items-center gap-3 font-display text-xl font-semibold tracking-tight text-foreground sm:text-2xl"><span className="google-spectrum h-1 w-8 rounded-full" aria-hidden="true" />Features included</h2>
        <ul className="mt-4 grid overflow-hidden rounded-lg border border-card-border bg-card sm:grid-cols-2 lg:grid-cols-3" data-testid="features-checklist">
          {FEATURES.map((feature) => (
            <li key={feature} className="flex min-h-12 items-center gap-3 border-b border-border px-4 py-3 text-[0.95rem] font-medium last:border-b-0 sm:[&:nth-last-child(-n+2)]:border-b-0 lg:[&:nth-last-child(-n+3)]:border-b-0 text-foreground">
              <span className="grid h-6 w-6 shrink-0 place-items-center rounded-full bg-success text-success-foreground">
                <Check className="h-3.5 w-3.5" strokeWidth={3} aria-hidden="true" />
              </span>
              <span>{feature}</span>
            </li>
          ))}
        </ul>
      </section>
      {island}
    </MarketingLayout>
  );
}
