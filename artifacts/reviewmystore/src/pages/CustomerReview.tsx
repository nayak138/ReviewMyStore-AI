import { useEffect, useMemo, useRef, useState, type KeyboardEvent } from "react";
import { useParams } from "wouter";
import {
  AlertTriangle,
  BadgeCheck,
  Check,
  Copy,
  Facebook,
  Globe,
  IdCard,
  Loader2,
  MapPin,
  Navigation,
  Pencil,
  Phone,
  Plus,
  RefreshCw,
  Share2,
  Star,
  X,
} from "lucide-react";
import {
  KeywordCategory,
  ReviewTone,
  getGetPublicReviewPageQueryKey,
  useGeneratePublicReview,
  useGetPublicReviewPage,
  type SupportedLanguage,
} from "@workspace/api-client-react";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { cn } from "@/lib/utils";
import { downloadVCard } from "@/lib/vcard";
import {
  safeWebsiteUrl,
  safePhoneHref,
  safePhoneNumber,
  safeSocialUrl,
  safeWhatsappHref,
} from "@/lib/urlValidation";
import { objectUrl } from "@/lib/imageUtils";
import { getLanguage, isRtlLanguage } from "@/lib/languages";
import { getReviewPageStrings } from "@/lib/reviewPageTranslations";
import { LanguageSelector } from "@/components/customer-review/LanguageSelector";
import { PrivateFeedbackModal } from "@/components/customer-review/PrivateFeedbackModal";
import { BRAND_LOGO_DARK } from "@/components/brand-logo";
import { takeReviewTrackingToken } from "@/lib/public-review-tracking";
import { AiSparkle } from "@/components/customer-review/AiSparkle";
import "@/components/customer-review/customer-review.css";

const socialAssetBase = `${import.meta.env.BASE_URL}social`;
const WHATSAPP_ICON = `${socialAssetBase}/whatsapp.png`;
const INSTAGRAM_ICON = `${socialAssetBase}/instagram.png`;
const landingPageHref = import.meta.env.BASE_URL || "/";

const LOW_RATING_THRESHOLD = 3; // ratings below this trigger the private-feedback modal

function googleMapsDirectionsHref(
  businessName: string,
  address: string | null,
  googleReviewUrl: string | null,
): string | null {
  let placeId: string | null = null;
  if (googleReviewUrl) {
    try {
      const reviewUrl = new URL(googleReviewUrl);
      if (
        reviewUrl.protocol === "https:" &&
        reviewUrl.hostname === "search.google.com" &&
        reviewUrl.pathname === "/local/writereview"
      ) {
        placeId = reviewUrl.searchParams.get("placeid");
      }
    } catch {
      // Fall back to an address-based destination if the existing URL is invalid.
    }
  }

  const destination = address?.trim() || (placeId ? businessName.trim() : "");
  if (!destination) return null;

  const directionsUrl = new URL("https://www.google.com/maps/dir/");
  directionsUrl.searchParams.set("api", "1");
  directionsUrl.searchParams.set("destination", destination);
  if (placeId) directionsUrl.searchParams.set("destination_place_id", placeId);
  return directionsUrl.toString();
}

function publicReviewGenerationErrorMessage(error: unknown, fallback: string): string {
  const typedError = error as {
    status?: number;
    data?: { code?: string; message?: string };
  };

  if (typedError.data?.code === "REGENERATION_LIMIT_REACHED") {
    return "This review session has used all available rewrites. You can still edit any review already written above.";
  }
  if (typedError.data?.code === "AI_QUOTA_EXHAUSTED") {
    return "This review service is temporarily unavailable. Please try again later.";
  }
  if (typedError.status === 429) {
    return "Too many attempts in a short period. Please wait a minute and try again.";
  }
  return typedError.data?.message || fallback;
}

interface KeywordOption {
  id: string;
  label: string;
}

interface KeywordPickerProps {
  productKeywords: KeywordOption[];
  experienceKeywords: KeywordOption[];
  totalKeywordCount: number;
  selectedKeywords: string[];
  toggleKeyword: (label: string) => void;
  removeKeyword: (label: string) => void;
  customKeywordInput: string;
  setCustomKeywordInput: (value: string) => void;
  addCustomKeyword: () => void;
  onCustomKeywordKeyDown: (event: KeyboardEvent<HTMLInputElement>) => void;
  offeringsLabel: string;
  experienceLabel: string;
  noTalkingPointsLabel: string;
  addYourOwnLabel: string;
  addDetailLabel: string;
  addDetailPlaceholder: string;
  addDetailButton: string;
  removeDetailLabel: string;
}

function KeywordPicker({
  productKeywords,
  experienceKeywords,
  totalKeywordCount,
  selectedKeywords,
  toggleKeyword,
  removeKeyword,
  customKeywordInput,
  setCustomKeywordInput,
  addCustomKeyword,
  onCustomKeywordKeyDown,
  offeringsLabel,
  experienceLabel,
  noTalkingPointsLabel,
  addYourOwnLabel,
  addDetailLabel,
  addDetailPlaceholder,
  addDetailButton,
  removeDetailLabel,
}: KeywordPickerProps) {
  const presetLabels = new Set([...productKeywords, ...experienceKeywords].map((keyword) => keyword.label));
  const customSelected = selectedKeywords.filter((keyword) => !presetLabels.has(keyword));

  const renderGroup = (title: string, options: KeywordOption[], accent: "primary" | "accent") =>
    options.length > 0 ? (
      <fieldset>
        <legend className="mb-2 flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-[0.14em] text-sky-100/70">
          <span className={cn("h-1.5 w-1.5 rounded-full", accent === "primary" ? "bg-[#4285f4]" : "bg-[#34a853]")} />
          {title}
        </legend>
        <div className="flex flex-wrap gap-2">
          {options.map((keyword) => {
            const isSelected = selectedKeywords.includes(keyword.label);
            return (
              <button
                key={keyword.id}
                type="button"
                aria-pressed={isSelected}
                onClick={() => toggleKeyword(keyword.label)}
                className={cn(
                  "rounded-full border px-3.5 py-2 text-sm font-medium transition-all duration-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2",
                  isSelected
                    ? "border-transparent rv-cta rv-chip-on"
                    : "border-sky-200/25 bg-white/[0.06] text-white hover:-translate-y-0.5 hover:border-sky-300/70 hover:bg-white/[0.12]",
                )}
              >
                {keyword.label}
              </button>
            );
          })}
        </div>
      </fieldset>
    ) : null;

  return (
    <div className="space-y-5">
      {renderGroup(offeringsLabel, productKeywords, "primary")}
      {renderGroup(experienceLabel, experienceKeywords, "accent")}

      {totalKeywordCount === 0 && (
        <div className="rounded-xl border border-dashed border-border bg-background/60 px-4 py-3 text-sm text-muted-foreground">
          {noTalkingPointsLabel}
        </div>
      )}

      <fieldset>
        <legend className="mb-2 text-[11px] font-bold uppercase tracking-[0.14em] text-muted-foreground">{addYourOwnLabel}</legend>
        {customSelected.length > 0 && (
          <div className="mb-3 flex flex-wrap gap-2">
            {customSelected.map((label) => (
              <span key={label} className="inline-flex items-center gap-1.5 rounded-full border border-white bg-white px-3 py-1.5 text-sm font-semibold text-[#071d45]">
                {label}
                <button
                  type="button"
                  onClick={() => removeKeyword(label)}
                  aria-label={`${removeDetailLabel} ${label}`}
                  className="rounded-full p-0.5 transition-colors hover:bg-[#071d45]/10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#1a73e8]"
                >
                  <X className="h-3.5 w-3.5" aria-hidden="true" />
                </button>
              </span>
            ))}
          </div>
        )}
        <div className="flex gap-2">
          <label className="sr-only" htmlFor="custom-keyword">{addDetailLabel}</label>
          <input
            id="custom-keyword"
            type="text"
            value={customKeywordInput}
            onChange={(event) => setCustomKeywordInput(event.target.value)}
            onKeyDown={onCustomKeywordKeyDown}
            placeholder={addDetailPlaceholder}
            maxLength={40}
            className="min-w-0 flex-1 rounded-full border border-white/20 bg-[#061a3a]/80 px-4 py-2.5 text-sm text-foreground placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
          />
          <Button type="button" variant="outline" size="icon" className="shrink-0 rounded-full border-white/25 bg-white/10 text-white hover:bg-white/20" onClick={addCustomKeyword} disabled={!customKeywordInput.trim()} aria-label={addDetailButton}>
            <Plus className="h-4 w-4" aria-hidden="true" />
          </Button>
        </div>
      </fieldset>
    </div>
  );
}

function getOrCreateSessionId(businessSlug: string, campaignSlug: string): string {
  const key = `rms_review_session_${businessSlug}_${campaignSlug}`;
  try {
    let id = sessionStorage.getItem(key);
    if (!id) {
      id = crypto.randomUUID();
      sessionStorage.setItem(key, id);
    }
    return id;
  } catch {
    return crypto.randomUUID();
  }
}

function ReviewStars({ label }: { label: string }) {
  return (
    <div className="flex gap-1" aria-label={label}>
      {Array.from({ length: 5 }).map((_, index) => (
        <Star key={index} className="h-5 w-5 fill-amber-400 text-amber-400" aria-hidden="true" />
      ))}
    </div>
  );
}

interface RatingInputProps {
  value: number | null;
  onChange: (rating: number) => void;
  labels: [string, string, string, string, string];
  starsWord: string;
  question: string;
  helper: string;
}

function RatingInput({ value, onChange, labels, starsWord, question, helper }: RatingInputProps) {
  const [hovered, setHovered] = useState<number | null>(null);
  const displayed = hovered ?? value;

  return (
    <div className="text-center">
      <h2 className="text-[clamp(1.4rem,5vw,2rem)] font-bold leading-tight text-white">{question}</h2>
      <p className="mt-2 text-sm text-white/75 sm:text-base">{helper}</p>
      <div className="mt-6 flex items-center justify-center gap-1 sm:gap-3" role="radiogroup" aria-label={question}>
        {[1, 2, 3, 4, 5].map((star) => (
          <button
            key={star}
            type="button"
            role="radio"
            aria-checked={value === star}
            aria-label={`${star} ${starsWord}`}
            onMouseEnter={() => setHovered(star)}
            onMouseLeave={() => setHovered(null)}
            onClick={() => onChange(star)}
            onKeyDown={(event) => {
              const next = event.key === "Home" ? 1
                : event.key === "End" ? 5
                : event.key === "ArrowRight" || event.key === "ArrowDown" ? star % 5 + 1
                : event.key === "ArrowLeft" || event.key === "ArrowUp" ? (star + 3) % 5 + 1
                : null;
              if (next === null) return;
              event.preventDefault();
              setHovered(null);
              onChange(next);
              const radios = event.currentTarget.parentElement?.querySelectorAll<HTMLButtonElement>('[role="radio"]');
              radios?.[next - 1]?.focus();
            }}
            className="rv-star rounded-lg p-1 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white"
          >
            <Star
              className={cn(
                "h-11 w-11 transition-colors sm:h-14 sm:w-14",
                displayed !== null && star <= displayed ? "fill-[#ffca28] text-[#ffca28] drop-shadow-[0_4px_10px_rgba(255,202,40,0.35)]" : "fill-transparent text-[#8ca9d6]",
              )}
              aria-hidden="true"
            />
          </button>
        ))}
      </div>
      {displayed !== null && (
        <p className="mt-2 text-sm font-semibold text-white" aria-live="polite">
          {labels[displayed - 1]} <span className="font-normal text-muted-foreground">({displayed} {starsWord})</span>
        </p>
      )}
    </div>
  );
}

function LoadingReviewPage() {
  return (
    <div className="rv-navy min-h-[100dvh] px-4 py-8 sm:px-6">
      <div className="mx-auto max-w-6xl">
        <Skeleton className="h-52 w-full rounded-[2rem] bg-muted/70 sm:h-64" />
        <div className="mx-auto -mt-10 grid max-w-5xl gap-6 lg:grid-cols-[280px_1fr]">
          <div className="space-y-3 rounded-2xl border border-border bg-card p-5">
            <Skeleton className="mx-auto h-20 w-20 rounded-2xl" />
            <Skeleton className="mx-auto h-5 w-40" />
            <Skeleton className="mx-auto h-4 w-28" />
          </div>
          <div className="space-y-4 rounded-2xl border border-border bg-card p-6">
            <Skeleton className="h-6 w-52" />
            <Skeleton className="h-4 w-72 max-w-full" />
            <Skeleton className="h-28 w-full rounded-xl" />
            <Skeleton className="h-12 w-full rounded-xl" />
          </div>
        </div>
      </div>
    </div>
  );
}

function UnavailableReviewPage() {
  return (
    <div className="rv-navy flex min-h-[100dvh] items-center justify-center px-5 py-10">
      <div className="w-full max-w-md rv-glass rounded-[2rem] p-8 text-center sm:p-10">
        <div className="mx-auto mb-6 flex h-14 w-14 items-center justify-center rounded-2xl bg-accent text-accent-foreground">
          <AlertTriangle className="h-6 w-6" aria-hidden="true" />
        </div>
        <p className="mb-2 text-[11px] font-bold uppercase tracking-[0.18em] text-muted-foreground">Link unavailable</p>
        <h1 className="font-display text-3xl font-semibold tracking-tight text-foreground">This review page has moved</h1>
        <p className="mt-3 text-sm leading-6 text-muted-foreground">
          The link may be expired, disabled, or mistyped. Please ask the business for an updated review link.
        </p>
      </div>
    </div>
  );
}

export default function CustomerReview() {
  const params = useParams<{ businessSlug: string; campaignSlug: string }>();
  const { businessSlug, campaignSlug } = params;
  const { data, isLoading, isError } = useGetPublicReviewPage(businessSlug, campaignSlug, {
    query: { queryKey: getGetPublicReviewPageQueryKey(businessSlug, campaignSlug) },
  });

  const [rating, setRating] = useState<number | null>(null);
  const [showFeedbackModal, setShowFeedbackModal] = useState(false);
  const [selectedKeywords, setSelectedKeywords] = useState<string[]>([]);
  const [customKeywordInput, setCustomKeywordInput] = useState("");
  const [language, setLanguage] = useState<string | null>(null);
  const [languageTouched, setLanguageTouched] = useState(false);
  const [reviewText, setReviewText] = useState<string | null>(null);
  const [remaining, setRemaining] = useState<number | null>(null);
  const [maxGenerations, setMaxGenerations] = useState<number | null>(null);
  const [copied, setCopied] = useState(false);
  const [copyFailed, setCopyFailed] = useState(false);
  const [shareCopied, setShareCopied] = useState(false);
  const [isEditingKeywords, setIsEditingKeywords] = useState(false);
  const [headerImageFailed, setHeaderImageFailed] = useState(false);
  const reviewTextRef = useRef<HTMLTextAreaElement>(null);
  const sessionId = useMemo(() => getOrCreateSessionId(businessSlug, campaignSlug), [businessSlug, campaignSlug]);

  useEffect(() => {
    setHeaderImageFailed(false);
  }, [data?.business.headerImageUrl]);

  useEffect(() => {
    if (!data?.business.defaultLanguage || languageTouched) return;
    setLanguage((current) => current ?? data.business.defaultLanguage);
  }, [data?.business.defaultLanguage, languageTouched]);

  const effectiveLanguage = getLanguage(language ?? data?.business.defaultLanguage).code;
  const strings = useMemo(() => getReviewPageStrings(effectiveLanguage), [effectiveLanguage]);
  const rtl = isRtlLanguage(effectiveLanguage);

  const generateReview = useGeneratePublicReview({
    mutation: {
      onSuccess: (result) => {
        setReviewText(result.reviewText);
        setRemaining(result.remainingGenerations);
        setMaxGenerations(result.maxGenerations);
      },
    },
  });

  if (isLoading) return <LoadingReviewPage />;
  if (isError || !data) return <UnavailableReviewPage />;

  const { business, keywords, googleReviewUrl } = data;
  const productKeywords = keywords.filter((keyword) => keyword.category === KeywordCategory.PRODUCT_SERVICE);
  const experienceKeywords = keywords.filter((keyword) => keyword.category === KeywordCategory.EXPERIENCE);
  const hasGenerated = reviewText !== null;
  const canGenerateMore = remaining === null || remaining > 0;
  const whatsappHref = safeWhatsappHref(business.whatsappNumber);
  const directionsHref = googleMapsDirectionsHref(business.name, business.address, googleReviewUrl);
  const websiteHref = safeWebsiteUrl(business.website);
  const instagramHref = safeSocialUrl(business.instagramUrl, "instagram");
  const facebookHref = safeSocialUrl(business.facebookUrl, "facebook");
  const phoneNumber = safePhoneNumber(business.phone);
  const phoneHref = safePhoneHref(business.phone);
  const headerImage = objectUrl(business.headerImageUrl);

  type SocialLink =
    | { kind: "icon"; key: string; href: string; label: string; icon: typeof Globe; className: string }
    | { kind: "image"; key: string; href: string; label: string; image: string };

  const socialLinks: SocialLink[] = [
    websiteHref && { kind: "icon", key: "website", href: websiteHref, label: "Website", icon: Globe, className: "bg-primary" },
    instagramHref && { kind: "image", key: "instagram", href: instagramHref, label: "Instagram", image: INSTAGRAM_ICON },
    facebookHref && { kind: "icon", key: "facebook", href: facebookHref, label: "Facebook", icon: Facebook, className: "bg-primary" },
    whatsappHref && { kind: "image", key: "whatsapp", href: whatsappHref, label: "WhatsApp", image: WHATSAPP_ICON },
    phoneHref && { kind: "icon", key: "call", href: phoneHref, label: "Call", icon: Phone, className: "bg-destructive" },
  ].filter((link): link is SocialLink => Boolean(link));

  const toggleKeyword = (label: string) => {
    setSelectedKeywords((current) => (current.includes(label) ? current.filter((keyword) => keyword !== label) : [...current, label]));
  };
  const removeKeyword = (label: string) => setSelectedKeywords((current) => current.filter((keyword) => keyword !== label));
  const addCustomKeyword = () => {
    const value = customKeywordInput.trim().slice(0, 40);
    if (!value) return;
    setSelectedKeywords((current) => (current.some((keyword) => keyword.toLowerCase() === value.toLowerCase()) ? current : [...current, value]));
    setCustomKeywordInput("");
  };
  const handleCustomKeywordKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key === "Enter") {
      event.preventDefault();
      addCustomKeyword();
    }
  };
  const handleRatingChange = (nextRating: number) => {
    setRating(nextRating);
    if (nextRating < LOW_RATING_THRESHOLD) setShowFeedbackModal(true);
  };
  const handleGenerate = () => {
    if (!rating) return;
    generateReview.mutate(
      {
        businessSlug,
        campaignSlug,
        data: {
          sessionId,
          keywords: selectedKeywords,
          rating,
          tone: ReviewTone.WARM,
          language: effectiveLanguage as SupportedLanguage,
        },
      },
      { onSuccess: () => setIsEditingKeywords(false) },
    );
  };
  const trackCustomerAction = (action: "CALL_CLICK" | "CONTACT_SAVED") => {
    const trackUrl = `${import.meta.env.BASE_URL}api/v1/public/review/${businessSlug}/${campaignSlug}/track-action`;
    void fetch(trackUrl, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action }),
      keepalive: true,
    }).catch(() => {
      // Tracking must never block a customer action.
    });
  };
  const trackGoogleRedirect = () => {
    try {
      const trackUrl = `${import.meta.env.BASE_URL}api/v1/public/review/${businessSlug}/${campaignSlug}/track-redirect`;
      const trackingToken = takeReviewTrackingToken(businessSlug, campaignSlug);
      if (!trackingToken) return;

      const body = JSON.stringify({ trackingToken });
      try {
        const beaconBody = new Blob([body], { type: "application/json" });
        if (navigator.sendBeacon?.(trackUrl, beaconBody)) return;
      } catch {
        // Fall back to fetch if beacon tracking is unavailable.
      }

      try {
        void fetch(trackUrl, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body,
          keepalive: true,
        }).catch(() => {});
      } catch {
        // Tracking must never block copying or opening Google.
      }
    } catch {
      // Tracking must never block copying or opening Google.
    }
  };
  const handleCopyAndOpen = () => {
    if (!reviewText) return;

    setCopied(false);
    setCopyFailed(false);

    // Start the clipboard write while this click still has user activation.
    let copyPromise: Promise<void> | null = null;
    try {
      if (typeof navigator.clipboard?.writeText === "function") {
        copyPromise = navigator.clipboard.writeText(reviewText);
      }
    } catch {
      // Missing or synchronously failing clipboard APIs use the manual path below.
    }

    // Reserve the tab during the click, then send it to Google after copying settles.
    // If popups are blocked, open Google directly within the same user activation.
    let googleWindow: Window | null = null;
    if (googleReviewUrl) {
      googleWindow = window.open("", "_blank");
      if (googleWindow) {
        try {
          googleWindow.opener = null;
        } catch {
          // The window can still be navigated if opener cannot be cleared.
        }
      } else {
        window.open(googleReviewUrl, "_blank", "noopener,noreferrer");
      }
      trackGoogleRedirect();
    }

    void (async () => {
      try {
        if (!copyPromise) throw new Error("Clipboard access is unavailable");
        await copyPromise;
        setCopied(true);
        window.setTimeout(() => setCopied(false), 2000);
      } catch {
        setCopyFailed(true);
        reviewTextRef.current?.focus();
        reviewTextRef.current?.select();
      } finally {
        if (googleWindow && googleReviewUrl) {
          try {
            googleWindow.location.href = googleReviewUrl;
          } catch {
            // The click already opened a tab; a navigation error must not break the page.
          }
        }
      }
    })();
  };
  const handleShare = async () => {
    const shareData = {
      title: business.name,
      text: `Check out ${business.name}`,
      url: window.location.href,
    };

    if (typeof navigator.share === "function") {
      try {
        await navigator.share(shareData);
        return;
      } catch (error) {
        if (error instanceof DOMException && error.name === "AbortError") return;
      }
    }

    try {
      await navigator.clipboard.writeText(window.location.href);
      setShareCopied(true);
      window.setTimeout(() => setShareCopied(false), 2000);
    } catch {
      setShareCopied(false);
    }
  };

  const pickerProps: KeywordPickerProps = {
    productKeywords,
    experienceKeywords,
    totalKeywordCount: keywords.length,
    selectedKeywords,
    toggleKeyword,
    removeKeyword,
    customKeywordInput,
    setCustomKeywordInput,
    addCustomKeyword,
    onCustomKeywordKeyDown: handleCustomKeywordKeyDown,
    offeringsLabel: strings.offeringsGroup,
    experienceLabel: strings.experienceGroup,
    noTalkingPointsLabel: strings.noTalkingPoints,
    addYourOwnLabel: strings.addYourOwn,
    addDetailLabel: strings.addDetailLabel,
    addDetailPlaceholder: strings.addDetailPlaceholder,
    addDetailButton: strings.addDetailButton,
    removeDetailLabel: strings.removeDetail,
  };

  const handleWriteOwnReview = () => {
    if (!googleReviewUrl) return;
    window.open(googleReviewUrl, "_blank", "noopener,noreferrer");
    trackGoogleRedirect();
  };

  const tileClass = "flex min-h-[74px] min-w-[84px] shrink-0 snap-center flex-col items-center justify-center gap-1.5 rounded-2xl border border-white/20 bg-white/[0.08] px-2 py-2.5 text-[11px] font-medium text-white shadow-lg backdrop-blur-sm transition hover:-translate-y-0.5 hover:bg-white/15 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white sm:min-w-[100px] sm:text-xs";

  return (
    <div lang="en" className="rv-navy min-h-[100dvh] overflow-hidden font-sans" dir={rtl ? "rtl" : "ltr"}>
      {showFeedbackModal && rating !== null && (
        <PrivateFeedbackModal
          businessSlug={businessSlug}
          campaignSlug={campaignSlug}
          sessionId={sessionId}
          rating={rating}
          language={effectiveLanguage}
          strings={strings}
          onClose={() => setShowFeedbackModal(false)}
        />
      )}

      <main className="mx-auto w-full max-w-[640px] overflow-hidden rv-shell sm:my-6 sm:rounded-[2rem] sm:border sm:border-white/10">
        <header className="relative min-h-[430px] sm:min-h-[490px]">
          {(!headerImage || headerImageFailed) && <div className="rv-hero-fallback absolute inset-0" data-testid="review-cover-fallback" />}
          {headerImage && !headerImageFailed && (
            <img
              src={headerImage}
              alt={`${business.name} Google Places photo`}
              className="rv-cover absolute inset-0 h-full w-full object-cover"
              onError={() => setHeaderImageFailed(true)}
            />
          )}
          <div className="absolute inset-0 bg-gradient-to-b from-black/30 from-[#021229]/10 via-[#021936]/20 via-40% to-[#031c3c]" />
          <div className="absolute inset-x-3 top-3 z-20 flex items-start justify-between gap-2 sm:inset-x-4 sm:top-4">
            {business.googleVerified ? (
              <div className="inline-flex items-center gap-1.5 rounded-full border border-[#9ac9ff]/40 bg-[#041e43]/75 px-3 py-1.5 text-xs font-semibold text-white backdrop-blur-md sm:text-sm">
                <BadgeCheck className="h-4 w-4 text-emerald-300" aria-hidden="true" />
                Google Verified
              </div>
            ) : <span />}
            <LanguageSelector
              value={effectiveLanguage}
              strings={strings}
              onChange={(code) => {
                setLanguage(code);
                setLanguageTouched(true);
              }}
            />
          </div>
          <div className="relative px-5 pb-6 pt-60 text-center text-white sm:px-8 sm:pt-72" dir={rtl ? "rtl" : "ltr"}>
            <h1 className="break-words text-[clamp(1.9rem,7vw,2.7rem)] font-bold leading-tight tracking-tight drop-shadow-md">
              {business.name}
              {business.googleVerified && (
                <span title="Verified business" aria-hidden="true" className="ms-2 inline-flex align-middle">
                  <BadgeCheck className="h-7 w-7 fill-[#1a73e8] text-white" aria-hidden="true" />
                </span>
              )}
            </h1>
            {business.category && <p className="mt-1 text-lg text-[#c0d4f8]">{business.category}</p>}
            {business.googleRating !== null && (
              <div className="mt-4 inline-flex items-center gap-2 rounded-full border border-[#9ac9ff] bg-white/[0.08] px-4 py-1.5 shadow-[inset_0_0_15px_rgba(255,255,255,0.07)] backdrop-blur-md">
                <Star className="h-5 w-5 fill-amber-400 text-amber-400" aria-hidden="true" />
                <strong className="text-lg">{business.googleRating.toFixed(1)}</strong>
                {business.googleReviewCount !== null && <span lang={effectiveLanguage} className="text-sm text-white/85">({business.googleReviewCount.toLocaleString()} {strings.reviewsCountSuffix})</span>}
              </div>
            )}
            {business.address && (
              <p className="mx-auto mt-3 flex w-fit max-w-full items-start gap-1.5 text-start text-sm text-white/80">
                <MapPin className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
                <span className="min-w-0 break-words">{business.address}</span>
              </p>
            )}
          </div>
        </header>

        <section lang={effectiveLanguage} className="px-3 sm:px-6" aria-label={strings.businessContactLinks} dir={rtl ? "rtl" : "ltr"}>
          <div dir="ltr" className="-mt-2 max-w-full overflow-x-auto overscroll-x-contain scroll-smooth px-1 pb-2 pt-2 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
            <div dir={rtl ? "rtl" : "ltr"} className="mx-auto flex w-max min-w-full snap-x snap-mandatory items-center justify-center gap-2 sm:gap-3">
            {phoneHref && (
              <a href={phoneHref} onClick={() => trackCustomerAction("CALL_CLICK")} aria-label={strings.call} title={strings.call} className={tileClass}>
                <Phone className="h-6 w-6 text-emerald-400" aria-hidden="true" /><span className="min-w-0 break-words text-center leading-tight">{strings.call}</span>
              </a>
            )}
            {directionsHref && (
              <a href={directionsHref} target="_blank" rel="noopener noreferrer" aria-label={strings.directions} title={strings.directions} className={tileClass}>
                <Navigation className="h-6 w-6 text-sky-400" aria-hidden="true" /><span aria-hidden="true" className="min-w-0 break-words text-center leading-tight">{strings.directions}</span>
              </a>
            )}
            {socialLinks.filter((link) => link.key !== "call").map((link) => (
              <a lang="en" key={link.key} href={link.href} target="_blank" rel="noopener noreferrer" aria-label={link.label} title={link.label} className={tileClass}>
                {link.kind === "image" ? (
                  <img src={link.image} alt="" className="h-6 w-6 rounded-md object-cover" />
                ) : (
                  <link.icon className={cn("h-6 w-6", link.key === "website" ? "text-[#f6bf19]" : "text-[#4c9dff]")} aria-hidden="true" />
                )}
                <span aria-hidden="true">{link.label}</span>
              </a>
            ))}
            {(phoneHref || business.address || websiteHref) && (
              <button type="button" className={tileClass} aria-label={strings.saveContact} title={strings.saveContact} onClick={() => { trackCustomerAction("CONTACT_SAVED"); downloadVCard({ name: business.name, phone: phoneNumber, address: business.address, website: websiteHref }); }}>
                <IdCard className="h-6 w-6 text-[#f6bf19]" aria-hidden="true" /><span className="min-w-0 break-words text-center leading-tight">{strings.saveContact}</span>
              </button>
            )}
            <button type="button" aria-label={shareCopied ? strings.linkCopied : strings.share} title={shareCopied ? strings.linkCopied : strings.share} className={tileClass} onClick={() => void handleShare()}>
              {shareCopied ? <Check className="h-6 w-6 text-emerald-400" aria-hidden="true" /> : <Share2 className="h-6 w-6 text-[#8ab4f8]" aria-hidden="true" />}
              <span aria-hidden="true" className="min-w-0 break-words text-center leading-tight">{shareCopied ? strings.copiedLabel : strings.share}</span>
            </button>
          </div>
          </div>
        </section>

        <section lang={effectiveLanguage} className="mx-auto w-full space-y-4 px-3 pb-8 pt-6 sm:px-6" dir={rtl ? "rtl" : "ltr"}>
          {!hasGenerated ? (
            <div className="rv-frame"><div className="rv-panel px-5 py-7 text-center sm:px-9 sm:py-9">
              <RatingInput
                value={rating}
                onChange={handleRatingChange}
                labels={[strings.ratingLabel1, strings.ratingLabel2, strings.ratingLabel3, strings.ratingLabel4, strings.ratingLabel5]}
                starsWord={strings.starsWord}
                question={strings.ratingQuestion}
                helper={strings.ratingHelper}
              />

              {rating !== null && (
                <div className="mt-6 border-t border-white/15 pt-6 text-start">
                  <h2 className="mb-4 text-center text-xl font-semibold tracking-tight text-white">{strings.highlightsTitle}</h2>
                  <KeywordPicker {...pickerProps} />
                </div>
              )}

              {generateReview.isError && <p lang="en" className="mt-5 rounded-xl border border-rose-300/30 bg-rose-500/10 px-4 py-3 text-sm text-rose-200" role="alert">{publicReviewGenerationErrorMessage(generateReview.error, "We couldn't write that review just now. Please try again.")}</p>}
              <Button className="rv-cta mt-6 h-auto min-h-[60px] w-full gap-2 whitespace-normal rounded-full py-4 text-[1.0625rem] font-bold leading-snug disabled:opacity-60 sm:min-h-[68px] sm:text-xl" size="lg" disabled={!rating || generateReview.isPending} onClick={handleGenerate}>
                {generateReview.isPending ? (
                  <><Loader2 className="mr-2 h-5 w-5 shrink-0 animate-spin" aria-hidden="true" /> {strings.generatingButton}</>
                ) : (
                  <><AiSparkle /> {strings.generateButton}</>
                )}
              </Button>
              {googleReviewUrl && (
                <>
                  <div className="my-5 flex items-center gap-4 text-xs text-white/80" aria-hidden="true">
                    <span className="h-px flex-1 bg-white/25" /> OR <span className="h-px flex-1 bg-white/25" />
                  </div>
                  <button
                    type="button"
                    onClick={handleWriteOwnReview}
                    className="flex h-auto min-h-12 w-full items-center justify-center gap-2 whitespace-normal rounded-full border border-[#d7e8ff] bg-white/[0.03] px-4 py-3 text-sm font-semibold leading-snug text-white transition hover:bg-white/10 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white sm:text-base"
                  >
                    <Pencil className="h-5 w-5 shrink-0" aria-hidden="true" /> {strings.writeYourOwnReview}
                  </button>
                </>
              )}
              <p className="mt-4 text-xs text-white/60">{strings.preReviewHelper}</p>
            </div></div>
          ) : (
            <div className="rv-frame"><div className="rv-panel p-5 text-start sm:p-8">
              <div className="flex items-start justify-between gap-4">
                <div>
                  <p className="mb-2 text-[11px] font-bold uppercase tracking-[0.16em] text-[#8ab4f8]">{strings.reviewReadyEyebrow}</p>
                  <h2 className="text-2xl font-bold tracking-tight text-white sm:text-3xl">{strings.reviewReadyTitle}</h2>
                </div>
                <ReviewStars label={strings.fiveStarReview} />
              </div>
              <label htmlFor="review-text" className="sr-only">{strings.generatedReviewLabel}</label>
              <textarea
                id="review-text"
                ref={reviewTextRef}
                value={reviewText}
                onChange={(event) => setReviewText(event.target.value)}
                dir={rtl ? "rtl" : "ltr"}
                className="mt-6 min-h-44 w-full resize-y rounded-2xl border border-white/20 bg-[#061a3a]/80 p-4 text-[15px] leading-7 text-foreground outline-none transition-colors focus:border-primary focus:ring-2 focus:ring-ring/30"
                aria-describedby="review-edit-hint"
              />
              <p id="review-edit-hint" className="mt-2 text-xs text-muted-foreground">{strings.editReviewHelper}</p>

              <div className="mt-6">
                <Button className="rv-cta h-auto min-h-[58px] w-full whitespace-normal rounded-full py-3 text-base font-bold leading-snug sm:text-lg" onClick={handleCopyAndOpen}>
                  {copied ? <Check className="me-2 h-4 w-4" aria-hidden="true" /> : <Copy className="me-2 h-4 w-4" aria-hidden="true" />}
                  {copied ? strings.copiedLabel : strings.copyAndReviewButton}
                </Button>
              </div>
              {copied && <p role="status" aria-live="polite" className="mt-3 text-center text-sm text-emerald-300">{strings.copiedLabel}</p>}
              {copyFailed && (
                <p role="alert" className="mt-3 rounded-xl border border-rose-300/30 bg-rose-500/10 px-4 py-3 text-sm text-rose-200">
                  {strings.clipboardFailureMessage} {strings.clipboardRecoveryInstructions}
                </p>
              )}
              {!googleReviewUrl && <p className="mt-3 text-center text-xs text-muted-foreground">{strings.afterCopyHelper}</p>}

              <div className="mt-6 flex flex-wrap items-center justify-between gap-3 border-t border-border pt-4">
                <p className="text-xs text-muted-foreground">
                  {remaining !== null && maxGenerations !== null ? `${remaining} ${strings.rewritesLeftWord}` : strings.refineReviewHelper}
                </p>
                {canGenerateMore && (
                  <Button variant="ghost" size="sm" className="rounded-full text-sky-100 hover:bg-white/10 hover:text-white" disabled={generateReview.isPending} onClick={() => setIsEditingKeywords((current) => !current)}>
                    <Pencil className="me-1.5 h-3.5 w-3.5" aria-hidden="true" />
                    {isEditingKeywords ? strings.hideDetails : strings.changeDetails}
                  </Button>
                )}
              </div>

              {canGenerateMore && isEditingKeywords && (
                <div className="mt-5 border-t border-border pt-5">
                  <KeywordPicker {...pickerProps} />
                   {generateReview.isError && <p lang="en" className="mt-4 rounded-xl border border-rose-300/30 bg-rose-500/10 px-4 py-3 text-sm text-rose-200" role="alert">{publicReviewGenerationErrorMessage(generateReview.error, "We couldn't rewrite that just now. Please try again.")}</p>}
                  <Button className="rv-cta mt-6 h-auto min-h-[54px] w-full whitespace-normal rounded-full py-3 text-base font-bold" disabled={generateReview.isPending} onClick={handleGenerate}>
                    {generateReview.isPending ? <><Loader2 className="mr-2 h-4 w-4 animate-spin" aria-hidden="true" /> {strings.generatingButton}</> : <><RefreshCw className="mr-2 h-4 w-4" aria-hidden="true" /> {strings.regenerateButton}</>}
                  </Button>
                </div>
              )}
              {!canGenerateMore && <p className="mt-5 border-t border-border pt-4 text-center text-xs leading-5 text-muted-foreground">{strings.rewritesExhausted}</p>}
            </div></div>
          )}
        </section>
        <div className="rv-waves" aria-hidden="true"><i /><i /><i /><i /></div>
        <footer className="relative z-[1] flex items-center justify-center border-t border-white/10 px-4 py-5 text-xs text-white/60">
          <a
            href={landingPageHref}
            aria-label="Visit 5-Star.AI"
            className="inline-flex items-center gap-2 rounded-md transition-colors hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            <span>Powered by</span>
            <img src={BRAND_LOGO_DARK} alt="5-STAR.AI" className="h-6 w-auto max-w-[8rem] object-contain opacity-90" />
          </a>
        </footer>
      </main>
    </div>
  );
}
