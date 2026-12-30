import { useEffect, useRef, useState, type FormEvent } from "react";
import type { DemoRequestInput, PlaceAutocompleteSuggestion } from "@workspace/api-client-react";
import { ArrowRight, CheckCircle2, MapPin, Search } from "lucide-react";
import { trackEvent } from "@/lib/analytics";

const BASE = import.meta.env.BASE_URL;
const VENUE_TYPES = ["Restaurant", "Café", "Other hospitality venue"] as const;
type VenueType = (typeof VENUE_TYPES)[number];

function validPhone(value: string) {
  const compact = value.trim().replace(/[\s()-]/g, "");
  return /^\+?\d{7,15}$/.test(compact) ? compact : null;
}

export function RestaurantOnboarding() {
  const [venueType, setVenueType] = useState<VenueType>("Restaurant");
  const [venue, setVenue] = useState("");
  const [city, setCity] = useState("");
  const [selected, setSelected] = useState<PlaceAutocompleteSuggestion | null>(null);
  const [lookupOpen, setLookupOpen] = useState(false);
  const [suggestions, setSuggestions] = useState<PlaceAutocompleteSuggestion[]>([]);
  const [lookupStatus, setLookupStatus] = useState<"idle" | "loading" | "empty" | "ready" | "error">("idle");
  const [name, setName] = useState("");
  const [phone, setPhone] = useState("");
  const [email, setEmail] = useState("");
  const [website, setWebsite] = useState("");
  const [sending, setSending] = useState(false);
  const [success, setSuccess] = useState(false);
  const [error, setError] = useState("");
  const busy = useRef(false);
  const completed = useRef(false);
  const started = useRef(false);
  const phoneInput = useRef<HTMLInputElement>(null);
  const resultRef = useRef<HTMLDivElement>(null);
  const locked = sending || success;

  useEffect(() => {
    const value = venue.trim();
    setSuggestions([]);
    setLookupStatus("idle");
    if (!lookupOpen || selected || value.length < 3) return;
    const controller = new AbortController();
    const timeout = window.setTimeout(async () => {
      setLookupStatus("loading");
      try {
        const params = new URLSearchParams({ input: value });
        const response = await fetch(BASE + "api/v1/places/autocomplete?" + params.toString(), {
          signal: controller.signal,
          headers: { accept: "application/json" },
          credentials: "same-origin",
        });
        if (!response.ok) throw new Error("Search unavailable");
        const payload = await response.json() as { suggestions?: PlaceAutocompleteSuggestion[] };
        if (controller.signal.aborted) return;
        const items = (Array.isArray(payload.suggestions) ? payload.suggestions : [])
          .filter(item => item && typeof item.placeId === "string" && typeof item.mainText === "string")
          .slice(0, 5);
        setSuggestions(items);
        setLookupStatus(items.length ? "ready" : "empty");
      } catch {
        if (!controller.signal.aborted) {
          setSuggestions([]);
          setLookupStatus("error");
        }
      }
    }, 350);
    return () => { window.clearTimeout(timeout); controller.abort(); };
  }, [venue, selected, lookupOpen]);

  const trackStarted = () => {
    if (started.current) return;
    started.current = true;
    trackEvent("restaurant_onboarding_started", { placement: "homepage" });
  };

  function chooseListing(item: PlaceAutocompleteSuggestion) {
    setSelected(item);
    setVenue(item.mainText.slice(0, 200));
    setCity(item.secondaryText ?? "");
    setLookupOpen(false);
  }

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (busy.current || completed.current) return;
    setError("");
    const normalizedPhone = validPhone(phone);
    if (!normalizedPhone) {
      setError("Please enter a valid phone or WhatsApp number.");
      phoneInput.current?.focus();
      return;
    }
    if (!venue.trim() || !name.trim() || !email.trim() || (!selected && !city.trim())) {
      setError("Please complete your restaurant and contact details.");
      return;
    }
    const message = [
      "Source: Homepage — café/restaurant setup request",
      "Venue type: " + venueType,
      "Location: " + (selected?.secondaryText || city.trim() || "Google listing selected"),
      ...(selected ? ["Google Place ID: " + selected.placeId, "Selected listing: " + selected.description] : ["Google listing: not selected (manual entry)"]),
    ].join("\n").slice(0, 2000);
    const data: DemoRequestInput = {
      leadType: "SINGLE_SHOP",
      name: name.trim(),
      email: email.trim(),
      company: venue.trim(),
      phone: normalizedPhone,
      message,
      website: website || undefined,
    };
    busy.current = true;
    // Keep the form and the search panel in place while sending. Closing the
    // panel here moves the submit button beneath a second tap on mobile.
    setSending(true);
    try {
      // Existing rate-limited lead capture: the team sees the restaurant source,
      // venue type, and optional Place ID in the admin request's message.
      const response = await fetch(BASE + "api/v1/public/demo-requests", {
        method: "POST",
        credentials: "same-origin",
        headers: { "Content-Type": "application/json", accept: "application/json" },
        body: JSON.stringify(data),
      });
      if (!response.ok) {
        if (response.status === 429) {
          setError("Too many requests. Please wait a few minutes before trying again.");
        } else {
          setError("We couldn't confirm your request. Your details are still here; please try again.");
        }
        return;
      }
      trackEvent("restaurant_onboarding_succeeded", { placement: "homepage", google_listing_selected: Boolean(selected) });
      completed.current = true;
      setSuccess(true);
    } catch {
      setError("We couldn't confirm your request. Check your connection and try again.");
    } finally {
      busy.current = false;
      setSending(false);
    }
  };

  useEffect(() => {
    if (success) resultRef.current?.focus({ preventScroll: true });
  }, [success]);

  return (
    <form onSubmit={submit} onFocusCapture={trackStarted} className="landing-v2-form" aria-label="Restaurant setup request" aria-busy={sending} data-testid="restaurant-onboarding-form">
      <h3>Set up your restaurant</h3>
      <p>Tell us about your venue.</p>
      <div aria-hidden="true" className="landing-v2-honeypot">
        <label htmlFor="restaurant-website">Website</label>
        <input id="restaurant-website" name="website" value={website} onChange={e => setWebsite(e.target.value)} tabIndex={-1} autoComplete="off" maxLength={200}/>
      </div>
      <fieldset className="landing-v2-venue-types">
        <legend>Business type</legend>
        <div>{VENUE_TYPES.map(type => <label key={type}><input type="radio" name="restaurant-venue-type" value={type} checked={venueType === type} onChange={() => setVenueType(type)} disabled={locked}/><span>{type}</span></label>)}</div>
      </fieldset>
      <label htmlFor="restaurant-venue">Find your restaurant on Google</label>
      <div className="landing-v2-search">
        <Search size={19} aria-hidden="true"/>
        <input id="restaurant-venue" name="company" type="search" value={venue} maxLength={200} required placeholder="Restaurant name or area" autoComplete="off" disabled={locked} aria-describedby="restaurant-search-help" onFocus={() => { if (!selected) setLookupOpen(true); }} onChange={event => {
          if (selected) setCity("");
          setSelected(null);
          setVenue(event.target.value);
          setLookupOpen(true);
        }} onKeyDown={event => { if (event.key === "Escape") setLookupOpen(false); }}/>
      </div>
      {selected ? <div className="landing-v2-selected-place" data-testid="restaurant-selected-place">
        <MapPin size={20} aria-hidden="true"/><div><strong>{selected.mainText}</strong><span>{selected.secondaryText}</span></div>
        <button type="button" disabled={locked} onClick={() => { setSelected(null); setVenue(""); setCity(""); setLookupOpen(false); }}>Change</button>
      </div> : <>
        {lookupOpen && venue.trim().length >= 3 && (
          <div className="landing-v2-listings" aria-label="Google business suggestions" data-testid="restaurant-google-suggestions">
            <p role="status" aria-live="polite">
              {lookupStatus === "loading" || lookupStatus === "idle" ? "Searching Google listings…" : lookupStatus === "empty" ? "No matching listings. Enter your venue details below." : lookupStatus === "error" ? "Search is temporarily unavailable. You can enter your venue manually." : lookupStatus === "ready" ? "Choose the correct listing:" : ""}
            </p>
            {suggestions.length > 0 && <ul>{suggestions.map(item => <li key={item.placeId}><button type="button" disabled={locked} onClick={() => chooseListing(item)}><MapPin size={17} aria-hidden="true"/><span><strong>{item.mainText}</strong><small>{item.secondaryText}</small></span></button></li>)}</ul>}
          </div>
        )}
        <p id="restaurant-search-help" className="landing-v2-form-help">Not listed? Enter your restaurant name and location manually.</p>
        <label htmlFor="restaurant-city">City / locality</label>
        <input id="restaurant-city" value={city} onChange={event => setCity(event.target.value)} required disabled={locked} maxLength={200} placeholder="City or neighbourhood" autoComplete="address-level2"/>
      </>}
      {selected && <p id="restaurant-search-help" className="landing-v2-form-help">Confirm the selected listing before submitting.</p>}
      <label htmlFor="restaurant-name">Contact name</label>
      <input id="restaurant-name" value={name} onChange={event => setName(event.target.value)} required disabled={locked} maxLength={200} placeholder="Your name" autoComplete="name"/>
      <label htmlFor="restaurant-phone">Mobile / WhatsApp</label>
      <input id="restaurant-phone" ref={phoneInput} value={phone} onChange={event => setPhone(event.target.value)} type="tel" required disabled={locked} maxLength={50} placeholder="+91 98765 43210" autoComplete="tel"/>
      <label htmlFor="restaurant-email">Email</label>
      <input id="restaurant-email" value={email} onChange={event => setEmail(event.target.value)} type="email" required disabled={locked} maxLength={320} placeholder="name@example.com" autoComplete="email"/>
      <button type="submit" disabled={locked} className="landing-v2-btn landing-v2-primary" data-testid="button-restaurant-setup">
        {success ? "Setup request received" : sending ? "Sending request…" : "Request restaurant setup"} {success ? <CheckCircle2 size={18}/> : <ArrowRight size={18}/>}
      </button>
      {success && <div className="landing-v2-inline-success" tabIndex={-1} ref={resultRef} role="status" data-testid="restaurant-onboarding-success">
        <strong>Setup request received</strong>
        <p>Thank you! Our team will contact you using the details you provided to discuss your restaurant's setup.</p>
      </div>}
      {error && <p role="alert" className="landing-v2-form-error">{error}</p>}
      <p className="landing-v2-form-help">By submitting, you agree that our team may contact you about 5-STAR.AI. <a href="/privacy">Privacy policy</a>.</p>
    </form>
  );
}
