import { useEffect, useRef } from "react";
import { Link, useParams } from "wouter";
import { ArrowUpRight, Coffee, MapPin, Sparkles } from "lucide-react";
import { getGetPublicCafeRestaurantQueryKey, getGetPublicCafeSurpriseMeSettingsQueryKey, getGetPublicCafeEngagementQueryKey, useGetPublicCafeRestaurant, useGetPublicCafeSurpriseMeSettings, useGetPublicCafeEngagement } from "@workspace/api-client-react";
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
  const accent = cafe?.brandColor && /^#[0-9a-f]{6}$/i.test(cafe.brandColor) ? cafe.brandColor : "#527a70";
  const heroImage = cafe?.coverUrl || cafe?.businessContact.placeImageUrl;

  if (query.isLoading) {
    return (
      <main className="cafe-page min-h-[100dvh] bg-[#f4f3ec] px-4 py-10" role="status" aria-label="Loading Cafe page">
        <div className="mx-auto max-w-4xl animate-pulse">
          <div className="h-72 rounded-[2rem] bg-[#e2e8df]" />
          <div className="mx-auto mt-8 h-8 w-56 rounded bg-[#e2e8df]" />
          <div className="mx-auto mt-3 h-4 w-80 max-w-full rounded bg-[#e2e8df]" />
          <div className="mt-8 h-20 rounded-2xl bg-[#e2e8df]" />
        </div>
      </main>
    );
  }

  if (query.isError || !cafe) {
    return (
      <main className="cafe-page flex min-h-[100dvh] items-center justify-center bg-[#f4f3ec] px-5">
        <section className="max-w-md rounded-[1.5rem] border border-[#dce2d9] bg-[#fbfaf5] px-7 py-10 text-center shadow-sm" role="alert">
          <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-full bg-[#e5ece2] text-[#527a70]"><Coffee className="h-5 w-5" /></div>
          <h1 className="cafe-display mt-5 text-3xl font-medium text-[#263b3a]">This page isn’t available</h1>
          <p className="mt-3 text-sm leading-6 text-[#71827b]">The Cafe may have changed its page address or is not currently published.</p>
          <button type="button" onClick={() => query.refetch()} className="mt-6 rounded-lg border border-[#cbd8cd] px-4 py-2 text-sm font-semibold text-[#36564e] hover:bg-[#f0f3ec] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#527a70]" data-testid="button-retry-public-cafe">Try again</button>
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

  return (
    <main className="cafe-page min-h-[100dvh] bg-[#f4f3ec] pb-12">
      <div className="mx-auto max-w-5xl px-4 pt-4 sm:px-7 sm:pt-7">
        <div className="flex items-center justify-between pb-3">
          <a href="/" className="flex items-center gap-2 text-sm font-bold tracking-tight text-[#304c45]" aria-label="5-STAR.AI home" data-testid="link-cafe-brand">
            <span className="flex h-7 w-7 items-center justify-center rounded-lg bg-[#36564e] text-[#f4f3ec]"><span className="text-xs">5</span></span>
            <span>5-STAR<span className="text-[#789185]">.AI</span></span>
          </a>
          <span className="text-[10px] font-semibold uppercase tracking-[.17em] text-[#8b9a90]">Cafe & Restaurant</span>
        </div>
        <article className="cafe-enter overflow-hidden rounded-[1.8rem] border border-[#d6ded4] bg-[#fbfaf5] shadow-[0_28px_70px_-45px_rgba(38,59,58,.48)]" style={{ ["--cafe-brand" as string]: accent }}>
          <div className="relative min-h-[265px] overflow-hidden bg-[#dfe7de] sm:min-h-[360px]">
            {heroImage ? <img src={heroImage} alt={`${cafe.displayName} atmosphere`} className="absolute inset-0 h-full w-full object-cover" /> : <div className="cafe-soft-grid absolute inset-0" />}
            <div className="absolute inset-0 bg-gradient-to-t from-[#1f3932]/60 via-transparent to-[#1f3932]/10" />
            {cafe.logoUrl && <div className="absolute left-5 top-5 flex h-14 w-14 items-center justify-center overflow-hidden rounded-2xl border border-white/70 bg-[#fbfaf5] shadow-md sm:left-8 sm:top-8 sm:h-16 sm:w-16"><img src={cafe.logoUrl} alt={`${cafe.displayName} logo`} className="h-full w-full object-cover" data-testid="img-public-cafe-logo" /></div>}
            <div className="absolute bottom-6 left-5 right-5 text-white sm:bottom-8 sm:left-9 sm:right-9">
              <p className="mb-2 text-[10px] font-bold uppercase tracking-[.22em] text-white/85">A place to pause</p>
              <h1 className="cafe-display max-w-3xl text-4xl font-medium leading-[1.02] sm:text-6xl" data-testid="text-public-cafe-name">{cafe.displayName}</h1>
            </div>
          </div>
          <div className="px-5 py-7 sm:px-9 sm:py-9">
            <div className="mx-auto max-w-3xl">
              {cafe.welcomeMessage && <p className="cafe-display text-center text-2xl leading-snug text-[#36564e] sm:text-3xl" data-testid="text-public-cafe-welcome">{cafe.welcomeMessage}</p>}
              {cafe.description && <p className={`mx-auto max-w-2xl text-center text-sm leading-7 text-[#687a72] ${cafe.welcomeMessage ? "mt-4" : ""}`} data-testid="text-public-cafe-description">{cafe.description}</p>}
              {!cafe.description && !cafe.welcomeMessage && <p className="text-center text-sm leading-6 text-[#7a8981]">Make yourself at home.</p>}
              {cafe.businessContact.address && (
                <div className="mt-5 flex items-center justify-center gap-2 text-center text-xs text-[#7b8a82]" data-testid="text-public-cafe-address">
                  <MapPin className="h-3.5 w-3.5 shrink-0" /> {cafe.businessContact.address}
                </div>
              )}
            </div>

            <div className="mx-auto mt-7 max-w-3xl border-y border-[#e4e8df] py-3">
              <CafePublicActions name={cafe.displayName} contact={cafe.businessContact} xUrl={cafe.xUrl} youtubeUrl={cafe.youtubeUrl} />
            </div>

            {visibleFeatures.length > 0 && (
              <section className="mx-auto mt-8 max-w-3xl" aria-labelledby="public-cafe-highlights">
                <div className="mb-4 flex items-center justify-center gap-2 text-[#71827b]"><Sparkles className="h-4 w-4" /><h2 id="public-cafe-highlights" className="text-[10px] font-bold uppercase tracking-[.18em]">For your visit</h2></div>
                <div className="flex flex-wrap justify-center gap-2">
                  {visibleFeatures.map(({ key, label }) => key === "menu" ? (
                    <Link key={key} href={`/cafe/${slug}/menu`} className="flex items-center gap-2 rounded-full border border-[#cbd9cd] bg-[#edf3e9] px-4 py-2.5 text-xs font-semibold text-[#36564e] transition hover:-translate-y-0.5 hover:bg-[#e4ede1]" data-testid={`tile-public-cafe-feature-${key}`}>
                      <span className="h-1.5 w-1.5 rounded-full" style={{ backgroundColor: accent }} />
                      <span>{label}</span><span className="font-normal text-[#71827b]">View menu</span>
                    </Link>
                  ) : key === "surpriseMe" ? (
                    <Link key={key} href={`/cafe/${slug}/surprise-me`} className="flex items-center gap-2 rounded-full border border-[#cbd9cd] bg-[#edf3e9] px-4 py-2.5 text-xs font-semibold text-[#36564e] transition hover:-translate-y-0.5 hover:bg-[#e4ede1]" data-testid={`tile-public-cafe-feature-${key}`}>
                      <span className="h-1.5 w-1.5 rounded-full" style={{ backgroundColor: accent }} />
                      <span>{label}</span><span className="font-normal text-[#71827b]">Find a meal</span>
                    </Link>
                  ) : (
                    <Link key={key} href={`/cafe/${slug}/${key === "googleReviews" ? "reviews" : key === "offers" ? "offers" : key}`} className="flex items-center gap-2 rounded-full border border-[#cbd9cd] bg-[#edf3e9] px-4 py-2.5 text-xs font-semibold text-[#36564e] transition hover:-translate-y-0.5 hover:bg-[#e4ede1] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#527a70]" data-testid={`tile-public-cafe-feature-${key}`}>
                      <span className="h-1.5 w-1.5 rounded-full" style={{ backgroundColor: accent }} />
                      <span>{label}</span><span className="font-normal text-[#71827b]">Open</span>
                    </Link>
                  ))}
                </div>
              </section>
            )}
          </div>
        </article>
        <footer className="flex flex-col items-center justify-between gap-3 px-2 pt-6 text-[11px] text-[#8b9a90] sm:flex-row">
          <span>Made for good neighborhood places.</span>
          <a href="https://5-star.ai" className="inline-flex items-center gap-1.5 font-semibold text-[#667b71] hover:text-[#36564e]" target="_blank" rel="noreferrer" data-testid="link-powered-by-5star">Powered by 5-STAR.AI <ArrowUpRight className="h-3 w-3" /></a>
        </footer>
      </div>
    </main>
  );
}
