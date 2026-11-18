import { useEffect, useRef, useState } from "react";
import { useLocation } from "wouter";
import { isApprovedMarketingPath } from "./marketing-pageview-tracker";

const STORAGE_KEY = "5star-marketing-consent-v1";
const CHANGE_EVENT = "5star-marketing-preferences";
const MAX_AGE = 180 * 24 * 60 * 60 * 1000;
type Choice = "granted" | "denied" | null;

export function readMarketingConsent(): Choice {
  try {
    const saved = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? "null");
    if (
      saved?.version === 1 &&
      (saved.choice === "granted" || saved.choice === "denied") &&
      typeof saved.at === "number" &&
      saved.at <= Date.now() &&
      Date.now() - saved.at < MAX_AGE
    ) return saved.choice;
  } catch {
    // Unavailable or invalid storage means no permission, never implied consent.
  }
  return null;
}

function dataLayer() {
  const target = window as Window & { dataLayer?: unknown[] };
  return (target.dataLayer ??= []);
}

function publishConsent(granted: boolean) {
  // Queue the standard Google consent update before GTM's custom-event tags.
  // Analytics consent is deliberately untouched.
  function consentCommand(..._args: unknown[]) {
    dataLayer().push(arguments);
  }
  consentCommand("consent", "update", {
    ad_storage: granted ? "granted" : "denied",
    ad_user_data: granted ? "granted" : "denied",
    ad_personalization: granted ? "granted" : "denied",
  });
  dataLayer().push({
    event: "marketing_consent_update",
    marketing_consent: granted ? "granted" : "denied",
  });
}

export function MarketingCookiePreferences() {
  return (
    <button
      type="button"
      className="min-h-10 text-xs underline underline-offset-4 hover:text-current focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-4"
      onClick={() => window.dispatchEvent(new Event(CHANGE_EVENT))}
    >
      Cookie preferences
    </button>
  );
}

/** Server and initial browser render are identical; storage is read in an effect. */
export function MarketingConsent() {
  const [location] = useLocation();
  const approved = isApprovedMarketingPath(location);
  const path = location.split(/[?#]/)[0].replace(/\/+$/, "") || "/";
  const [ready, setReady] = useState(false);
  const [choice, setChoice] = useState<Choice>(null);
  const [open, setOpen] = useState(false);
  const [storageError, setStorageError] = useState(false);
  const lastPermission = useRef<boolean | null>(null);
  const lastPage = useRef<string | null>(null);

  useEffect(() => {
    setChoice(readMarketingConsent());
    setReady(true);
    const show = () => setOpen(true);
    const sync = (event: StorageEvent) => {
      if (event.key === STORAGE_KEY || event.key === null) {
        setChoice(readMarketingConsent());
      }
    };
    window.addEventListener(CHANGE_EVENT, show);
    window.addEventListener("storage", sync);
    return () => {
      window.removeEventListener(CHANGE_EVENT, show);
      window.removeEventListener("storage", sync);
    };
  }, []);

  useEffect(() => {
    if (!ready) return;
    const permitted = choice === "granted" && approved;
    if (lastPermission.current !== permitted) {
      publishConsent(permitted);
      lastPermission.current = permitted;
    }
    if (!permitted) {
      lastPage.current = null;
      return;
    }
    if (lastPage.current === path) return;
    lastPage.current = path;
    dataLayer().push({
      event: "marketing_page_view",
      marketing_consent: "granted",
      page_location: window.location.href,
      page_path: window.location.pathname,
      page_title: document.title,
    });
  }, [ready, approved, path, choice]);

  function save(next: Exclude<Choice, null>) {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify({
        version: 1, choice: next, at: Date.now(),
      }));
      setStorageError(false);
    } catch {
      setStorageError(true);
    }
    setChoice(next);
    setOpen(false);
  }

  if (!approved || !ready) return null;
  if (choice !== null && !open && !storageError) return null;

  return (
    <section
      aria-label="Marketing cookie preferences"
      className="fixed inset-x-0 bottom-0 z-50 border-t border-slate-600 bg-slate-950 p-4 text-white shadow-[0_-8px_32px_rgba(0,0,0,0.3)] sm:p-5"
      data-testid="marketing-consent-banner"
    >
      <div className="mx-auto flex max-w-6xl flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
        <div className="max-w-2xl text-sm leading-relaxed">
          <h2 className="text-base font-semibold">Cookie Choice</h2>
          <p className="mt-1 text-slate-300">Your permission sends a marketing-consent signal. Tags may use cookies or similar technologies to measure visits or advertising; which tags run depends on the current setup. Your choice will not affect reviews or purchases. You can change it in the footer.</p>
          {storageError && <p role="status" className="mt-1 text-amber-200">Your browser could not save this choice. It applies only to this visit.</p>}
        </div>
        <div className="flex flex-wrap gap-3">
          <button type="button" onClick={() => save("denied")} className="min-h-11 rounded-lg border border-slate-400 px-4 py-2 font-semibold hover:bg-slate-800 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-4">Reject</button>
          <button type="button" onClick={() => save("granted")} className="min-h-11 rounded-lg border border-slate-400 px-4 py-2 font-semibold hover:bg-slate-800 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-4">Accept marketing cookies</button>
        </div>
      </div>
    </section>
  );
}
