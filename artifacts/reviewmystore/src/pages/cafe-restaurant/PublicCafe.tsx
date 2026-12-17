import { useEffect, useRef, useState, type CSSProperties } from "react";
import { Link, useParams } from "wouter";
import { ArrowUpRight, Coffee, MapPin, Sparkles, Utensils, Wifi, Gamepad2, Gift, Star } from "lucide-react";
import { getGetPublicCafeRestaurantQueryKey, getGetPublicCafeSurpriseMeSettingsQueryKey, getGetPublicCafeEngagementQueryKey, useGetPublicCafeRestaurant, useGetPublicCafeSurpriseMeSettings, useGetPublicCafeEngagement } from "@workspace/api-client-react";
import { BRAND_LOGO_LIGHT } from "@/components/brand-logo";
import { CafePublicActions } from "@/components/cafe-restaurant/CafePublicActions";
import { trackCafeAnalyticsEvent } from "./cafeAnalyticsTracker";
import "@/pages/cafe-restaurant/cafe-restaurant.css";

const features = [
  { key: "menu" as const, label: "Menu" },
  { key: "surpriseMe" as const, label: "Surprise Me" },
  { key: "wifi" as const, label: "Wi-Fi" },
  { key: "games" as const, label: "Games" },
  { key: "googleReviews" as const, label: "Google Reviews" },
  { key: "offers" as const, label: "Offers & Discounts" },
];

export default function PublicCafe() {
  const params = useParams<{ slug: string }>();
  const slug = params.slug ?? "";
  const query = useGetPublicCafeRestaurant(slug, {
    query: { enabled: !!slug, queryKey: getGetPublicCafeRestaurantQueryKey(slug) },
  });
  const surpriseSettingsQuery = useGetPublicCafeSurpriseMeSettings(slug, {
    query: { enabled: !!slug, queryKey: getGetPublicCafeSurpriseMeSettingsQueryKey(slug) },
  });
  const engagementQuery = useGetPublicCafeEngagement(slug, {
    query: { enabled: !!slug, queryKey: getGetPublicCafeEngagementQueryKey(slug) },
  });
  const cafe = query.data;
  // cafe_open is counted once per page mount and slug after the page loads.
  // Refetches, retries, prefetches, and re-renders never count again.
  const trackedOpenRef = useRef<string | null>(null);
  useEffect(() => {
    if (cafe && slug && trackedOpenRef.current !== slug) {
      trackedOpenRef.current = slug;
      trackCafeAnalyticsEvent(slug, "cafe_open");
    }
  }, [cafe, slug]);
  const [failedImages, setFailedImages] = useState<string[]>([]);
  const heroImage = [cafe?.coverUrl, cafe?.businessContact.placeImageUrl].find((url): url is string => Boolean(url && !failedImages.includes(url)));
  const markImageFailed = (url: string) => setFailedImages((previous) => previous.includes(url) ? previous : [...previous, url]);
  const accent = cafe?.brandColor && /^#[0-9a-f]{6}$/i.test(cafe.brandColor) ? cafe.brandColor : "#242724";

  if (query.isLoading) {
    return (
      <main className="cafe-page guest-v2 guest-state min-h-[100dvh] bg-[#faf9f6] px-4 py-10" role="status" aria-label="Loading Cafe page">
        <div className="mx-auto max-w-4xl animate-pulse">
          <div className="h-36 rounded-[2rem] bg-[#e6e5df]" />
          <div className="mx-auto mt-8 h-8 w-56 rounded bg-[#e6e5df]" />
          <div className="mx-auto mt-3 h-4 w-80 max-w-full rounded bg-[#e6e5df]" />
          <div className="mt-8 h-20 rounded-2xl bg-[#e6e5df]" />
        </div>
      </main>
    );
  }

  if (query.isError || !cafe) {
    return (
      <main className="cafe-page guest-v2 guest-state flex min-h-[100dvh] items-center justify-center bg-[#faf9f6] px-5">
        <section className="max-w-md rounded-[1.5rem] border border-[#dce2d9] bg-[#ffffff] px-7 py-10 text-center shadow-sm" role="alert">
          <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-full bg-[#eeece6] text-[#4b514b]"><Coffee className="h-5 w-5" /></div>
          <h1 className="cafe-display mt-5 text-3xl font-medium text-[#263b3a]">This page isn’t available</h1>
          <p className="mt-3 text-sm leading-6 text-[#535650]">The Cafe may have changed its page address or is not currently published.</p>
          <button type="button" onClick={() => query.refetch()} className="mt-6 rounded-lg border border-[#cbd8cd] px-4 py-2 text-sm font-semibold text-[#242724] hover:bg-[#f0f3ec] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#4b514b]" data-testid="button-retry-public-cafe">Try again</button>
        </section>
      </main>
    );
  }

  const visibleFeatures = features.filter(({ key }) =>
    cafe.features[key] &&
    (key !== "surpriseMe" || (surpriseSettingsQuery.isSuccess && !!surpriseSettingsQuery.data)) &&
    ((key !== "wifi" && key !== "games" && key !== "googleReviews" && key !== "offers") ||
      (engagementQuery.isSuccess && (
        key === "wifi" ? engagementQuery.data.wifiEnabled :
        key === "games" ? engagementQuery.data.games.ticTacToe || engagementQuery.data.games.memoryMatch :
        key === "googleReviews" ? engagementQuery.data.reviewsEnabled :
        engagementQuery.data.offersEnabled
      ))),
  );

  const hasMenu = visibleFeatures.some(({ key }) => key === "menu");
  const modules = {
    surpriseMe: { icon: Sparkles, description: "Find your next bite", path: "surprise-me", tone: "discover" },
    games: { icon: Gamepad2, description: "Play while you wait", path: "games", tone: "play" },
    wifi: { icon: Wifi, description: "Get connected", path: "wifi", tone: "utility" },
    offers: { icon: Gift, description: "See what's available", path: "offers", tone: "offer" },
    googleReviews: { icon: Star, description: "Share your experience", path: "reviews", tone: "review" },
  } as const;

  return (
    <main className="cafe-page guest-v2 guest-lobby min-h-[100dvh]" style={{ "--guest-venue-accent": accent } as CSSProperties}>
      <div className="guest-shell">
        <header className="guest-topline">
          <span className="guest-eyebrow">Your visit</span>
          <a href="/" aria-label="5-STAR.AI home" data-testid="link-cafe-brand">
            <img src={BRAND_LOGO_LIGHT} alt="5-STAR.AI" width={800} height={200} className="guest-brand" />
          </a>
        </header>
        <section className="guest-venue" aria-label="Restaurant">
          {heroImage && <div className="guest-cover"><img key={heroImage} src={heroImage} alt="" onError={() => markImageFailed(heroImage)} /></div>}
          <div className="guest-venue-identity">
            {cafe.logoUrl && !failedImages.includes(cafe.logoUrl) && <img src={cafe.logoUrl} alt="" className="guest-venue-logo" data-testid="img-public-cafe-logo" onError={() => markImageFailed(cafe.logoUrl!)} />}
            <div className="min-w-0">
              <h1 className="guest-venue-title" data-testid="text-public-cafe-name">{cafe.displayName}</h1>
              {cafe.welcomeMessage && <p className="guest-welcome" data-testid="text-public-cafe-welcome">{cafe.welcomeMessage}</p>}
            </div>
          </div>
        </section>
        {hasMenu && <Link href={`/cafe/${slug}/menu`} className="guest-menu-hero" data-testid="tile-public-cafe-feature-menu">
          <span className="guest-menu-copy">
            <span className="guest-eyebrow">Food &amp; drinks</span>
            <strong>What looks good?</strong>
            <span className="guest-menu-link">Explore the menu <ArrowUpRight size={17} aria-hidden="true" /></span>
          </span>
          <span className="guest-menu-art" aria-hidden="true"><span><Utensils size={39} strokeWidth={1.25} /></span></span>
        </Link>}
        {visibleFeatures.some(({ key }) => key !== "menu") && <section className="guest-features" aria-labelledby="public-cafe-highlights">
          <h2 id="public-cafe-highlights">Make it your visit</h2>
          <div className="guest-feature-grid">
            {visibleFeatures.map(({ key, label }) => {
              if (key === "menu") return null;
              const module = modules[key];
              const Icon = module.icon;
              return <Link key={key} href={`/cafe/${slug}/${module.path}`} className={`guest-module guest-module--${module.tone}`} data-testid={`tile-public-cafe-feature-${key}`}>
                <span className="guest-module-top"><span className="guest-module-icon"><Icon size={25} strokeWidth={1.7} aria-hidden="true" /></span><ArrowUpRight size={17} aria-hidden="true" /></span>
                <span><strong>{label}</strong><small>{module.description}</small></span>
              </Link>;
            })}
          </div>
        </section>}
        <details className="guest-contact" open={visibleFeatures.length === 0 ? true : undefined}>
          <summary>About &amp; contact <span aria-hidden="true">+</span></summary>
          <div className="guest-contact-body">
            {cafe.description && <p data-testid="text-public-cafe-description">{cafe.description}</p>}
            {cafe.businessContact.address && <div className="flex items-start gap-2 text-sm" data-testid="text-public-cafe-address"><MapPin size={16} className="mt-0.5 shrink-0" />{cafe.businessContact.address}</div>}
            <CafePublicActions name={cafe.displayName} contact={cafe.businessContact} xUrl={cafe.xUrl} youtubeUrl={cafe.youtubeUrl} />
          </div>
        </details>
        <footer className="guest-footer">
          <a href="https://5-star.ai" target="_blank" rel="noreferrer" data-testid="link-powered-by-5star">Powered by <img src={BRAND_LOGO_LIGHT} alt="5-STAR.AI" width={800} height={200} /></a>
        </footer>
      </div>
      {hasMenu && <nav className="guest-dock" aria-label="Guest navigation">
        <span className="guest-dock-current" aria-current="page">Your visit</span>
        <Link href={`/cafe/${slug}/menu`}><Utensils size={18} aria-hidden="true" /> Menu</Link>
      </nav>}
    </main>
  );
}
