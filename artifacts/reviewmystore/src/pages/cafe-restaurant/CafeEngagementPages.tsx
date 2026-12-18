import { lazy, Suspense, useState, useEffect, useRef } from "react";
import { Link, useParams } from "wouter";
import { guestThemeStyle } from "./guestTheme";
import { GuestFeatureHeader } from "./GuestFeatureArt";
import "./guest-feature-v3.css";
import { PromotionFrame, GiftArt, GoogleMark } from "./GuestPromotionArt";
import "./guest-promotion-v3.css";
import { ArrowLeft, Check, ChevronDown, ChevronUp, Copy, Eye, EyeOff, RotateCcw, Star, Wifi, Gamepad2, Gift, Lock, Settings, X, CalendarDays, ExternalLink, Sparkles, Tag, Clock3 } from "lucide-react";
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
        className="rounded-2xl border border-[#dce2d9] bg-[#f1f0eb] p-6 text-center"
        role="status"
        data-testid="status-cafe-utility-unavailable"
      >
        <p className="text-sm font-medium text-[#242724]">
          {message || `${featureName} is currently unavailable at this Cafe.`}
        </p>
        <Link
          href={`/cafe/${slug}`}
          className="mt-4 inline-flex items-center gap-1.5 rounded-lg border border-[#cbd8cd] bg-[#ffffff] px-4 py-2 text-sm font-semibold text-[#242724] hover:bg-[#edf3e9] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#4b514b]"
          data-testid="button-back-to-cafe"
        >
          <ArrowLeft className="h-4 w-4" />
          Back to Cafe
        </Link>
      </div>
    );
  }
  return <div className="rounded-2xl border border-[#e1c6bf] bg-[#fff9f5] p-6 text-center" role="alert" data-testid="error-cafe-utility"><p className="text-sm text-[#705d56]">This guest feature could not be loaded.</p><button type="button" onClick={retry} className="mt-3 rounded-lg border border-[#cbd8cd] px-4 py-2 text-sm font-semibold text-[#242724] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#4b514b]" data-testid="button-retry-cafe-utility">Try again</button></div>;
}

export function CafeWifiPage() {
  const { slug = "" } = useParams<{ slug: string }>();
  return <WifiGuest key={slug} slug={slug}/>;
}
function WifiGuest({slug}:{slug:string}) {
  const { toast } = useToast();
  const wifi = useGetPublicCafeWifiCredential(slug, { query: { queryKey: getGetPublicCafeWifiCredentialQueryKey(slug), enabled: !!slug, staleTime: 0, gcTime: 0 }, request: { cache: "no-store" } });
  const [visible, setVisible] = useState(false);
  const [copyStatus, setCopyStatus] = useState<"idle" | "password" | "manual">("idle");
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
    if (wifi.data?.networkType !== "SECURED" || !wifi.data.password) return;
    if (copyTimerRef.current !== null) {
      window.clearTimeout(copyTimerRef.current);
      copyTimerRef.current = null;
    }
    setCopyStatus("idle");
    const value = wifi.data.password;
    try {
      if (typeof navigator.clipboard?.writeText !== "function") throw new Error("Clipboard unavailable");
      await navigator.clipboard.writeText(value);
      trackCafeAnalyticsEvent(slug, "wifi_copy");
      setCopyStatus("password");
      toast({
        title: "Wi-Fi password copied",
        description: "Paste it into your device Wi-Fi settings.",
      });
      copyTimerRef.current = window.setTimeout(() => {
        setCopyStatus("idle");
        copyTimerRef.current = null;
      }, 3500);
    } catch {
      setCopyStatus("manual");
      setVisible(true);
      window.setTimeout(() => {
        const password = document.getElementById("wifi-password-manual") as HTMLInputElement | null;
        password?.focus();
        password?.select();
      }, 0);
    }
  };
  const secured=wifi.data?.networkType==="SECURED";
  return <main className="cafe-page gu-page gu-wifi" style={guestThemeStyle(wifi.data?.brandColor,wifi.data?.guestTheme)}>
    <div className="gu-shell">
      <GuestFeatureHeader slug={slug} title="Guest Wi-Fi" description="Stay connected while you dine." kind="coffee" icon={<Wifi size={34} strokeWidth={2.5} aria-hidden="true"/>}/>
      {wifi.isLoading?<div className="gu-card gu-loading" role="status" aria-label="Loading Wi-Fi details"><div/><div/><span>Loading Wi-Fi details…</span></div>:
      wifi.isError||!wifi.data?<PublicQueryError error={wifi.error} slug={slug} featureName="Guest Wi-Fi" retry={()=>wifi.refetch()}/>:
      <>
        <section className="gu-card gu-wifi-card" data-testid="panel-wifi-details">
          <div className="gu-credential">
            <div className="gu-credential-row"><span className="gu-icon-box"><Wifi size={25} aria-hidden="true"/></span><div className="gu-credential-copy"><span>Network name</span><p className="select-text" data-testid="text-wifi-network-name">{wifi.data.ssid}</p></div></div>
            {secured&&<div className="gu-credential-row"><span className="gu-icon-box"><Lock size={24} aria-hidden="true"/></span><div className="gu-credential-copy"><label htmlFor="wifi-password-manual">Password</label><input id="wifi-password-manual" type={visible?"text":"password"} readOnly value={wifi.data.password??""} aria-label="Wi-Fi password, select to copy manually" onFocus={event=>event.currentTarget.select()} data-testid="input-wifi-password-manual"/></div><button type="button" className="gu-eye" onClick={()=>setVisible(v=>!v)} aria-label={visible?"Hide Wi-Fi password":"Reveal Wi-Fi password"} data-testid="button-toggle-wifi-password">{visible?<EyeOff size={21}/>:<Eye size={21}/>}</button></div>}
          </div>
          {secured?<button type="button" onClick={copyPassword} className="gu-primary" data-testid="button-copy-wifi-primary" disabled={!wifi.data.password}>{copyStatus==="password"?<Check size={21} aria-hidden="true"/>:<Copy size={21} aria-hidden="true"/>}{copyStatus==="password"?"Password copied":"Copy Wi-Fi password"}</button>:<p className="gu-open-network" data-testid="text-wifi-open-network">No password required.</p>}
        </section>
        <section className="gu-connect"><h2>How to connect</h2><ol>
          <li><span className="gu-step-number">1</span><span className="gu-icon-box"><Settings size={25} aria-hidden="true"/></span><div><strong>Open Wi-Fi settings</strong><p>On your phone or laptop.</p></div></li>
          <li><span className="gu-step-number">2</span><span className="gu-icon-box"><Wifi size={25} aria-hidden="true"/></span><div><strong>Select “{wifi.data.ssid}”</strong><p>From the available networks.</p></div></li>
          <li><span className="gu-step-number">3</span><span className="gu-icon-box">{secured?<Lock size={25} aria-hidden="true"/>:<Check size={25} aria-hidden="true"/>}</span><div><strong>{secured?"Paste the password":"Connect to the network"}</strong><p>{secured?"Use the copied password and connect.":"No password is needed."}</p></div></li>
        </ol></section>
        <div className={`gu-copy-feedback ${copyStatus==="idle"?"gu-feedback-idle":""}`} role="status" aria-live="polite" data-testid="status-wifi-copy">{copyStatus==="password"?<><Check size={23} aria-hidden="true"/><span>Password copied!</span><button type="button" onClick={()=>setCopyStatus("idle")} aria-label="Dismiss copy confirmation"><X size={19}/></button></>:copyStatus==="manual"?<span>Could not copy automatically. The password is revealed and selected above so you can copy it manually.</span>:null}</div>
      </>}
      <div className="gu-waves" aria-hidden="true"/>
    </div>
  </main>;
}

export function CafeGamesPage() {
  const { slug = "" } = useParams<{ slug: string }>();
  return <ArcadeGuest key={slug} slug={slug}/>;
}
function ArcadeGuest({slug}:{slug:string}) {
  const query = useGetPublicCafeEngagement(slug, { query: { queryKey: getGetPublicCafeEngagementQueryKey(slug), enabled: !!slug } });
  const trackedOpenRef = useRef<string | null>(null);
  const games = query.data?.games;
  const available = Boolean(games?.ticTacToe || games?.memoryMatch);
  useEffect(() => {
    if (query.data && slug && available && trackedOpenRef.current !== slug) {
      trackedOpenRef.current = slug;
      trackCafeAnalyticsEvent(slug, "feature_open", "games");
    }
  }, [query.data, slug, available]);
  const loading = <div className="gu-card gu-loading" role="status" aria-label="Loading local games"><div/><div/><span>Loading games…</span></div>;
  return <main className="cafe-page gu-page ga-page" style={guestThemeStyle(query.data?.brandColor,query.data?.guestTheme)}>
    <div className="gu-shell">
      <GuestFeatureHeader slug={slug} title="Table Arcade" description="Play quick games while you wait for your order." kind="coffee" icon={<Gamepad2 size={36} strokeWidth={2.2} aria-hidden="true"/>}/>
      {query.isLoading ? loading : query.isError || !query.data ?
        <PublicQueryError error={query.error} slug={slug} featureName="Games" retry={()=>query.refetch()}/> :
        !available ? <PublicQueryError error={{status:404,data:{code:"NOT_FOUND",message:"Games are currently unavailable at this Cafe."}}} slug={slug} featureName="Games" retry={()=>query.refetch()}/> :
        <Suspense fallback={loading}><LocalGames ticTacToe={query.data.games.ticTacToe} memoryMatch={query.data.games.memoryMatch} onGameStart={game=>trackCafeAnalyticsEvent(slug,"game_start",game)} onGameComplete={game=>trackCafeAnalyticsEvent(slug,"game_complete",game)}/></Suspense>}
      <div className="gu-waves" aria-hidden="true"/>
    </div>
  </main>;
}

export function CafeReviewsPage() {
  const { slug = "" } = useParams<{ slug: string }>();
  return <ReviewGuest key={slug} slug={slug}/>;
}
function ReviewGuest({slug}:{slug:string}) {
  const query = useGetPublicCafeReviewSettings(slug, { query: { queryKey: getGetPublicCafeReviewSettingsQueryKey(slug), enabled: !!slug } });
  const [rating, setRating] = useState<number | null>(null);
  const [products, setProducts] = useState<string[]>([]);
  const [experiences, setExperiences] = useState<string[]>([]);
  const [note, setNote] = useState("");
  const [draft, setDraft] = useState("");
  const [hasDraft, setHasDraft] = useState(false);
  const [draftCopyStatus, setDraftCopyStatus] = useState<"idle" | "copied" | "manual">("idle");
  const [session] = useState(() => {
    try { const key = `cafe_review_${slug}`; const existing = sessionStorage.getItem(key); if (existing) return existing; const id = crypto.randomUUID(); sessionStorage.setItem(key, id); return id; } catch { return crypto.randomUUID(); }
  });
  const generate = useGeneratePublicCafeReviewDraft({ mutation: { onSuccess: (result) => { setDraft(result.reviewText); setHasDraft(true); setDraftCopyStatus("idle"); } } });
  const reviewTextRef = useRef<HTMLTextAreaElement>(null);
  const ratingRefs = useRef<Array<HTMLButtonElement|null>>([]);
  const trackedOpenRef = useRef<string | null>(null);
  useEffect(() => {
    if (query.data && slug && trackedOpenRef.current !== slug) {
      trackedOpenRef.current = slug;
      trackCafeAnalyticsEvent(slug, "feature_open", "google_reviews");
    }
  }, [query.data, slug]);
  const theme = guestThemeStyle(query.data?.brandColor, query.data?.guestTheme);
  if (query.isLoading) return <PromotionFrame slug={slug} kind="review" style={theme}><div className="gu-card gu-loading" role="status"><div/><div/><span>Loading review settings…</span></div></PromotionFrame>;
  if (query.isError || !query.data) return <PromotionFrame slug={slug} kind="review" style={theme}><PublicQueryError error={query.error} slug={slug} featureName="Google Reviews" retry={() => query.refetch()} /></PromotionFrame>;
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
    if (!rating || generate.isPending) return;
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
  const copyOnly = async () => {
    if (!draft.trim()) return;
    setDraftCopyStatus("idle");
    try {
      if (typeof navigator.clipboard?.writeText !== "function") throw new Error("Clipboard unavailable");
      await navigator.clipboard.writeText(draft);
      trackCafeAnalyticsEvent(slug, "review_draft_copy");
      setDraftCopyStatus("copied");
    } catch {
      setDraftCopyStatus("manual");
      reviewTextRef.current?.focus();
      reviewTextRef.current?.select();
    }
  };
  const keywords = (title: string, items: typeof settings.productServiceKeywords, selected: string[], setter: (v: string[]) => void, tid: string) => <fieldset className="gp-keywords"><legend>{title} <span>(Optional)</span></legend><div className="gp-chips">{items.map(item=>{const on=selected.includes(item.id);return <button key={item.id} type="button" aria-pressed={on} disabled={!on&&selected.length>=12} onClick={()=>toggle(item.id,selected,setter)} data-testid={`${tid}-${item.id}`}>{on&&<Check size={15} aria-hidden="true"/>}{item.label}</button>})}</div>{items.length===0&&<p className="gp-help">No suggestions added yet.</p>}{selected.length>=12&&<p className="gp-help">Up to 12 suggestions in this group.</p>}</fieldset>;
  return <PromotionFrame slug={slug} kind="review" style={theme} cafeName={settings.cafeName}>
    <button type="button" className="gp-direct-top" onClick={openGoogle} data-testid="button-direct-google-review-top">Write directly on Google <ExternalLink size={16} aria-hidden="true"/></button>
    <div className="gu-card gp-review-card">
      <section aria-labelledby="cafe-review-rating-heading" data-testid="section-review-rating">
        <h2 id="cafe-review-rating-heading">Your rating</h2>
        <div className="gp-stars" role="radiogroup" aria-label="Choose a star rating">{[1,2,3,4,5].map(n=><button key={n} type="button" ref={el=>{ratingRefs.current[n-1]=el}} role="radio" aria-checked={rating===n} aria-label={`${n} stars`} tabIndex={(rating??1)===n?0:-1} onClick={()=>setRating(n)} onKeyDown={e=>{const delta=e.key==="ArrowRight"||e.key==="ArrowDown"?1:e.key==="ArrowLeft"||e.key==="ArrowUp"?-1:0;if(delta){e.preventDefault();const next=(n-1+delta+5)%5+1;setRating(next);ratingRefs.current[next-1]?.focus()}}} data-testid={`button-review-rating-${n}`}><Star size={32} className={rating!==null&&n<=rating?"gp-star-on":"gp-star-off"} aria-hidden="true"/></button>)}</div>
      </section>
      <div className="gp-review-section" data-testid="section-review-product-keywords">{keywords("What did you try?",settings.productServiceKeywords,products,setProducts,"button-review-product-keyword")}</div>
      <div className="gp-review-section" data-testid="section-review-experience-keywords">{keywords("What would you like to mention?",settings.experienceKeywords,experiences,setExperiences,"button-review-experience-keyword")}</div>
      <section className="gp-review-section" data-testid="section-review-note"><label htmlFor="cafe-review-note">Your experience <span>(Optional)</span></label><textarea id="cafe-review-note" value={note} maxLength={500} onChange={e=>setNote(e.target.value)} placeholder="Share a few words about your visit…" data-testid="textarea-review-note"/><p className="gp-counter">{note.length}/500</p></section>
      {settings.aiDraftingAvailable !== false && (
        <section className="gp-review-section" data-testid="section-generate-review-draft">
          <div className="gp-ai-panel"><Sparkles size={25} aria-hidden="true"/><div><h2>Write with AI</h2><p>Create an editable draft from your own experience.</p></div><button type="button" className="gp-generate" onClick={handleDraft} disabled={!rating||generate.isPending} data-testid="button-generate-cafe-review">{generate.isPending?"Preparing…":hasDraft?"Generate another":"Generate"}</button></div>
          {!rating&&<p className="gp-help" role="status">Choose a rating to generate a draft. You can write directly on Google at any time.</p>}
          {generate.isError&&<p className="gp-error" role="alert" data-testid="error-generate-cafe-review">{generateErrorMessage}</p>}
          {hasDraft&&<div className="gp-draft"><label htmlFor="cafe-review-draft">Your editable draft</label><textarea ref={reviewTextRef} id="cafe-review-draft" value={draft} onChange={e=>{setDraft(e.target.value);setDraftCopyStatus("idle")}} data-testid="textarea-review-draft"/><button type="button" className="gu-secondary" onClick={copyAndOpen} disabled={!draft.trim()} data-testid="button-copy-and-open-google"><Copy size={18} aria-hidden="true"/> Copy draft and open Google</button></div>}
        </section>
      )}
    </div>
    <section className="gp-review-actions" data-testid="section-write-own-review">
      <button type="button" className="gu-primary" onClick={openGoogle} data-testid="button-write-own-google"><span className="gp-google-disc"><GoogleMark/></span> Review on Google <ExternalLink size={20} aria-hidden="true"/></button>
      {hasDraft&&<button type="button" className="gu-secondary gp-copy" disabled={!draft.trim()} onClick={copyOnly} data-testid="button-copy-review-text"><Copy size={20} aria-hidden="true"/> Copy Review Text</button>}
      <p className="gp-review-status" role="status" aria-live="polite" data-testid="status-review-draft-copy">{draftCopyStatus==="copied"?"Draft copied. Paste it into Google to submit.":draftCopyStatus==="manual"?"Copy could not be completed. Select the draft above and copy it manually, then paste it into Google.":"You'll write or submit your review directly on Google."}</p>
      <p className="gp-review-guidance">Share your genuine experience, positive or negative. AI drafts are optional; review and edit any draft before submitting.</p>
    </section>
  </PromotionFrame>;
}

export function CafeOffersPage() {
  const { slug = "" } = useParams<{ slug: string }>();
  return <OffersGuest key={slug} slug={slug}/>;
}
function OffersGuest({slug}:{slug:string}) {
  const query=useGetPublicCafeOffers(slug,{query:{queryKey:getGetPublicCafeOffersQueryKey(slug),enabled:!!slug}});
  const [expandedIds,setExpandedIds]=useState<string[]>([]);
  const [filter,setFilter]=useState<"all"|"limited"|"ongoing">("all");
  const trackedOpenRef=useRef<string|null>(null);
  useEffect(()=>{if(query.data&&slug&&trackedOpenRef.current!==slug){trackedOpenRef.current=slug;trackCafeAnalyticsEvent(slug,"feature_open","offers")}},[query.data,slug]);
  const theme=guestThemeStyle(query.data?.brandColor,query.data?.guestTheme);
  if(query.isLoading)return <PromotionFrame slug={slug} kind="offer" style={theme}><div className="gu-card gu-loading" role="status"><div/><div/><span>Loading offers…</span></div></PromotionFrame>;
  if(query.isError||!query.data)return <PromotionFrame slug={slug} kind="offer" style={theme}><PublicQueryError error={query.error} slug={slug} featureName="Offers" retry={()=>query.refetch()}/></PromotionFrame>;
  const data=query.data;
  const offers=data.offers.filter(o=>filter==="all"||(filter==="limited"?!!o.endsAt:!o.endsAt));
  const dateLabel=(value:string,dateOnlyAtEndOfDay=false)=>{try{const date=new Date(value),timeZone=data.timeZone||"Asia/Kolkata";const parts=new Intl.DateTimeFormat("en-GB",{timeZone,hour:"2-digit",minute:"2-digit",second:"2-digit",hourCycle:"h23"}).formatToParts(date);const part=(type:string)=>parts.find(p=>p.type===type)?.value;const endOfDay=part("hour")==="23"&&part("minute")==="59"&&part("second")==="59";const options:Intl.DateTimeFormatOptions={timeZone,day:"numeric",month:"short",year:"numeric"};if(!dateOnlyAtEndOfDay||!endOfDay){options.hour="numeric";options.minute="2-digit"}return new Intl.DateTimeFormat("en-IN",options).format(date)}catch{return null}};
  const toggleOfferDetails=(id:string)=>{const expanded=expandedIds.includes(id);setExpandedIds(current=>expanded?current.filter(x=>x!==id):[...current,id]);if(!expanded)trackCafeAnalyticsEvent(slug,"offer_detail_view")};
  return <PromotionFrame slug={slug} kind="offer" style={theme} cafeName={data.cafeName}>
    {data.offers.length>0&&<div className="gp-offer-filters" role="group" aria-label="Offer validity">{([{id:"all",label:"All",icon:Tag},{id:"limited",label:"Limited time",icon:Clock3},{id:"ongoing",label:"Ongoing",icon:Gift}] as const).map(({id,label,icon:Icon})=><button type="button" key={id} aria-pressed={filter===id} onClick={()=>setFilter(id)} data-testid={`button-offer-filter-${id}`}><Icon size={17} aria-hidden="true"/>{label}</button>)}</div>}
    <div className="gp-offers">{offers.map((offer,i)=>{
      const expanded=expandedIds.includes(offer.id),validity=offer.endsAt?dateLabel(offer.endsAt,true):null,fullValidity=offer.endsAt?dateLabel(offer.endsAt):null;
      return <article key={offer.id} className={`gp-offer gp-offer-${i%3}`} data-testid={`card-cafe-offer-${offer.id}`}>
        <div className="gp-offer-body"><div className="gp-offer-copy"><span className="gp-offer-tag">{offer.endsAt?<Clock3 size={15} aria-hidden="true"/>:<Gift size={15} aria-hidden="true"/>}{offer.endsAt?"Limited time":"Guest offer"}</span><h2 data-testid={`text-cafe-offer-title-${offer.id}`}>{offer.title}</h2><p>{offer.summary}</p></div><GiftArt card variant={i%3}/></div>
        <div className="gp-offer-footer"><div className="gp-validity"><CalendarDays size={19} aria-hidden="true"/><span>{validity?<>Valid until <time dateTime={offer.endsAt??undefined} title={fullValidity??undefined}>{validity}</time></>:offer.endsAt?"Ask staff for validity":"Available during your visit"}</span></div><button type="button" aria-expanded={expanded} aria-controls={`offer-details-${offer.id}`} onClick={()=>toggleOfferDetails(offer.id)} data-testid={`button-cafe-offer-details-${offer.id}`}>{expanded?"Hide terms":"View terms"}{expanded?<ChevronUp size={19} aria-hidden="true"/>:<ChevronDown size={19} aria-hidden="true"/>}</button></div>
        {expanded&&<div id={`offer-details-${offer.id}`} className="gp-terms" data-testid={`panel-cafe-offer-details-${offer.id}`}><p>{offer.terms||"Ask staff for current availability."}</p>{fullValidity&&<p>Valid until {fullValidity}</p>}</div>}
      </article>
    })}</div>
    {offers.length===0&&<div className="gu-card gp-empty" data-testid="empty-cafe-offers"><Gift size={33} aria-hidden="true"/><h2>{data.offers.length?"No matching offers":"There are no active offers right now."}</h2><p>{data.offers.length?"Try another filter.":"Check back during your next visit."}</p>{data.offers.length>0&&<button type="button" className="gu-secondary" onClick={()=>setFilter("all")}>View all offers</button>}</div>}
  </PromotionFrame>;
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
