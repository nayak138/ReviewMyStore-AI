import { lazy, Suspense, useState, useEffect, useRef } from "react";
import { useParams } from "wouter";
import { ArrowLeft, Check, ChevronDown, ChevronUp, Copy, Eye, EyeOff, RotateCcw, Star, Wifi, Gamepad2, Gift } from "lucide-react";
import { trackCafeAnalyticsEvent } from "./cafeAnalyticsTracker";
import {
  CafeEngagementKeywordCategory,
  CafeEngagementOfferScheduleType,
  CafeEngagementOfferStatus,
  CafeEngagementManagementInputWifiPasswordAction,
  getGetPublicCafeEngagementQueryKey,
  getGetPublicCafeWifiCredentialQueryKey,
  getGetPublicCafeReviewSettingsQueryKey,
  getGetPublicCafeOffersQueryKey,
  useGetPublicCafeEngagement,
  useGetPublicCafeWifiCredential,
  useGetPublicCafeReviewSettings,
  useGetPublicCafeOffers,
  useGeneratePublicCafeReviewDraft,
  useGetCafeEngagementManagement,
  getGetCafeEngagementManagementQueryKey,
  useUpdateCafeEngagementManagement,
  type CafeEngagementManagementInput,
  type CafeEngagementManagement,
} from "@workspace/api-client-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useToast } from "@/hooks/use-toast";
import "@/pages/cafe-restaurant/cafe-restaurant.css";

const LocalGames = lazy(() => import("./CafeLocalGames"));

function CafePublicFrame({ name, kicker, children }: { name: string; kicker: string; children: React.ReactNode }) {
  return (
    <main className="cafe-page min-h-[100dvh] bg-[#f4f3ec] px-4 py-5 sm:px-7 sm:py-8">
      <div className="mx-auto max-w-3xl">
        <header className="mb-6 flex items-center justify-between">
          <a href="/" className="flex items-center gap-2 text-sm font-bold text-[#304c45]" data-testid="link-cafe-brand">
            <span className="flex h-7 w-7 items-center justify-center rounded-lg bg-[#36564e] text-[#f4f3ec]">5</span>
            <span>5-STAR<span className="text-[#789185]">.AI</span></span>
          </a>
          <span className="text-[10px] font-semibold uppercase tracking-[.17em] text-[#8b9a90]">Cafe & Restaurant</span>
        </header>
        <article className="cafe-enter overflow-hidden rounded-[1.8rem] border border-[#d6ded4] bg-[#fbfaf5] shadow-[0_28px_70px_-45px_rgba(38,59,58,.48)]">
          <div className="cafe-soft-grid border-b border-[#e4e8df] px-6 py-7 sm:px-10 sm:py-9">
            <p className="mb-2 text-[10px] font-bold uppercase tracking-[.2em] text-[#7b9085]">{kicker}</p>
            <h1 className="cafe-display text-4xl font-medium leading-tight text-[#263b3a] sm:text-5xl" data-testid="text-cafe-utility-name">{name}</h1>
          </div>
          <div className="p-5 sm:p-9">{children}</div>
        </article>
        <footer className="flex items-center justify-between px-2 pt-5 text-[11px] text-[#8b9a90]">
          <a href={`/cafe/${useParams<{ slug: string }>().slug}`} className="inline-flex items-center gap-1.5 hover:text-[#36564e]" data-testid="link-back-cafe"><ArrowLeft className="h-3.5 w-3.5" /> Cafe home</a>
          <span>Made for good neighborhood places.</span>
        </footer>
      </div>
    </main>
  );
}

function extractApiError(error: unknown): { status?: number; code?: string; message?: string } {
  if (!error || typeof error !== "object") return {};
  const err = error as {
    status?: unknown;
    message?: unknown;
    data?: { code?: unknown; message?: unknown } | null;
    response?: { status?: unknown };
  };
  const status = typeof err.status === "number"
    ? err.status
    : typeof err.response?.status === "number"
      ? err.response.status
      : undefined;
  const code = typeof err.data?.code === "string" ? err.data.code : undefined;
  const message = typeof err.data?.message === "string" && err.data.message.trim()
    ? err.data.message.trim()
    : undefined;
  return { status, code, message };
}

function isDisabledUtilityError(error: unknown): boolean {
  const { status, code } = extractApiError(error);
  return status === 404 || code === "NOT_FOUND" || code === "FEATURE_DISABLED";
}

function PublicQueryError({
  retry,
  error,
  slug,
  featureName,
}: {
  retry: () => void;
  error?: unknown;
  slug: string;
  featureName: string;
}) {
  if (isDisabledUtilityError(error)) {
    const { message } = extractApiError(error);
    return (
      <div
        className="rounded-2xl border border-[#dce2d9] bg-[#f5f6ef] p-6 text-center"
        role="status"
        data-testid="status-cafe-utility-unavailable"
      >
        <p className="text-sm font-medium text-[#36564e]">
          {message || `${featureName} is currently unavailable at this Cafe.`}
        </p>
        <a
          href={`/cafe/${slug}`}
          className="mt-4 inline-flex items-center gap-1.5 rounded-lg border border-[#cbd8cd] bg-[#fbfaf5] px-4 py-2 text-sm font-semibold text-[#36564e] hover:bg-[#edf3e9] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#527a70]"
          data-testid="button-back-to-cafe"
        >
          <ArrowLeft className="h-4 w-4" />
          Back to Cafe
        </a>
      </div>
    );
  }
  return <div className="rounded-2xl border border-[#e1c6bf] bg-[#fff9f5] p-6 text-center" role="alert" data-testid="error-cafe-utility"><p className="text-sm text-[#705d56]">This guest feature could not be loaded.</p><button type="button" onClick={retry} className="mt-3 rounded-lg border border-[#cbd8cd] px-4 py-2 text-sm font-semibold text-[#36564e] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#527a70]" data-testid="button-retry-cafe-utility">Try again</button></div>;
}

export function CafeWifiPage() {
  const { slug = "" } = useParams<{ slug: string }>();
  const { toast } = useToast();
  const wifi = useGetPublicCafeWifiCredential(slug, { query: { queryKey: getGetPublicCafeWifiCredentialQueryKey(slug), enabled: !!slug, staleTime: 0, gcTime: 0 }, request: { cache: "no-store" } });
  const [visible, setVisible] = useState(false);
  const [copyStatus, setCopyStatus] = useState<"idle" | "password" | "network" | "manual">("idle");
  const copyTimerRef = useRef<number | null>(null);
  const trackedOpenRef = useRef<string | null>(null);
  useEffect(() => {
    if (wifi.data && slug && trackedOpenRef.current !== slug) {
      trackedOpenRef.current = slug;
      trackCafeAnalyticsEvent(slug, "feature_open", "wifi");
    }
  }, [wifi.data, slug]);
  useEffect(() => () => {
    if (copyTimerRef.current !== null) window.clearTimeout(copyTimerRef.current);
  }, []);
  const copyPassword = async () => {
    if (copyTimerRef.current !== null) {
      window.clearTimeout(copyTimerRef.current);
      copyTimerRef.current = null;
    }
    setCopyStatus("idle");
    const isOpenNetwork = wifi.data?.networkType === "OPEN";
    const value = isOpenNetwork ? wifi.data?.ssid ?? "" : wifi.data?.password ?? "";
    try {
      if (typeof navigator.clipboard?.writeText !== "function") throw new Error("Clipboard unavailable");
      await navigator.clipboard.writeText(value);
      trackCafeAnalyticsEvent(slug, "wifi_copy");
      setCopyStatus(isOpenNetwork ? "network" : "password");
      toast({
        title: isOpenNetwork ? "Network name copied" : "Wi-Fi password copied",
        description: "Paste it into your device Wi-Fi settings.",
      });
      copyTimerRef.current = window.setTimeout(() => {
        setCopyStatus("idle");
        copyTimerRef.current = null;
      }, 3500);
    } catch {
      setCopyStatus("manual");
      if (isOpenNetwork) {
        window.setTimeout(() => {
          const networkName = document.getElementById("wifi-network-name-manual") as HTMLInputElement | null;
          networkName?.focus();
          networkName?.select();
        }, 0);
      } else {
        setVisible(true);
        window.setTimeout(() => {
          const password = document.getElementById("wifi-password-manual") as HTMLInputElement | null;
          password?.focus();
          password?.select();
        }, 0);
      }
    }
  };
  const copied = copyStatus === "password" || copyStatus === "network";
  return <CafePublicFrame name="Guest Wi-Fi" kicker="A little more connected"><section className="mx-auto max-w-lg">
    <div className="mb-5 flex h-12 w-12 items-center justify-center rounded-2xl bg-[#e5ece2] text-[#527a70]"><Wifi className="h-5 w-5" /></div>
    <h2 className="cafe-display text-2xl text-[#36564e]">Stay a while. Stay connected.</h2>
    <p className="mt-2 text-sm leading-6 text-[#71827b]">Connect to the guest network while you enjoy your visit.</p>
    {wifi.isLoading ? <div className="mt-6 space-y-3" role="status" aria-label="Loading Wi-Fi details"><div className="h-12 animate-pulse rounded-xl bg-[#e5ece2]" /><div className="h-12 animate-pulse rounded-xl bg-[#e5ece2]" /></div> :
      wifi.isError || !wifi.data ? <div className="mt-6"><PublicQueryError error={wifi.error} slug={slug} featureName="Guest Wi-Fi" retry={() => wifi.refetch()} /></div> :
      <div className="mt-6 space-y-3" data-testid="panel-wifi-details">
        <div className="flex items-center justify-between gap-2 rounded-xl border border-[#dce2d9] bg-[#f5f6ef] p-4"><div className="min-w-0 flex-1"><span className="block text-[10px] font-bold uppercase tracking-widest text-[#87968d]">Network name</span><input id="wifi-network-name-manual" type="text" readOnly value={wifi.data.ssid} onClick={copyPassword} onFocus={(e) => e.currentTarget.select()} className="mt-1 w-full cursor-pointer bg-transparent text-left font-semibold text-[#36564e] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#527a70]" data-testid="button-copy-password-from-ssid" aria-label={wifi.data.networkType === "OPEN" ? "Network name, tap to copy" : "Network name, tap to copy Wi-Fi password"} /></div><button type="button" aria-label={wifi.data.networkType === "OPEN" ? "Copy network name" : "Copy Wi-Fi password"} onClick={copyPassword} className={`inline-flex items-center gap-1.5 rounded-lg px-2.5 py-2 text-xs font-semibold transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#527a70] ${copied ? "bg-[#e5ece2] text-[#36564e]" : "text-[#527a70] hover:bg-[#e5ece2]"}`} data-testid="button-copy-wifi-password-from-ssid">{copied ? <><Check className="h-4 w-4" />Copied</> : <Copy className="h-4 w-4" />}</button></div>
        {wifi.data.networkType === "SECURED" && <div className="flex items-center justify-between gap-2 rounded-xl border border-[#dce2d9] bg-[#f5f6ef] p-4"><div className="min-w-0 flex-1"><span className="block text-[10px] font-bold uppercase tracking-widest text-[#87968d]">Password</span><div className="mt-1 flex gap-2"><input id="wifi-password-manual" type={visible ? "text" : "password"} readOnly value={wifi.data.password ?? ""} aria-label="Wi-Fi password, select to copy manually" onFocus={(e) => e.currentTarget.select()} className="min-w-0 flex-1 bg-transparent font-mono text-[#36564e] focus-visible:outline-none" data-testid="input-wifi-password-manual" /><button type="button" onClick={() => setVisible((v) => !v)} className="rounded-lg p-2 text-[#527a70] hover:bg-[#e5ece2] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#527a70]" aria-label={visible ? "Hide Wi-Fi password" : "Reveal Wi-Fi password"} data-testid="button-toggle-wifi-password">{visible ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}</button></div></div></div>}
        <p className={`min-h-5 text-center text-xs font-medium ${copyStatus === "manual" ? "text-[#8b6d60]" : "text-[#36564e]"}`} aria-live="polite" data-testid="status-wifi-copy">{copyStatus === "password" ? "Password copied" : copyStatus === "network" ? "Network name copied" : copyStatus === "manual" ? wifi.data.networkType === "OPEN" ? "Could not copy automatically. The open network has no password; copy the network name manually." : "Could not copy automatically. The password is revealed and selected above so you can copy it manually." : ""}</p>
      </div>}
  </section></CafePublicFrame>;
}

export function CafeGamesPage() {
  const { slug = "" } = useParams<{ slug: string }>();
  const query = useGetPublicCafeEngagement(slug, { query: { queryKey: getGetPublicCafeEngagementQueryKey(slug), enabled: !!slug } });
  const trackedOpenRef = useRef<string | null>(null);
  useEffect(() => {
    if (query.data && slug && (query.data.games.ticTacToe || query.data.games.memoryMatch) && trackedOpenRef.current !== slug) {
      trackedOpenRef.current = slug;
      trackCafeAnalyticsEvent(slug, "feature_open", "games");
    }
  }, [query.data, slug]);
  if (query.isLoading) return <CafePublicFrame name="Games" kicker="Take a little break"><div className="space-y-4" role="status"><div className="h-48 animate-pulse rounded-2xl bg-[#e5ece2]" /><div className="h-48 animate-pulse rounded-2xl bg-[#e5ece2]" /></div></CafePublicFrame>;
  if (query.isError || !query.data) return <CafePublicFrame name="Games" kicker="Take a little break"><PublicQueryError error={query.error} slug={slug} featureName="Games" retry={() => query.refetch()} /></CafePublicFrame>;
  const games = query.data.games;
  if (!games.ticTacToe && !games.memoryMatch) {
    return <CafePublicFrame name={query.data.cafeName} kicker="A little play between sips"><PublicQueryError error={{ status: 404, data: { code: "NOT_FOUND", message: "Games are currently unavailable at this Cafe." } }} slug={slug} featureName="Games" retry={() => query.refetch()} /></CafePublicFrame>;
  }
  return <CafePublicFrame name={query.data.cafeName} kicker="A little play between sips"><Suspense fallback={<div className="space-y-4" role="status" aria-label="Loading local games"><div className="h-48 animate-pulse rounded-2xl bg-[#e5ece2]" /></div>}><LocalGames ticTacToe={games.ticTacToe} memoryMatch={games.memoryMatch} onGameStart={(game) => trackCafeAnalyticsEvent(slug, "game_start", game)} onGameComplete={(game) => trackCafeAnalyticsEvent(slug, "game_complete", game)} /></Suspense></CafePublicFrame>;
}

export function CafeReviewsPage() {
  const { slug = "" } = useParams<{ slug: string }>();
  const query = useGetPublicCafeReviewSettings(slug, { query: { queryKey: getGetPublicCafeReviewSettingsQueryKey(slug), enabled: !!slug } });
  const [rating, setRating] = useState<number | null>(null);
  const [products, setProducts] = useState<string[]>([]);
  const [experiences, setExperiences] = useState<string[]>([]);
  const [note, setNote] = useState("");
  const [draft, setDraft] = useState("");
  const [draftCopyStatus, setDraftCopyStatus] = useState<"idle" | "copied" | "manual">("idle");
  const [session] = useState(() => {
    try { const key = `cafe_review_${slug}`; const existing = sessionStorage.getItem(key); if (existing) return existing; const id = crypto.randomUUID(); sessionStorage.setItem(key, id); return id; } catch { return crypto.randomUUID(); }
  });
  const generate = useGeneratePublicCafeReviewDraft({ mutation: { onSuccess: (result) => setDraft(result.reviewText) } });
  const trackedOpenRef = useRef<string | null>(null);
  useEffect(() => {
    if (query.data && slug && trackedOpenRef.current !== slug) {
      trackedOpenRef.current = slug;
      trackCafeAnalyticsEvent(slug, "feature_open", "google_reviews");
    }
  }, [query.data, slug]);
  if (query.isLoading) return <CafePublicFrame name="Google Reviews" kicker="Your visit, in your words"><div className="h-[480px] animate-pulse rounded-2xl bg-[#e5ece2]" role="status" /></CafePublicFrame>;
  if (query.isError || !query.data) return <CafePublicFrame name="Google Reviews" kicker="Your visit, in your words"><PublicQueryError error={query.error} slug={slug} featureName="Google Reviews" retry={() => query.refetch()} /></CafePublicFrame>;
  const settings = query.data;
  const generateErrorInfo = generate.isError ? extractApiError(generate.error) : null;
  const isAllowanceExhausted = Boolean(
    generateErrorInfo &&
      (generateErrorInfo.status === 429 ||
        generateErrorInfo.code === "REGENERATION_LIMIT_REACHED" ||
        generateErrorInfo.code === "AI_QUOTA_EXHAUSTED" ||
        generateErrorInfo.code === "GENERATION_LIMIT_REACHED" ||
        generateErrorInfo.code === "RATE_LIMITED"),
  );
  const generateErrorMessage = isAllowanceExhausted
    ? generateErrorInfo?.message ||
      "You've reached the review draft allowance for now. You can still write your own review directly on Google below."
    : "Draft unavailable. Please try again.";
  const toggle = (id: string, current: string[], set: (v: string[]) => void) => set(current.includes(id) ? current.filter((x) => x !== id) : [...current, id]);
  const googleDestination = () => {
    let destination = "";
    try {
      const configured = new URL(settings.googleReviewUrl);
      if (configured.protocol === "https:" && (configured.hostname === "google.com" || configured.hostname.endsWith(".google.com"))) {
        destination = configured.toString();
      }
    } catch {
      // Invalid business URLs fall back to a Google search for the Cafe's reviews.
    }
    if (!destination) {
      const fallback = new URL("https://www.google.com/search");
      fallback.searchParams.set("q", `${settings.cafeName} Google reviews`);
      destination = fallback.toString();
    }
    return destination;
  };
  const openGoogle = () => {
    trackCafeAnalyticsEvent(slug, "google_review_click");
    window.open(googleDestination(), "_blank", "noopener,noreferrer");
  };
  const handleDraft = () => {
    if (!rating) return;
    generate.mutate({ slug, data: { sessionId: session, rating, productServiceKeywordIds: products, experienceKeywordIds: experiences, ...(note.trim() ? { note: note.trim() } : {}) } });
  };
  const copyAndOpen = () => {
    if (!draft.trim()) return;
    setDraftCopyStatus("idle");
    trackCafeAnalyticsEvent(slug, "google_review_click");
    let copyPromise: Promise<void> | null = null;
    try {
      if (typeof navigator.clipboard?.writeText === "function") copyPromise = navigator.clipboard.writeText(draft);
    } catch {
      // Keep the manual-copy path available below.
    }
    const destination = googleDestination();
    const googleWindow = window.open("", "_blank");
    if (googleWindow) {
      try { googleWindow.opener = null; } catch { /* Keep the reserved tab and navigate it below. */ }
    } else {
      window.open(destination, "_blank", "noopener,noreferrer");
    }
    void (async () => {
      try {
        if (!copyPromise) throw new Error("Clipboard unavailable");
        await copyPromise;
        trackCafeAnalyticsEvent(slug, "review_draft_copy");
        setDraftCopyStatus("copied");
      } catch {
        setDraftCopyStatus("manual");
      } finally {
        if (googleWindow) {
          try { googleWindow.location.href = destination; } catch { /* The destination still opened in the reserved window. */ }
        }
      }
    })();
  };
  const keywords = (title: string, items: typeof settings.productServiceKeywords, selected: string[], setter: (v: string[]) => void, tid: string) => <fieldset className="mt-7"><legend className="mb-3 text-sm font-semibold text-[#36564e]">{title}</legend><div className="flex flex-wrap gap-2">{items.map((item) => { const on = selected.includes(item.id); return <button key={item.id} type="button" aria-pressed={on} onClick={() => toggle(item.id, selected, setter)} className={`rounded-full border px-3.5 py-2 text-sm transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#527a70] ${on ? "border-[#527a70] bg-[#36564e] text-white" : "border-[#d6ded4] bg-[#fbfaf5] text-[#526a60] hover:bg-[#edf3e9]"}`} data-testid={`${tid}-${item.id}`}>{item.label}</button>; })}</div>{items.length === 0 && <p className="text-xs text-[#87968d]">No suggestions added yet.</p>}</fieldset>;
  return <CafePublicFrame name={settings.cafeName} kicker="Google Reviews"><div className="mx-auto max-w-xl">
    <p className="text-sm leading-6 text-[#71827b]">Tell others about your visit. Choose what feels right, or head straight to Google to write in your own words.</p>
    <section className="mt-7" aria-labelledby="cafe-review-rating-heading" data-testid="section-review-rating"><h2 id="cafe-review-rating-heading" className="text-sm font-semibold text-[#36564e]">1. How was your visit?</h2><div className="mt-3 flex gap-1.5" role="radiogroup" aria-label="Choose a star rating">{[1,2,3,4,5].map((n) => <button key={n} type="button" role="radio" aria-checked={rating === n} aria-label={`${n} stars`} onClick={() => setRating(n)} className="rounded-lg p-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#527a70]" data-testid={`button-review-rating-${n}`}><Star className={`h-8 w-8 ${rating !== null && n <= rating ? "fill-[#d7a949] text-[#d7a949]" : "text-[#b5c0b6]"}`} /></button>)}</div></section>
    <div data-testid="section-review-product-keywords">{keywords("2. Product / Service", settings.productServiceKeywords, products, setProducts, "button-review-product-keyword")}</div>
    <div data-testid="section-review-experience-keywords">{keywords("3. How was the experience? (optional)", settings.experienceKeywords, experiences, setExperiences, "button-review-experience-keyword")}</div>
    <section className="mt-7" data-testid="section-review-note"><label htmlFor="cafe-review-note" className="mb-2 block text-sm font-semibold text-[#36564e]">4. Add a note <span className="font-normal text-[#87968d]">(optional)</span></label><textarea id="cafe-review-note" value={note} maxLength={500} onChange={(e) => setNote(e.target.value)} placeholder="Anything else you’d like to mention?" className="min-h-24 w-full resize-y rounded-xl border border-[#d6ded4] bg-[#fffefa] p-3 text-sm text-[#36564e] placeholder:text-[#9aa69e] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#527a70]" data-testid="textarea-review-note" /><p className="mt-1 text-right text-[11px] text-[#87968d]">{note.length}/500</p></section>
    <section className="mt-7 rounded-2xl border border-[#dce2d9] bg-[#f5f6ef] p-4 sm:p-5" data-testid="section-generate-review-draft"><h2 className="text-sm font-semibold text-[#36564e]">5. Generate a review draft</h2><p className="mt-1 text-xs leading-5 text-[#71827b]">Your selections help shape a draft. Review and edit it before copying to Google.</p><Button type="button" onClick={handleDraft} disabled={generate.isPending} className="mt-4 w-full bg-[#36564e] text-[#fbfaf5] hover:bg-[#29463f]" data-testid="button-generate-cafe-review">{generate.isPending ? "Preparing your draft…" : draft ? "Generate another draft" : "Generate review draft"}</Button>{!rating && <p className="mt-2 text-xs text-[#87968d]" role="status">Choose a rating to generate a draft. You can write directly on Google at any time.</p>}{generate.isError && <p className="mt-2 text-xs text-[#a34f42]" role="alert" data-testid="error-generate-cafe-review">{generateErrorMessage}</p>}{draft && <><label htmlFor="cafe-review-draft" className="mt-4 block text-xs font-semibold text-[#526a60]">Your editable draft</label><textarea id="cafe-review-draft" value={draft} onChange={(e) => setDraft(e.target.value)} className="mt-2 min-h-32 w-full rounded-xl border border-[#d6ded4] bg-[#fffefa] p-3 text-sm leading-6 text-[#36564e] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#527a70]" data-testid="textarea-review-draft" /><Button type="button" variant="outline" onClick={copyAndOpen} className="mt-3 w-full border-[#b8cbb8] text-[#36564e]" data-testid="button-copy-and-open-google"><Copy className="mr-2 h-4 w-4" />Copy draft and open Google</Button><p className="mt-2 text-center text-[11px] text-[#87968d]" aria-live="polite" data-testid="status-review-draft-copy">{draftCopyStatus === "copied" ? "Draft copied. Paste it into Google to submit." : draftCopyStatus === "manual" ? "Copy could not be completed. Select the draft above and copy it manually, then paste it into Google." : "Google opens separately. Paste and submit your review there."}</p></>}</section>
    <section className="mt-6 rounded-2xl border border-[#dce2d9] p-4 sm:p-5" data-testid="section-write-own-review"><h2 className="text-sm font-semibold text-[#36564e]">6. Write your own review</h2><p className="mt-1 text-xs leading-5 text-[#71827b]">Go directly to Google and write whatever you’d like.</p><Button type="button" variant="outline" onClick={openGoogle} className="mt-4 w-full border-[#b8cbb8] text-[#36564e]" data-testid="button-write-own-google">Write your own review on Google</Button></section>
  </div></CafePublicFrame>;
}

export function CafeOffersPage() {
  const { slug = "" } = useParams<{ slug: string }>();
  const query = useGetPublicCafeOffers(slug, { query: { queryKey: getGetPublicCafeOffersQueryKey(slug), enabled: !!slug } });
  const [expandedIds, setExpandedIds] = useState<string[]>([]);
  const trackedOpenRef = useRef<string | null>(null);
  useEffect(() => {
    if (query.data && slug && trackedOpenRef.current !== slug) {
      trackedOpenRef.current = slug;
      trackCafeAnalyticsEvent(slug, "feature_open", "offers");
    }
  }, [query.data, slug]);
  if (query.isLoading) return <CafePublicFrame name="Offers" kicker="A little something extra"><div className="space-y-3" role="status">{[1,2].map((i) => <div key={i} className="h-28 animate-pulse rounded-2xl bg-[#e5ece2]" />)}</div></CafePublicFrame>;
  if (query.isError || !query.data) return <CafePublicFrame name="Offers" kicker="A little something extra"><PublicQueryError error={query.error} slug={slug} featureName="Offers" retry={() => query.refetch()} /></CafePublicFrame>;
  const toggleOfferDetails = (offerId: string) => {
    const isExpanded = expandedIds.includes(offerId);
    if (isExpanded) {
      setExpandedIds((current) => current.filter((id) => id !== offerId));
    } else {
      setExpandedIds((current) => [...current, offerId]);
      trackCafeAnalyticsEvent(slug, "offer_detail_view");
    }
  };
  return <CafePublicFrame name={query.data.cafeName} kicker="Offers & small pleasures"><div className="mx-auto max-w-xl"><div className="mb-5 flex h-12 w-12 items-center justify-center rounded-2xl bg-[#e5ece2] text-[#527a70]"><Gift className="h-5 w-5" /></div><h2 className="cafe-display text-2xl text-[#36564e]">A little something for your visit.</h2><div className="mt-5 space-y-3">{query.data.offers.map((offer) => {
    const expanded = expandedIds.includes(offer.id);
    return <article key={offer.id} className="rounded-2xl border border-[#dce2d9] bg-[#f7f7f0] p-5" data-testid={`card-cafe-offer-${offer.id}`}><div className="flex items-start justify-between gap-3"><h3 className="text-lg font-semibold text-[#36564e]" data-testid={`text-cafe-offer-title-${offer.id}`}>{offer.title}</h3><button type="button" aria-expanded={expanded} onClick={() => toggleOfferDetails(offer.id)} className="inline-flex shrink-0 items-center gap-1 rounded-lg border border-[#d0dad1] bg-[#fbfaf5] px-2.5 py-1.5 text-xs font-semibold text-[#36564e] hover:bg-[#edf3e9] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#527a70]" data-testid={`button-cafe-offer-details-${offer.id}`}>{expanded ? <>Hide details<ChevronUp className="h-3.5 w-3.5" /></> : <>View details<ChevronDown className="h-3.5 w-3.5" /></>}</button></div><p className="mt-2 text-sm leading-6 text-[#63776d]">{offer.summary}</p>{expanded && <div className="mt-3 space-y-1.5 border-t border-[#e1e7df] pt-3 text-xs leading-5 text-[#75867d]" data-testid={`panel-cafe-offer-details-${offer.id}`}>{offer.terms ? <p>{offer.terms}</p> : <p>Ask staff for current availability.</p>}{offer.endsAt && <p className="text-[11px] text-[#87968d]">Valid until {new Date(offer.endsAt).toLocaleString("en-IN", { timeZone: query.data.timeZone || "Asia/Kolkata", day: "numeric", month: "short", hour: "numeric", minute: "2-digit" })}</p>}</div>}</article>;
  })}</div>{query.data.offers.length === 0 && <p className="mt-5 rounded-xl bg-[#f5f6ef] p-5 text-sm text-[#71827b]" data-testid="empty-cafe-offers">There are no active offers right now.</p>}</div></CafePublicFrame>;
}

type DraftKeyword = { id?: string; category: typeof CafeEngagementKeywordCategory[keyof typeof CafeEngagementKeywordCategory]; label: string; sortOrder: number };
type DraftOffer = { id?: string; title: string; summary: string; terms: string; status: typeof CafeEngagementOfferStatus[keyof typeof CafeEngagementOfferStatus]; scheduleType: typeof CafeEngagementOfferScheduleType[keyof typeof CafeEngagementOfferScheduleType]; startsAt: string | null; endsAt: string | null; sortOrder: number };
function managementInput(data: CafeEngagementManagement, password: { action: typeof CafeEngagementManagementInputWifiPasswordAction[keyof typeof CafeEngagementManagementInputWifiPasswordAction]; text: string }, keywords: DraftKeyword[] = data.reviewKeywords, offers: DraftOffer[] = data.offers): CafeEngagementManagementInput {
  const wifi: CafeEngagementManagementInput["wifi"] = { enabled: data.wifi.enabled, ssid: data.wifi.ssid, networkType: data.wifi.networkType, passwordAction: password.action };
  if (password.action === "SET") wifi.password = password.text;
  return { wifi, games: { ...data.games }, reviews: { enabled: data.reviews.enabled, campaignId: data.reviews.campaignId }, reviewKeywords: keywords.map((k, i) => ({ ...(k.id ? { id: k.id } : {}), category: k.category, label: k.label.trim(), sortOrder: i })), offersEnabled: data.offersEnabled, offers: offers.map((o, i) => ({ ...(o.id ? { id: o.id } : {}), title: o.title.trim(), summary: o.summary.trim(), terms: o.terms.trim(), status: o.status, scheduleType: o.scheduleType, startsAt: o.startsAt, endsAt: o.endsAt, sortOrder: i })) };
}

function LegacyCafeEngagementManager({ profileId, canManage }: { profileId: string; canManage: boolean }) {
  const { toast } = useToast();
  const query = useGetCafeEngagementManagement(profileId, { query: { queryKey: getGetCafeEngagementManagementQueryKey(profileId), enabled: !!profileId } });
  const update = useUpdateCafeEngagementManagement();
  const [keywords, setKeywords] = useState<DraftKeyword[] | null>(null);
  const [offers, setOffers] = useState<DraftOffer[] | null>(null);
  const [newKeyword, setNewKeyword] = useState("");
  const [newKeywordCategory, setNewKeywordCategory] = useState<typeof CafeEngagementKeywordCategory[keyof typeof CafeEngagementKeywordCategory]>(CafeEngagementKeywordCategory.PRODUCT_SERVICE);
  const [newOffer, setNewOffer] = useState({ title: "", summary: "", terms: "" });
  const [passwordAction, setPasswordAction] = useState<typeof CafeEngagementManagementInputWifiPasswordAction[keyof typeof CafeEngagementManagementInputWifiPasswordAction]>(CafeEngagementManagementInputWifiPasswordAction.KEEP);
  const [passwordText, setPasswordText] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const data = query.data;
  if (query.isLoading) return <section className="mt-7 space-y-3" aria-label="Loading guest features"><div className="h-32 animate-pulse rounded-2xl bg-[#e5ece2]" /><div className="h-32 animate-pulse rounded-2xl bg-[#e5ece2]" /></section>;
  if (query.isError || !data) return <section className="mt-7 rounded-2xl border border-[#e1c6bf] bg-[#fff9f5] p-5" role="alert"><p className="text-sm">Guest feature settings could not be loaded.</p><Button variant="outline" className="mt-3" onClick={() => query.refetch()} data-testid="button-retry-cafe-engagement">Try again</Button></section>;
  const editable = canManage && data.canManage;
  const currentKeywords = keywords ?? data.reviewKeywords;
  const currentOffers = offers ?? data.offers;
  const patch = (value: Partial<CafeEngagementManagement>) => query.data && query.refetch();
  const save = () => update.mutate({ profileId, data: managementInput(data, { action: passwordAction, text: passwordText }, currentKeywords, currentOffers) }, {
    onSuccess: () => { setKeywords(null); setOffers(null); setPasswordAction("KEEP"); setPasswordText(""); query.refetch(); toast({ title: "Guest features saved" }); },
    onError: (error) => toast({ title: "Could not save guest features", description: error.message, variant: "destructive" }),
  });
  const saveChanged = (next: CafeEngagementManagementInput) => update.mutate({ profileId, data: next }, {
    onSuccess: () => { query.refetch(); toast({ title: "Guest feature updated" }); },
    onError: (error) => toast({ title: "Could not update settings", description: error.message, variant: "destructive" }),
  });
  const direct = (patcher: (d: CafeEngagementManagement) => CafeEngagementManagementInput) => { if (editable) saveChanged(patcher(data)); };
  const toggle = (label: string, checked: boolean, testId: string, onChange: (v: boolean) => void) => <label className="flex items-center justify-between gap-3 rounded-xl border border-[#dce2d9] bg-[#f7f7f0] px-4 py-3"><span className="text-sm font-medium text-[#36564e]">{label}</span><input type="checkbox" checked={checked} disabled={!editable || update.isPending} onChange={(e) => onChange(e.target.checked)} className="h-4 w-4 accent-[#527a70] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#527a70]" data-testid={testId} /></label>;
  return <section className="mt-7 rounded-2xl border border-[#dce2d9] bg-[#fbfaf5] p-5 sm:p-7" aria-labelledby="cafe-engagement-heading" data-testid="panel-cafe-engagement">
    <header className="mb-6 flex flex-col justify-between gap-3 sm:flex-row sm:items-end"><div><p className="mb-1 text-[10px] font-bold uppercase tracking-[.17em] text-[#8a9a90]">The guest experience</p><h2 id="cafe-engagement-heading" className="cafe-display text-2xl font-medium">Wi-Fi, games, reviews & offers</h2><p className="mt-2 text-sm text-[#73837b]">{editable ? "Set up the small details that make a visit easier." : "You have VIEW access. The owner or a MANAGE teammate can edit these settings."}</p></div><span className={`w-fit rounded-full px-3 py-1.5 text-[10px] font-bold uppercase tracking-wider ${editable ? "bg-[#e5ece2] text-[#426c5a]" : "bg-[#f3ebda] text-[#94693e]"}`} data-testid="status-cafe-engagement-permission">{editable ? "Manage access" : "View only"}</span></header>
    <div className="space-y-7">
      <section aria-labelledby="cafe-wifi-settings-heading"><div className="mb-3 flex items-center gap-2 text-[#527a70]"><Wifi className="h-4 w-4" /><h3 id="cafe-wifi-settings-heading" className="text-sm font-semibold text-[#36564e]">Guest Wi-Fi</h3></div><div className="grid gap-3 sm:grid-cols-2">{toggle("Enable Wi-Fi details",data.wifi.enabled,"toggle-cafe-wifi-enabled",(enabled)=>direct((d)=>({ ...managementInput(d,{action:"KEEP",text:""}),wifi:{enabled,ssid:d.wifi.ssid,networkType:d.wifi.networkType,passwordAction:"KEEP"} })))}<label className="text-xs font-semibold text-[#657771]">Network name<Input value={data.wifi.ssid} disabled={!editable} maxLength={64} onChange={(e)=>saveChanged({...managementInput(data,{action:"KEEP",text:""}),wifi:{enabled:data.wifi.enabled,ssid:e.target.value,networkType:data.wifi.networkType,passwordAction:"KEEP"}})} className="mt-2" data-testid="input-cafe-wifi-ssid" /></label><label className="text-xs font-semibold text-[#657771]">Network security<select value={data.wifi.networkType} disabled={!editable} onChange={(e)=>saveChanged({...managementInput(data,{action:"KEEP",text:""}),wifi:{enabled:data.wifi.enabled,ssid:data.wifi.ssid,networkType:e.target.value as "OPEN"|"SECURED",passwordAction:"KEEP"}})} className="mt-2 h-10 w-full rounded-lg border border-[#d4ddd4] bg-[#fffefa] px-3 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#527a70]" data-testid="select-cafe-wifi-network-type"><option value="OPEN">Open network</option><option value="SECURED">Password protected</option></select></label></div><fieldset className="mt-3"><legend className="mb-2 text-xs font-semibold text-[#657771]">Password handling</legend><div className="flex flex-wrap gap-2">{(["KEEP","SET","CLEAR"] as const).map((action)=><button key={action} type="button" disabled={!editable} onClick={()=>setPasswordAction(action)} aria-pressed={passwordAction===action} className={`rounded-full border px-3 py-1.5 text-xs focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#527a70] ${passwordAction===action?"border-[#527a70] bg-[#e5ece2] text-[#36564e]":"border-[#dce2d9] text-[#73837b]"}`} data-testid={`button-wifi-password-${action.toLowerCase()}`}>{action==="KEEP"?"Keep saved password":action==="SET"?"Set new password":"Clear password"}</button>)}</div></fieldset>{editable && passwordAction==="SET" && <div className="mt-3 flex gap-2"><Input type={showPassword?"text":"password"} value={passwordText} maxLength={128} onChange={(e)=>setPasswordText(e.target.value)} placeholder="Enter new guest password" data-testid="input-cafe-wifi-password" /><button type="button" onClick={()=>setShowPassword((v)=>!v)} aria-label={showPassword?"Hide password":"Show password"} className="rounded-lg border border-[#dce2d9] px-3 text-[#527a70] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#527a70]" data-testid="button-toggle-management-wifi-password">{showPassword?<EyeOff className="h-4 w-4"/>:<Eye className="h-4 w-4"/>}</button></div>}</section>
      <section aria-labelledby="cafe-games-settings-heading"><div className="mb-3 flex items-center gap-2 text-[#527a70]"><Gamepad2 className="h-4 w-4"/><h3 id="cafe-games-settings-heading" className="text-sm font-semibold text-[#36564e]">Games</h3></div><div className="grid gap-2 sm:grid-cols-2">{toggle("Tic-tac-toe",data.games.ticTacToeEnabled,"toggle-cafe-game-tic-tac-toe",(v)=>direct((d)=>({...managementInput(d,{action:"KEEP",text:""}),games:{...d.games,ticTacToeEnabled:v}})))}{toggle("4 × 4 Memory Match",data.games.memoryMatchEnabled,"toggle-cafe-game-memory-match",(v)=>direct((d)=>({...managementInput(d,{action:"KEEP",text:""}),games:{...d.games,memoryMatchEnabled:v}})))}</div></section>
      <section aria-labelledby="cafe-reviews-settings-heading"><div className="mb-3 flex items-center gap-2 text-[#527a70]"><Star className="h-4 w-4"/><h3 id="cafe-reviews-settings-heading" className="text-sm font-semibold text-[#36564e]">Google Reviews</h3></div>{toggle("Enable Cafe review journey",data.reviews.enabled,"toggle-cafe-reviews-enabled",(v)=>direct((d)=>({...managementInput(d,{action:"KEEP",text:""}),reviews:{enabled:v,campaignId:d.reviews.campaignId}})))}<label className="mt-3 block text-xs font-semibold text-[#657771]">Review campaign<select value={data.reviews.campaignId ?? ""} disabled={!editable} onChange={(e)=>saveChanged({...managementInput(data,{action:"KEEP",text:""}),reviews:{enabled:data.reviews.enabled,campaignId:e.target.value||null}})} className="mt-2 h-10 w-full rounded-lg border border-[#d4ddd4] bg-[#fffefa] px-3 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#527a70]" data-testid="select-cafe-review-campaign"><option value="">Choose a campaign</option>{data.reviews.campaigns.map((c)=><option key={c.id} value={c.id}>{c.name}</option>)}</select></label><div className="mt-4 space-y-2">{currentKeywords.map((k,i)=><div key={k.id ?? `${k.category}-${i}`} className="flex items-center justify-between gap-3 rounded-lg border border-[#e2e7df] px-3 py-2"><span className="min-w-0 text-sm text-[#526a60]">{k.label}<small className="ml-2 text-[10px] uppercase tracking-wide text-[#91a097]">{k.category==="PRODUCT_SERVICE"?"Product / Service":"Experience"}</small></span><button type="button" disabled={!editable} onClick={()=>setKeywords(currentKeywords.filter((_,index)=>index!==i))} aria-label={`Remove ${k.label}`} className="rounded-md p-1.5 text-[#8b6d60] hover:bg-[#f5e9e4] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#527a70]" data-testid={`button-remove-cafe-review-keyword-${k.id ?? i}`}>×</button></div>)}</div><div className="mt-3 grid gap-2 sm:grid-cols-[1fr_170px_auto]"><Input value={newKeyword} disabled={!editable} maxLength={80} onChange={(e)=>setNewKeyword(e.target.value)} placeholder="Add a keyword" data-testid="input-cafe-review-keyword" /><select value={newKeywordCategory} disabled={!editable} onChange={(e)=>setNewKeywordCategory(e.target.value as typeof newKeywordCategory)} className="h-10 rounded-lg border border-[#d4ddd4] bg-[#fffefa] px-3 text-sm" data-testid="select-cafe-review-keyword-category"><option value="PRODUCT_SERVICE">Product / Service</option><option value="EXPERIENCE">Experience</option></select><Button type="button" variant="outline" disabled={!editable||!newKeyword.trim()} onClick={()=>{setKeywords([...currentKeywords,{category:newKeywordCategory,label:newKeyword.trim(),sortOrder:currentKeywords.length}]);setNewKeyword("");}} data-testid="button-add-cafe-review-keyword">Add</Button></div></section>
      <section aria-labelledby="cafe-offers-settings-heading"><div className="mb-3 flex items-center gap-2 text-[#527a70]"><Gift className="h-4 w-4"/><h3 id="cafe-offers-settings-heading" className="text-sm font-semibold text-[#36564e]">Text offers</h3></div>{toggle("Show active offers to guests",data.offersEnabled,"toggle-cafe-offers-enabled",(v)=>direct((d)=>({...managementInput(d,{action:"KEEP",text:""}),offersEnabled:v})))}<div className="mt-3 space-y-3">{currentOffers.map((offer,i)=><article key={offer.id??i} className="rounded-xl border border-[#e2e7df] p-3"><div className="grid gap-2 sm:grid-cols-2"><Input aria-label="Offer title" value={offer.title} disabled={!editable} onChange={(e)=>setOffers(currentOffers.map((o,n)=>n===i?{...o,title:e.target.value}:o))} data-testid={`input-cafe-offer-title-${offer.id??i}`} /><select aria-label="Offer status" value={offer.status} disabled={!editable} onChange={(e)=>setOffers(currentOffers.map((o,n)=>n===i?{...o,status:e.target.value as DraftOffer["status"]}:o))} className="h-10 rounded-lg border border-[#d4ddd4] bg-[#fffefa] px-3 text-sm" data-testid={`select-cafe-offer-status-${offer.id??i}`}><option value="DRAFT">Draft</option><option value="PUBLISHED">Published</option><option value="PAUSED">Paused</option></select><Input aria-label="Offer summary" value={offer.summary} disabled={!editable} onChange={(e)=>setOffers(currentOffers.map((o,n)=>n===i?{...o,summary:e.target.value}:o))} className="sm:col-span-2" data-testid={`input-cafe-offer-summary-${offer.id??i}`} /><Input aria-label="Offer terms" value={offer.terms} disabled={!editable} onChange={(e)=>setOffers(currentOffers.map((o,n)=>n===i?{...o,terms:e.target.value}:o))} className="sm:col-span-2" data-testid={`input-cafe-offer-terms-${offer.id??i}`} /></div><button type="button" disabled={!editable} onClick={()=>setOffers(currentOffers.filter((_,n)=>n!==i))} className="mt-2 text-xs font-semibold text-[#8b6d60] hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#527a70]" data-testid={`button-delete-cafe-offer-${offer.id??i}`}>Remove offer</button></article>)}</div><div className="mt-3 grid gap-2"><Input value={newOffer.title} disabled={!editable} placeholder="Offer title" maxLength={100} onChange={(e)=>setNewOffer({...newOffer,title:e.target.value})} data-testid="input-new-cafe-offer-title" /><Input value={newOffer.summary} disabled={!editable} placeholder="Short offer details" maxLength={500} onChange={(e)=>setNewOffer({...newOffer,summary:e.target.value})} data-testid="input-new-cafe-offer-summary" /><Input value={newOffer.terms} disabled={!editable} placeholder="Terms (optional)" maxLength={1000} onChange={(e)=>setNewOffer({...newOffer,terms:e.target.value})} data-testid="input-new-cafe-offer-terms" /><Button type="button" variant="outline" disabled={!editable||!newOffer.title.trim()||!newOffer.summary.trim()} onClick={()=>{setOffers([...currentOffers,{...newOffer,status:CafeEngagementOfferStatus.DRAFT,scheduleType:CafeEngagementOfferScheduleType.ONGOING,startsAt:null,endsAt:null,sortOrder:currentOffers.length}]);setNewOffer({title:"",summary:"",terms:""});}} data-testid="button-add-cafe-offer">Add offer</Button></div></section>
      {editable && <div className="border-t border-[#e2e7df] pt-5"><Button type="button" onClick={save} disabled={update.isPending || (passwordAction==="SET"&&!passwordText.trim())} className="w-full bg-[#36564e] text-[#fbfaf5] hover:bg-[#29463f] sm:w-auto" data-testid="button-save-cafe-engagement">{update.isPending?"Saving…":"Save guest settings"}</Button></div>}
    </div>
  </section>;
}

export { CafeEngagementManager } from "./CafeEngagementManager";
