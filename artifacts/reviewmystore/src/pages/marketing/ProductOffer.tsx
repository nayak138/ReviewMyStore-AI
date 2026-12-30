import { Component, lazy, Suspense, useEffect, useMemo, useState, type ReactNode } from "react";
import type { ProductOffer as Catalog } from "@workspace/api-client-react";
import { BrandIcon } from "@/components/brand-logo";
import {
  ArrowUpRight,
  Check,
  ChevronLeft,
  ChevronRight,
  CreditCard,
  Infinity as InfinityIcon,
  Loader2,
  MessageCircle,
  MessageSquareLock,
  Nfc,
  QrCode,
  Search,
  ShoppingCart,
  ShieldCheck,
  Star,
  Tag,
} from "lucide-react";
import { MarketingLayout } from "./layout";
import { usePageMeta } from "./use-page-meta";
import { FlashSaleBanner } from "../product-offer/FlashSaleBanner";
import { PRODUCT_OFFER_META } from "./route-meta";
import { FALLBACK_PRODUCTS, formatInr, loadAttempt, type ProductId } from "../product-offer/offer-model";
import type { IslandView } from "../product-offer/offer-island";
import { PRODUCT_CONTENT } from "../product-offer/product-schema";
import { NFC_STANDEE_ORIGINAL_PRICE_PAISE } from "../product-offer/offer-display";
import { loadPublicProductOffer } from "../product-offer/public-product-offer";
import { trackEvent } from "@/lib/analytics";
import { cn } from "@/lib/utils";
import { WHATSAPP_SUPPORT_URL } from "@/components/brand-social-links";
import { AiSparkle } from "@/components/customer-review/AiSparkle";
import "./ProductOffer.css";

const WHATSAPP_PRODUCT_OFFER_URL = `${WHATSAPP_SUPPORT_URL}?text=${encodeURIComponent(
  "Tell me more about 5-STAR.AI Google Reviews Product Offer",
)}`;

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
  {
    title: "Digital Business Card",
    description: "Share your business instantly with a single scan.",
    Icon: CreditCard,
  },
  {
    title: "Unlimited AI Google Reviews",
    description: "Get more 5-star reviews with AI-powered requests.",
    Icon: Star,
  },
  {
    title: "Negative Review Blocker",
    description: "Protect your brand and manage bad reviews.",
    Icon: ShieldCheck,
  },
  {
    title: "One-Time Payment",
    description: "Pay once, get lifetime value.",
    Icon: InfinityIcon,
  },
  {
    title: "Lifetime WhatsApp Support",
    description: "We’re always here to help.",
    Icon: MessageCircle,
  },
  {
    title: "SEO Keywords",
    description: "Improve your online visibility and get found faster.",
    Icon: Search,
  },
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
  standeeExample("brightsmile", "Illustrative NFC standee for a dental practice", "Dental Practice"),
  standeeExample("mirchi-masala", "Illustrative NFC standee for an Indian restaurant", "Restaurant"),
  standeeExample("blush-glow", "Illustrative NFC standee for a beauty salon", "Beauty Salon"),
  standeeExample("fitzone", "Illustrative NFC standee for a fitness business", "Fitness Studio"),
];

function qrPdfExample(name: string, label: string): GalleryExample {
  const base = `/product-offer/qr-pdf-examples/canva-${name}`;
  return {
    src: `${base}-800.webp`,
    srcSet: `${base}-400.webp 400w, ${base}-800.webp 800w, ${base}.webp 1200w`,
    sizes: "(min-width: 700px) 512px, 92vw",
    thumbnailSrc: `${base}-400.webp`,
    thumbnailSrcSet: `${base}-400.webp 400w, ${base}-800.webp 800w`,
    thumbnailSizes: "(min-width: 640px) 118px, 22vw",
    alt: `Example standard QR PDF for ${label}; not a buyer-specific QR`,
    label,
  };
}

const QR_PDF_EXAMPLES: GalleryExample[] = [
  qrPdfExample("fitzone", "Fitzone Gym"),
  qrPdfExample("mirchi-masala", "Mirchi Masala"),
  qrPdfExample("blush-glow", "Blush & Glow"),
  qrPdfExample("bright-smile", "Bright Smile Dental"),
];

const DEMO_URL = "https://5-star.ai/r/X6HKzATQBt";

function prefetchCheckoutIsland() {
  void import("../product-offer/offer-island").catch(() => undefined);
}

function ProductGallery({ productId }: { productId: ProductId }) {
  const [activeIndex, setActiveIndex] = useState(0);
  const isPdf = productId === "QR_PDF";
  const examples = isPdf ? QR_PDF_EXAMPLES : STANDEE_EXAMPLES;
  const active = examples[activeIndex];
  const go = (direction: number) => setActiveIndex((index) => (index + direction + examples.length) % examples.length);
  useEffect(() => setActiveIndex(0), [productId]);

  return (
    <div className="po-gallery" data-testid="gallery-product">
      <div
        className="po-main-image relative overflow-hidden rounded-lg border border-surface-tint-border bg-surface-tint shadow-[0_18px_40px_-28px_hsl(var(--primary)/0.55)]"
        data-product-type={isPdf ? "pdf" : "standee"}
      >
        <img
          src={active.src}
          srcSet={active.srcSet}
          sizes={active.sizes}
          alt={active.alt}
          loading="eager"
          fetchPriority="high"
          decoding="async"
          className={cn("block w-full", isPdf ? "bg-card object-contain" : "object-cover")}
          data-testid={`img-gallery-${activeIndex}`}
        />
        <div className="po-image-caption" data-testid="gallery-controls">
          <div>
            <span className="text-[10px] font-bold uppercase tracking-[0.14em] text-white/80">
              Example {activeIndex + 1} of 4
            </span>
            <p className="mt-1 font-display text-lg font-semibold sm:text-xl">{active.label}</p>
          </div>
          <div className="flex gap-2">
            <button
              type="button"
              onClick={() => go(-1)}
              aria-label={`Previous ${isPdf ? "QR PDF" : "standee"} example`}
              className="grid h-10 w-10 place-items-center rounded-full border border-white/40 bg-white/15 text-white backdrop-blur transition duration-150 hover:bg-white/30 active:scale-95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white"
              data-testid="button-gallery-previous"
            >
              <ChevronLeft className="h-5 w-5" />
            </button>
            <button
              type="button"
              onClick={() => go(1)}
              aria-label={`Next ${isPdf ? "QR PDF" : "standee"} example`}
              className="grid h-10 w-10 place-items-center rounded-full border border-white/40 bg-white/15 text-white backdrop-blur transition duration-150 hover:bg-white/30 active:scale-95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white"
              data-testid="button-gallery-next"
            >
              <ChevronRight className="h-5 w-5" />
            </button>
          </div>
        </div>
      </div>
      <div className="po-thumbnails mt-3 grid grid-cols-4 gap-2" role="group" aria-label={`Choose a ${isPdf ? "QR PDF" : "standee"} example`} data-product-type={isPdf ? "pdf" : "standee"}>
        {examples.map((example, index) => (
          <button
            key={example.label}
            type="button"
            onClick={() => setActiveIndex(index)}
            aria-label={`Show ${example.label} ${isPdf ? "QR PDF" : "standee"} example`}
            aria-pressed={index === activeIndex}
            className={cn("overflow-hidden rounded-md border-2 bg-surface-tint transition duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2", index === activeIndex ? "border-primary" : "border-border opacity-80 hover:opacity-100 hover:border-primary/50")}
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
                className={cn("w-full", isPdf ? "bg-card object-contain" : "object-cover")}
             />
          </button>
        ))}
      </div>
    </div>
  );
}

export default function ProductOffer() {
  const [productId, setProductId] = useState<ProductId>("NFC_STANDEE");
  const [view, setView] = useState<IslandView>("offer");
  const [islandMounted, setIslandMounted] = useState(false);
  const [checkoutOpen, setCheckoutOpen] = useState(false);
  const [recoveryOpen, setRecoveryOpen] = useState(false);
  const [catalog, setCatalog] = useState<Catalog | null>(null);
  const [catalogFailed, setCatalogFailed] = useState(false);
  const [catalogLoadAttempt, setCatalogLoadAttempt] = useState(0);
  const [catalogFetchedAt, setCatalogFetchedAt] = useState<number>();
  const [islandFailed, setIslandFailed] = useState(false);
  const [islandAttempt, setIslandAttempt] = useState(0);
  const OfferIsland = useMemo(() => {
    void islandAttempt;
    return lazy(() => import("../product-offer/offer-island"));
  }, [islandAttempt]);
  const retryIsland = () => {
    setIslandFailed(false);
    setCatalogFailed(false);
    if (islandMounted) {
      setIslandAttempt((n) => n + 1);
    } else {
      setCatalog(null);
      setCatalogFetchedAt(undefined);
      setCatalogLoadAttempt((n) => n + 1);
    }
  };
  const loadFailed = islandFailed || catalogFailed;

  usePageMeta(PRODUCT_OFFER_META.title, PRODUCT_OFFER_META.description, "/product-offer", view === "status" ? "noindex,nofollow" : undefined);

  useEffect(() => {
    if (loadAttempt()?.orderId) {
      setView("status");
      setIslandMounted(true);
      return;
    }

    const controller = new AbortController();
    let active = true;
    loadPublicProductOffer(controller.signal)
      .then((nextCatalog) => {
        if (!active) return;
        setCatalog(nextCatalog);
        setCatalogFetchedAt(Date.now());
        setCatalogFailed(false);
      })
      .catch(() => {
        if (!active || controller.signal.aborted) return;
        setCatalog(null);
        setCatalogFetchedAt(undefined);
        setCatalogFailed(true);
      });
    return () => {
      active = false;
      controller.abort();
    };
  }, [catalogLoadAttempt]);

  // Resolve a product-card deep link only after hydration. The static
  // product page retains its NFC default; an existing order takes precedence.
  useEffect(() => {
    if (loadAttempt()?.orderId) return;
    const fragment = window.location.hash.slice(1);
    if (fragment === PRODUCT_CONTENT.QR_PDF.fragment) setProductId("QR_PDF");
    else if (fragment === PRODUCT_CONTENT.NFC_STANDEE.fragment) setProductId("NFC_STANDEE");
  }, []);

  useEffect(() => {
    const openRecoveryFromHash = () => {
      if (window.location.hash !== "#recover-order") return;
      setIslandMounted(true);
      setRecoveryOpen(true);
    };

    openRecoveryFromHash();
    window.addEventListener("hashchange", openRecoveryFromHash);
    return () => window.removeEventListener("hashchange", openRecoveryFromHash);
  }, []);

  const products = catalog?.products.length ? catalog.products : FALLBACK_PRODUCTS;
  const nativeOffer = catalog?.affordabilityOffer;
  const selectedProduct = products.find(p => p.id === productId) ?? products[0];
  const checkoutReady = !!catalog && catalog.checkoutEnabled && catalog.mode !== "UNAVAILABLE";
  const buyLabel = loadFailed ? "Checkout unavailable" : !catalog ? "Loading secure checkout…" : "Buy Now";
  const buyButtonLabel = checkoutReady && nativeOffer
    ? `Buy Now — ${formatInr(Math.max(0, selectedProduct.total - nativeOffer.discountAmount))}`
    : buyLabel;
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
    setIslandMounted(true);
    setCheckoutOpen(true);
  };
  const openRecovery = () => {
    setIslandMounted(true);
    setRecoveryOpen(true);
  };

  const island = islandMounted && !islandFailed && (
    <IslandBoundary key={islandAttempt} onError={() => setIslandFailed(true)}>
      <Suspense fallback={view === "status" ? <div className="mx-auto h-80 max-w-2xl animate-pulse rounded-3xl bg-muted" role="status" aria-label="Loading order" /> : null}>
        <OfferIsland
          view={view}
          productId={productId}
          initialCatalog={catalog ?? undefined}
          initialCatalogUpdatedAt={catalogFetchedAt}
          checkoutOpen={checkoutOpen}
          recoveryOpen={recoveryOpen}
          onCheckoutOpenChange={setCheckoutOpen}
          onRecoveryOpenChange={setRecoveryOpen}
          onCatalog={(c, failed) => {
            setCatalog(c);
            setCatalogFailed(failed);
            if (c && c.serverNow !== catalog?.serverNow) setCatalogFetchedAt(Date.now());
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
    return <MarketingLayout logoSurface="dark"><section className="product-offer-page review-noise relative min-h-[70dvh] px-5 py-14 sm:py-20"><h1 className="sr-only">Your 5-STAR.AI QR order</h1><div className="mx-auto mb-5 flex max-w-2xl justify-end"><button type="button" onClick={openRecovery} className="inline-flex min-h-11 items-center gap-2 rounded-lg border border-border bg-background/90 px-4 text-sm font-semibold text-foreground hover:border-primary/50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring" data-testid="button-recover-another-order"><ShoppingCart className="h-4 w-4" aria-hidden />Find another order</button></div>{island}{islandFailed && <div className="mx-auto max-w-md">{retryPanel}</div>}</section></MarketingLayout>;
  }

  return (
      <MarketingLayout logoSurface="dark">
      <div className="product-offer-page">
        {catalog?.mode === "TEST" && (
          <div className="border-b border-warning/40 bg-warning/15 px-5 py-2 text-center text-xs font-semibold uppercase tracking-[0.12em] text-foreground" role="status" data-testid="banner-test-mode">
            Test mode. Payments here are simulated and no real money is charged.
          </div>
        )}
        <section className="po-hero">
          <div className="po-shell po-layout">
            <ProductGallery productId={productId} />
            <div className="po-info-column" data-product-type={productId === "QR_PDF" ? "pdf" : "standee"} data-testid="product-info-column">
              <div className="po-intro">
                <h1>Unlimited AI Google Reviews</h1>
              </div>
              <div className="po-purchase">
              <div role="radiogroup" aria-label="Choose PDF or NFC standee" className="po-product-options mt-3 grid grid-cols-2" data-testid="product-choice-group">
                {products.map((p) => {
                  const active = p.id === productId;
                  const Icon = p.id === "NFC_STANDEE" ? Nfc : QrCode;
                  return (
                    <button
                      key={p.id}
                      id={PRODUCT_CONTENT[p.id].fragment}
                      type="button"
                      role="radio"
                      aria-checked={active}
                      onClick={() => {
                        chooseProduct(p.id);
                        prefetchCheckoutIsland();
                      }}
                      className="po-product-option relative flex flex-col items-center justify-center rounded-md border-2 p-2.5 text-center transition duration-150 active:scale-[0.98] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
                      data-testid={`pill-product-${p.id}`}
                    >
                      {active && <span className="po-selected-check absolute right-2 top-2 grid h-5 w-5 place-items-center rounded-full" aria-hidden="true"><Check className="h-3 w-3" strokeWidth={3} /></span>}
                      <span className="po-option-icon grid place-items-center"><Icon className="h-5 w-5" aria-hidden="true" /></span>
                      <span className="text-xs font-bold text-foreground sm:text-sm">{PRODUCT_CONTENT[p.id].label}</span>
                      <span className="po-option-description" data-testid={`description-product-${p.id}`}>
                        {PRODUCT_CONTENT[p.id].description}
                      </span>
                      <strong className="text-lg font-extrabold tabular-nums leading-none sm:text-xl" data-testid={`text-product-price-${p.id}`}>
                        {p.id === "NFC_STANDEE" ? (
                          <s className="po-original-price" aria-label={`Original price ${formatInr(NFC_STANDEE_ORIGINAL_PRICE_PAISE)}`}>
                            {formatInr(NFC_STANDEE_ORIGINAL_PRICE_PAISE)}
                          </s>
                        ) : formatInr(p.price)}
                      </strong>
                      <span className="po-product-benefits" aria-label={`${PRODUCT_CONTENT[p.id].label} benefits`}>
                        <span><Check aria-hidden="true" /> One-Time-Payment</span>
                        <span><Check aria-hidden="true" /> Unlimited AI Reviews</span>
                        {p.id === "QR_PDF" && <span><Check aria-hidden="true" /> Print Ready Softcopy</span>}
                        {p.id === "NFC_STANDEE" && <span><Check aria-hidden="true" /> FREE Delivery</span>}
                      </span>
                    </button>
                  );
                })}
              </div>
              {productId === "NFC_STANDEE" && catalog?.flashSaleEndsAt && catalog.serverNow && catalogFetchedAt !== undefined && (
                <FlashSaleBanner
                  endsAt={catalog.flashSaleEndsAt}
                  serverNow={catalog.serverNow}
                  receivedAt={catalogFetchedAt}
                  salePrice={129_900}
                  originalPrice={NFC_STANDEE_ORIGINAL_PRICE_PAISE}
                />
              )}
              <div className="po-offer-panel" data-testid={nativeOffer && catalog?.razorpayKeyId && (catalog.mode === "LIVE" || catalog.mode === "TEST") ? "banner-razorpay-offer" : "panel-payment-offer"}>
                <div className="po-offer-heading">
                  <Tag className="h-5 w-5 shrink-0 text-yellow-300" aria-hidden="true" />
                  <strong>
                    {nativeOffer
                      ? `Flat ${formatInr(nativeOffer.discountAmount)} extra Discount at Checkout`
                      : `Secure Razorpay checkout · ${formatInr(selectedProduct.total)} total`}
                  </strong>
                </div>
                <button
                  type="button"
                  onClick={openCheckout}
                  onPointerEnter={prefetchCheckoutIsland}
                  onPointerDown={prefetchCheckoutIsland}
                  onFocus={prefetchCheckoutIsland}
                  disabled={!checkoutReady}
                  className="po-buy mt-3 inline-flex min-h-14 w-full items-center justify-center gap-2 rounded-md bg-success px-6 py-3.5 text-base font-bold tracking-wide text-success-foreground transition duration-150 active:scale-[0.99] disabled:cursor-not-allowed disabled:opacity-60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
                  data-testid="button-buy-now"
                >
                  {buyButtonLabel.startsWith("Loading") && <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />}
                  {buyButtonLabel}
                  {checkoutReady && <ArrowUpRight className="h-4 w-4" aria-hidden="true" />}
                </button>
                {catalog && !checkoutReady && <p className="mt-2 text-center text-xs text-muted-foreground" role="status" data-testid="text-unavailable">{catalog.message}</p>}
                {retryPanel}
                <div id="recover-order" className="mt-4 border-t border-white/20 pt-3 text-center">
                  <p className="text-xs text-white/75">Already started checkout?</p>
                  <button type="button" onClick={openRecovery} className="mt-1 inline-flex min-h-10 items-center gap-2 rounded-md px-3 text-sm font-semibold text-white underline decoration-white/50 underline-offset-4 hover:bg-white/10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white" data-testid="button-recover-order">
                    <ShoppingCart className="h-4 w-4" aria-hidden />Recover an order
                  </button>
                </div>
              </div>
              <div className="po-links grid grid-cols-2 gap-2" data-testid="product-quick-links">
                <a href={DEMO_URL} target="_blank" rel="noopener noreferrer" className="inline-flex min-h-11 min-w-0 items-center justify-center gap-1.5 whitespace-normal text-center rounded-md px-2.5 text-sm font-semibold text-primary-foreground transition duration-150 hover:bg-[#aaf0c9] active:scale-[0.98] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 sm:px-5 sm:text-sm sm:whitespace-nowrap bg-[#ffffffe6]" data-testid="link-review-demo">
                  <AiSparkle /> <span>AI Review Demo</span> <ArrowUpRight className="h-4 w-4 shrink-0" aria-hidden="true" />
                </a>
                <a href={WHATSAPP_PRODUCT_OFFER_URL} target="_blank" rel="noopener noreferrer" className="inline-flex min-h-11 min-w-0 items-center justify-center gap-1.5 whitespace-nowrap rounded-md border border-success/45 bg-success/10 px-2.5 text-sm font-semibold text-foreground transition duration-150 hover:bg-success/15 active:scale-[0.98] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 sm:px-5 sm:text-sm" data-testid="link-whatsapp-support">
                  <MessageSquareLock className="h-4 w-4 shrink-0 text-success" /> WhatsApp Support
                </a>
              </div>
              </div>
            </div>
          </div>
        </section>

        <section className="po-shell po-features" id="features">
          <h2 className="po-features-heading flex items-center gap-3">
            <span className="google-spectrum h-1 w-8 rounded-full" aria-hidden="true" />
            Why choose 5-STAR.AI?
          </h2>
          <ul className="po-feature-grid" data-testid="features-checklist">
            {FEATURES.map(({ title, description, Icon }) => (
              <li key={title} className="po-feature-card">
                <span className="po-feature-icon">
                  <Icon aria-hidden="true" strokeWidth={2.5} />
                </span>
                <span className="po-feature-copy">
                  <strong>{title}</strong>
                  <span>{description}</span>
                </span>
              </li>
            ))}
          </ul>
        </section>

        <section className="po-shell po-promo" aria-label="Grow your business with 5-STAR.AI">
          <div className="po-promo-content">
            <div className="po-promo-mark" aria-hidden="true"><BrandIcon compact className="h-6 w-6 object-contain" alt="" /></div>
            <div>
              <h2>Grow your business<br />with 5-STAR.AI</h2>
              <p>Get more reviews, build trust and attract more customers.</p>
            </div>
            <button type="button" onClick={openCheckout} onPointerEnter={prefetchCheckoutIsland} onPointerDown={prefetchCheckoutIsland} onFocus={prefetchCheckoutIsland} disabled={!checkoutReady} data-testid="button-banner-buy">
              Buy Now <ArrowUpRight className="h-4 w-4" aria-hidden="true" />
            </button>
          </div>
          <div className="po-promo-waves" aria-hidden="true" />
        </section>
        {island}
      </div>
    </MarketingLayout>
  );
}
