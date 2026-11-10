import { Component, lazy, Suspense, useEffect, useMemo, useState, type ReactNode } from "react";
import type { ProductOffer as Catalog } from "@workspace/api-client-react";
import {
  BadgeCheck,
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
  { icon: UserRound, title: "Digital business card", body: "One scan opens your shop's card with phone, WhatsApp, directions and social links." },
  { icon: Sparkles, title: "Unlimited AI review drafts", body: "No monthly allowance to run out of. Customers edit every draft in their own words. Temporary per-session and rate safety limits apply to stop abuse. Reviews are never guaranteed." },
  { icon: MessageSquareLock, title: "Private Feedback Management", body: "Customers can also message you privately. Every customer can still post a public Google review." },
  { icon: Search, title: "SEO keywords", body: "Drafts can mention what you actually sell, which may help your shop show up in Google Search. Rankings are never guaranteed." },
  { icon: InfinityIcon, title: "Pay once, keep it", body: "One-time payment includes lifetime hosting and support. No subscription, no renewals, no monthly usage plan." },
  { icon: Wrench, title: "We set it up for you", body: "Our team custom designs and configures your QR after purchase, then contacts you." },
];

export default function ProductOffer() {
  const [productId, setProductId] = useState<ProductId>("QR_PDF");
  const [view, setView] = useState<IslandView>("offer");
  const [islandMounted, setIslandMounted] = useState(false);
  const [checkoutOpen, setCheckoutOpen] = useState(false);
  const [catalog, setCatalog] = useState<Catalog | null>(null);
  const [catalogFailed, setCatalogFailed] = useState(false);
  const [islandFailed, setIslandFailed] = useState(false);
  const [islandAttempt, setIslandAttempt] = useState(0);
  // A fresh lazy() per attempt so a failed chunk import can actually be retried.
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

  usePageMeta(
    PRODUCT_OFFER_META.title,
    PRODUCT_OFFER_META.description,
    "/product-offer",
    view === "status" ? "noindex,nofollow" : undefined,
  );

  useEffect(() => {
    if (loadAttempt()?.orderId) setView("status");
    setIslandMounted(true);
  }, []);

  const products = catalog?.products.length ? catalog.products : FALLBACK_PRODUCTS;
  const product = products.find((p) => p.id === productId) ?? products[0];
  const checkoutReady = !!catalog && catalog.checkoutEnabled && catalog.mode !== "UNAVAILABLE";
  const buyLabel = loadFailed ? "Checkout unavailable" : !islandMounted || !catalog ? "Loading..." : checkoutReady ? "Buy Now" : "Currently unavailable";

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
    <div className="mt-2 flex flex-col items-center gap-2 text-center" role="alert" data-testid="text-catalog-error">
      <p className="text-xs text-destructive">Checkout could not load. Check your connection and try again.</p>
      <button type="button" onClick={retryIsland} className="rounded-full border border-border bg-background px-4 py-1.5 text-xs font-semibold text-foreground hover:border-primary/50" data-testid="button-retry-checkout">
        Retry
      </button>
    </div>
  );

  if (view === "status") {
    return (
      <MarketingLayout>
        <section className="review-noise relative min-h-[70dvh] px-5 py-14 sm:py-20">
          <h1 className="sr-only">Your 5-STAR.AI QR order</h1>
          {island}
          {islandFailed && <div className="mx-auto max-w-md">{retryPanel}</div>}
        </section>
      </MarketingLayout>
    );
  }

  return (
    <MarketingLayout>
      {catalog?.mode === "TEST" && (
        <div className="border-b border-warning/40 bg-warning/15 px-5 py-2 text-center text-xs font-semibold uppercase tracking-[0.16em] text-foreground" role="status" data-testid="banner-test-mode">
          Test mode. Payments here are simulated and no real money is charged.
        </div>
      )}
      <section className="review-noise relative overflow-hidden bg-background">
        <div className="editorial-grid pointer-events-none absolute inset-0 opacity-40 [mask-image:linear-gradient(to_bottom,black,transparent_75%)]" aria-hidden="true" />
        <div className="relative mx-auto grid max-w-[80rem] gap-12 px-5 py-14 sm:px-8 sm:py-20 lg:grid-cols-[1.1fr_0.9fr] lg:items-center lg:px-10">
          <div>
            <p className="inline-flex rounded-full border border-primary/20 bg-primary/10 px-3 py-1 text-xs font-semibold uppercase tracking-[0.16em] text-primary">
              For Indian local businesses
            </p>
            <h1 className="mt-5 font-display text-4xl font-semibold leading-[1.05] tracking-tight text-foreground text-balance sm:text-6xl">
              One QR for your counter. <span className="text-primary">We set up the rest.</span>
            </h1>
            <p className="mt-5 max-w-xl text-lg text-muted-foreground">
              Buy once, tell us your shop, and our team designs and configures your review QR. No dashboard to learn, no monthly bill.
            </p>

            <div className="mt-8 rounded-3xl border border-card-border bg-card/90 p-5 shadow-[0_30px_80px_-55px_hsl(var(--primary)/0.6)] backdrop-blur sm:p-6">
              <p id="product-choice-label" className="text-xs font-semibold uppercase tracking-[0.16em] text-muted-foreground">Choose your product</p>
              <div role="radiogroup" aria-labelledby="product-choice-label" className="mt-3 flex flex-wrap gap-2">
                {products.map((p) => {
                  const active = p.id === productId;
                  const Icon = p.id === "NFC_STANDEE" ? Nfc : QrCode;
                  return (
                    <button
                      key={p.id}
                      type="button"
                      role="radio"
                      aria-checked={active}
                      onClick={() => setProductId(p.id)}
                      className={cn(
                        "inline-flex items-center gap-2 rounded-full border-2 px-4 py-2.5 text-sm font-semibold transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2",
                        active ? "border-primary bg-primary text-primary-foreground" : "border-border bg-background text-foreground hover:border-primary/50",
                      )}
                      data-testid={`pill-product-${p.id}`}
                    >
                      <Icon className="h-4 w-4" /> {p.name}
                      <span className={cn("tabular-nums", active ? "text-primary-foreground/80" : "text-muted-foreground")}>{formatInr(p.price)}</span>
                    </button>
                  );
                })}
              </div>

              <dl className="mt-5 space-y-1.5 text-sm">
                <div className="flex justify-between"><dt className="text-muted-foreground">{product.name}</dt><dd className="tabular-nums" data-testid="text-offer-price">{formatInr(product.price)}</dd></div>
                {product.shipping > 0 && (
                  <div className="flex justify-between"><dt className="text-muted-foreground">Shipping within India</dt><dd className="tabular-nums" data-testid="text-offer-shipping">{formatInr(product.shipping)}</dd></div>
                )}
                <div className="flex items-baseline justify-between border-t border-border pt-2">
                  <dt className="font-semibold text-foreground">You pay</dt>
                  <dd className="font-display text-3xl font-semibold tabular-nums text-foreground" data-testid="text-offer-total">{formatInr(product.total)}</dd>
                </div>
              </dl>
              <p className="mt-1 text-xs text-muted-foreground">Final amount, one time. No extra tax added at checkout.</p>
              {product.id === "NFC_STANDEE" && (
                <p className="mt-3 flex items-start gap-2 rounded-xl bg-accent/10 px-3 py-2 text-xs text-foreground" data-testid="text-delivery">
                  <Truck className="mt-0.5 h-4 w-4 shrink-0 text-accent" />
                  Delivery in {catalog?.deliveryEstimate || "7–10 days"}. {catalog?.shippingArea || "India only"}. Includes the QR PDF too.
                </p>
              )}

              <button
                type="button"
                onClick={() => setCheckoutOpen(true)}
                disabled={!checkoutReady}
                className="mt-5 inline-flex h-13 w-full items-center justify-center gap-2 rounded-xl bg-primary px-6 py-3.5 text-base font-semibold text-primary-foreground transition hover:bg-primary/90 disabled:cursor-not-allowed disabled:opacity-60"
                data-testid="button-buy-now"
              >
                {buyLabel === "Loading..." && <Loader2 className="h-4 w-4 animate-spin" />}
                {buyLabel}
              </button>
              {catalog && !checkoutReady && (
                <p className="mt-2 text-center text-xs text-muted-foreground" role="status" data-testid="text-unavailable">{catalog.message}</p>
              )}
              {retryPanel}
              <p className="mt-3 text-center text-[11px] text-muted-foreground">
                Not refundable once your order is confirmed, subject to your rights under applicable law.
              </p>
            </div>
          </div>

          <div className="relative mx-auto w-full max-w-sm" aria-hidden="true">
            <div className="absolute -inset-6 rounded-[2.5rem] bg-gradient-to-br from-primary/15 via-transparent to-accent/20 blur-2xl" />
            <div className={cn("relative rounded-[2rem] border border-card-border bg-card p-7 shadow-xl transition-transform duration-500", productId === "NFC_STANDEE" ? "-rotate-2" : "rotate-1")}>
              <div className="google-spectrum h-1.5 rounded-full" />
              <p className="mt-6 text-center font-display text-xl font-semibold text-foreground">Sharma Sweets</p>
              <p className="text-center text-xs text-muted-foreground">Johari Bazaar, Jaipur</p>
              <div className="mx-auto mt-6 grid aspect-square w-44 grid-cols-7 gap-1 rounded-2xl border-4 border-foreground/90 bg-background p-3">
                {Array.from({ length: 49 }, (_, i) => (
                  <span key={i} className={cn("rounded-[2px]", (i * 7 + (i % 5) * 3) % 3 === 0 || [0, 1, 7, 8, 5, 6, 12, 13, 35, 36, 42, 43].includes(i) ? "bg-foreground/90" : "bg-transparent")} />
                ))}
              </div>
              <p className="mt-5 text-center text-sm font-semibold text-foreground">Loved it? Scan to review</p>
              {productId === "NFC_STANDEE" && (
                <p className="mt-2 flex items-center justify-center gap-1.5 text-xs font-medium text-primary"><Nfc className="h-3.5 w-3.5" /> or tap your phone here</p>
              )}
            </div>
          </div>
        </div>
      </section>

      <section className="mx-auto max-w-[80rem] px-5 py-16 sm:px-8 lg:px-10">
        <h2 className="max-w-2xl font-display text-3xl font-semibold tracking-tight text-foreground sm:text-4xl">What you get with every order</h2>
        <div className="mt-10 grid gap-x-10 gap-y-9 sm:grid-cols-2 lg:grid-cols-3">
          {FEATURES.map(({ icon: Icon, title, body }) => (
            <div key={title} className="border-t border-border pt-5">
              <Icon className="h-5 w-5 text-primary" />
              <h3 className="mt-3 text-lg font-semibold text-foreground">{title}</h3>
              <p className="mt-1.5 text-sm leading-relaxed text-muted-foreground">{body}</p>
            </div>
          ))}
        </div>
      </section>

      <section className="border-y border-border bg-card/60">
        <div className="mx-auto grid max-w-[80rem] gap-8 px-5 py-14 sm:px-8 md:grid-cols-2 lg:px-10">
          <div>
            <h2 className="flex items-center gap-2 text-2xl font-semibold text-foreground"><FileText className="h-5 w-5 text-primary" /> QR Code PDF</h2>
            <p className="mt-2 text-sm text-muted-foreground">A print-ready QR designed for your shop. Print it at any local shop and place it on your counter, menu or bill.</p>
          </div>
          <div>
            <h2 className="flex items-center gap-2 text-2xl font-semibold text-foreground"><Nfc className="h-5 w-5 text-accent" /> NFC + QR Standee</h2>
            <p className="mt-2 text-sm text-muted-foreground">A finished counter standee customers can scan or tap, shipped to your door within India in 7–10 days. The QR PDF is included.</p>
          </div>
        </div>
      </section>

      <section className="mx-auto max-w-[80rem] px-5 py-16 sm:px-8 lg:px-10">
        <h2 className="font-display text-3xl font-semibold tracking-tight text-foreground">How it works</h2>
        <ol className="mt-8 grid gap-6 md:grid-cols-3">
          {[
            { icon: Search, t: "Find your shop", b: "Search Google for your business. We copy the details; you fix anything missing." },
            { icon: ShieldCheck, t: "Pay once", b: "Pay securely with Razorpay. You see the final amount before you pay." },
            { icon: BadgeCheck, t: "We contact you", b: "Our team calls you to configure your QR. Nothing is generated or emailed automatically." },
          ].map(({ icon: Icon, t, b }, i) => (
            <li key={t} className="rounded-2xl border border-card-border bg-card p-6">
              <span className="font-display text-sm font-semibold text-primary">0{i + 1}</span>
              <Icon className="mt-3 h-5 w-5 text-foreground" />
              <h3 className="mt-2 text-lg font-semibold text-foreground">{t}</h3>
              <p className="mt-1 text-sm text-muted-foreground">{b}</p>
            </li>
          ))}
        </ol>
      </section>
      {island}
    </MarketingLayout>
  );
}
