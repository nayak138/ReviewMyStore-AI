import { useEffect, useRef, useState } from "react";
import { Link, useParams } from "wouter";
import { ArrowRight, Share2, Coffee, MapPin, Sparkles, Utensils, Wifi, Gamepad2, Gift, Star } from "lucide-react";
import { getGetPublicCafeRestaurantQueryKey, getGetPublicCafeSurpriseMeSettingsQueryKey, getGetPublicCafeEngagementQueryKey, useGetPublicCafeRestaurant, useGetPublicCafeSurpriseMeSettings, useGetPublicCafeEngagement } from "@workspace/api-client-react";
import { guestThemeStyle } from "./guestTheme";
import { GoogleMark } from "./GuestPromotionArt";
import "./guest-v3.css";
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

const WEEKDAY_LABELS: Record<string, string> = {
  MONDAY: "Monday",
  TUESDAY: "Tuesday",
  WEDNESDAY: "Wednesday",
  THURSDAY: "Thursday",
  FRIDAY: "Friday",
  SATURDAY: "Saturday",
  SUNDAY: "Sunday",
};

function formatCafeTime(value: string) {
  const [hourText, minuteText] = value.split(":");
  const hour = Number(hourText);
  const minute = Number(minuteText);
  const suffix = hour >= 12 ? "PM" : "AM";
  return `${hour % 12 || 12}:${String(minute).padStart(2, "0")} ${suffix}`;
}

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
  const heroImage = [cafe?.coverUrl].find((url): url is string => Boolean(url && !failedImages.includes(url)));
  const markImageFailed = (url: string) => setFailedImages((previous) => previous.includes(url) ? previous : [...previous, url]);
  const [shareNotice, setShareNotice] = useState("");
  const share = async () => {
    try {
      if (navigator.share) { await navigator.share({title:cafe?.displayName,url:window.location.href}); return; }
    } catch (error) { if (error instanceof Error && error.name === "AbortError") return; }
    try { await navigator.clipboard.writeText(window.location.href); setShareNotice("Link copied"); }
    catch { setShareNotice("Use your browser’s share menu."); }
  };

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

  const review = visibleFeatures.some(({key}) => key === "googleReviews");
  return <main className="cafe-page gv-home" style={guestThemeStyle(cafe.brandColor,cafe.guestTheme)}>
    <div className="gv-wrap">
      <section className="gv-hero" aria-label="Restaurant" data-testid="cafe-guest-hero">
        {heroImage && <div className="guest-cover gv-cover"><img key={heroImage} src={heroImage} alt="" onError={() => markImageFailed(heroImage)} /></div>}
        <button type="button" className="gv-share" onClick={share} aria-label="Share restaurant"><Share2 size={22} aria-hidden="true"/></button>
        <div className="gv-identity">
          {cafe.logoUrl && !failedImages.includes(cafe.logoUrl) && <img src={cafe.logoUrl} alt="" className="gv-logo" data-testid="img-public-cafe-logo" onError={() => markImageFailed(cafe.logoUrl!)} />}
          <h1 data-testid="text-public-cafe-name">{cafe.displayName}</h1>
          {cafe.welcomeMessage && <p data-testid="text-public-cafe-welcome">{cafe.welcomeMessage}</p>}
          {typeof cafe.googleRating === "number" && <div className="gv-rating" data-testid="text-cafe-google-rating"><span aria-label="Google">G</span> <strong>{cafe.googleRating.toFixed(1)}</strong> <Star size={16} fill="#ffc342" color="#ffc342" aria-hidden="true"/>{typeof cafe.googleReviewCount === "number" && <span className="gv-rating-count">{cafe.googleReviewCount.toLocaleString("en-IN")} reviews</span>}</div>}
          {shareNotice && <p role="status">{shareNotice}</p>}
        </div>
      </section>
      <div className="gv-body">
        {hasMenu && <Link href={`/cafe/${slug}/menu`} className="gv-menu-banner" data-testid="tile-public-cafe-feature-menu"><div><small>EXPLORE OUR MENU</small><strong>What would you like to have today?</strong></div><span><ArrowRight size={27} aria-hidden="true"/></span></Link>}
        <div className="gv-grid">{(["wifi","surpriseMe","games","offers"] as const).filter(key=>visibleFeatures.some(f=>f.key===key)).map(key=>{const m=modules[key];const Icon=m.icon;return <Link key={key} href={`/cafe/${slug}/${m.path}`} className={`gv-tile gv-${m.tone}`} data-testid={`tile-public-cafe-feature-${key}`}><Icon size={30} strokeWidth={2} aria-hidden="true"/><strong>{key==="offers"?"Offers":features.find(f=>f.key===key)?.label}</strong><small>{m.description}</small></Link>})}</div>
        {review && <Link href={`/cafe/${slug}/reviews`} className="gv-review" data-testid="tile-public-cafe-feature-googleReviews"><span className="gv-google" aria-hidden="true"><GoogleMark/></span><div><strong>How was your experience?</strong><small>Share a quick review on Google</small><span className="gv-review-cta">Write a review ↗</span></div></Link>}
        {cafe.operatingHours?.length === 7 && <section className="mt-5 rounded-2xl border border-[#dce2d9] bg-white/80 p-4 sm:p-5" aria-label="Opening hours" data-testid="section-public-cafe-hours">
          <div className="mb-3 flex items-baseline justify-between gap-3">
            <h2 className="cafe-display text-xl font-medium text-[#263b3a]">Opening hours</h2>
            <span className="text-xs text-[#73837b]">Local time</span>
          </div>
          <dl className="divide-y divide-[#e7e9e1]">
            {cafe.operatingHours.map((hours) => {
              const overnight = !hours.closed && Boolean(hours.opensAt && hours.closesAt && hours.closesAt <= hours.opensAt);
              return <div key={hours.day} className="flex items-center justify-between gap-4 py-2 text-sm">
                <dt className="font-medium text-[#43574e]">{WEEKDAY_LABELS[hours.day] ?? hours.day}</dt>
                <dd className="text-right text-[#535650]">
                  {hours.closed ? "Closed" : `${formatCafeTime(hours.opensAt!)} – ${formatCafeTime(hours.closesAt!)}${overnight ? " (next day)" : ""}`}
                </dd>
              </div>;
            })}
          </dl>
        </section>}
        <CafePublicActions name={cafe.displayName} contact={cafe.businessContact} xUrl={cafe.xUrl} youtubeUrl={cafe.youtubeUrl}/>
        {hasMenu && <nav className="gv-dock" aria-label="Guest navigation"><Link href={`/cafe/${slug}/menu`}><Utensils size={22} aria-hidden="true"/> View full menu</Link></nav>}
        {(cafe.description || cafe.businessContact.address) && <details className="gv-about"><summary>About this place</summary>{cafe.description && <p data-testid="text-public-cafe-description">{cafe.description}</p>}{cafe.businessContact.address && <p data-testid="text-public-cafe-address"><MapPin size={16} aria-hidden="true"/>{cafe.businessContact.address}</p>}</details>}
        <footer className="gv-footer"><a href="https://5-star.ai" target="_blank" rel="noreferrer" data-testid="link-powered-by-5star">Powered by 5-STAR.AI</a></footer>
      </div>
    </div>
  </main>;
}
