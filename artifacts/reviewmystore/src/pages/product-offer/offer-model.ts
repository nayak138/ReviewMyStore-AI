import type {
  PlaceDetails,
  ProductOfferItem,
  ProductOrderInput,
} from "@workspace/api-client-react";
import {
  safeWebsiteUrl,
  safePhoneNumber,
  safeSocialUrl,
  safeWhatsappNumber,
} from "@/lib/urlValidation";

export type { ProductId } from "@workspace/product-catalog";
import { STANDARD_PRODUCT_LIST } from "@workspace/product-catalog";
import { validateReviewKeywordSelection } from "@workspace/product-catalog";

/** Prerender and checkout share the maintained catalog; live checkout still confirms payment readiness. */
export const FALLBACK_PRODUCTS: ProductOfferItem[] = STANDARD_PRODUCT_LIST;

export function formatInr(paise: number): string {
  const rupees = paise / 100;
  return new Intl.NumberFormat("en-IN", {
    style: "currency",
    currency: "INR",
    minimumFractionDigits: Number.isInteger(rupees) ? 0 : 2,
    maximumFractionDigits: 2,
  }).format(rupees);
}

export interface BusinessDraft {
  name: string;
  category: string;
  phone: string;
  googlePlaceId: string;
  address: string;
  businessCategory: string;
  businessSubcategory: string;
  productKeywords: string[];
  experienceKeywords: string[];
  website: string;
  instagramUrl: string;
  facebookUrl: string;
  whatsappNumber: string;
  latitude: number | null;
  longitude: number | null;
  googleRating: number | null;
  googleReviewCount: number | null;
}

export interface CheckoutDraft {
  buyerEmail: string;
  buyerPhone: string;
  business: BusinessDraft;
}

export const emptyBusiness = (): BusinessDraft => ({
  name: "",
  category: "",
  phone: "",
  googlePlaceId: "",
  address: "",
  businessCategory: "",
  businessSubcategory: "",
  productKeywords: [],
  experienceKeywords: [],
  website: "",
  instagramUrl: "",
  facebookUrl: "",
  whatsappNumber: "",
  latitude: null,
  longitude: null,
  googleRating: null,
  googleReviewCount: null,
});

export const emptyDraft = (): CheckoutDraft => ({ buyerEmail: "", buyerPhone: "", business: emptyBusiness() });

/**
 * Replace everything Google-derived with the newly selected place. Fields
 * Google cannot supply (socials, WhatsApp) are cleared when the place changes
 * so one shop's details never leak onto another.
 */
export function applyPlace(current: BusinessDraft, place: PlaceDetails): BusinessDraft {
  const samePlace = current.googlePlaceId === place.placeId;
  return {
    name: place.name?.trim() ?? "",
    category: place.category?.trim() ?? "",
    phone: place.phone?.trim() ?? "",
    googlePlaceId: place.placeId,
    address: place.formattedAddress?.trim() ?? "",
    businessCategory: samePlace ? current.businessCategory : "",
    businessSubcategory: samePlace ? current.businessSubcategory : "",
    productKeywords: samePlace ? current.productKeywords : [],
    experienceKeywords: samePlace ? current.experienceKeywords : [],
    website: place.website?.trim() ?? "",
    latitude: place.latitude,
    longitude: place.longitude,
    googleRating: place.rating,
    googleReviewCount: place.userRatingCount,
    instagramUrl: samePlace ? current.instagramUrl : "",
    facebookUrl: samePlace ? current.facebookUrl : "",
    whatsappNumber: samePlace ? current.whatsappNumber : "",
  };
}

export function missingFromPlace(place: PlaceDetails): string[] {
  const missing: string[] = [];
  if (!place.name?.trim()) missing.push("business name");
  return missing;
}

export type FieldErrors = Record<string, string>;

const opt = (v: string) => (v.trim() ? v.trim() : null);
const withScheme = (v: string) => (/^https?:\/\//i.test(v.trim()) ? v.trim() : `https://${v.trim()}`);

export function reviewProfileErrors(b: BusinessDraft): FieldErrors {
  const errors: FieldErrors = {};
  const profile = validateReviewKeywordSelection({
    category: b.businessCategory,
    subcategory: b.businessSubcategory,
    productKeywords: b.productKeywords,
    experienceKeywords: b.experienceKeywords,
  });
  if (profile.valid) return errors;
  switch (profile.error) {
    case "CATEGORY_REQUIRED":
    case "CATEGORY_INVALID":
      errors.businessCategory = "Choose a business category";
      break;
    case "SUBCATEGORY_REQUIRED":
    case "SUBCATEGORY_INVALID":
      errors.businessSubcategory = "Choose a subcategory for this category";
      break;
    case "KEYWORDS_REQUIRED":
    case "KEYWORDS_INVALID":
    case "OTHER_KEYWORDS_NOT_ALLOWED":
    case "KEYWORD_NOT_IN_PRESET":
    case "DUPLICATE_KEYWORD":
      errors.productKeywords = "Review the proposed keywords before continuing";
      break;
  }
  return errors;
}

export function validateDraft(
  draft: CheckoutDraft,
): { errors: FieldErrors; buyerEmail?: string; buyerPhone?: string; business?: ProductOrderInput["business"] } {
  const errors: FieldErrors = {};
  const buyerEmail = draft.buyerEmail.trim().toLowerCase();
  const buyerPhone = safePhoneNumber(draft.buyerPhone);
  const b = draft.business;

  if (!buyerEmail) errors.buyerEmail = "Email address is required for your order confirmation and QR PDF";
  else if (buyerEmail.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(buyerEmail) ||
      buyerEmail === "void@razorpay.com") {
    errors.buyerEmail = "Enter a valid email address";
  }
  if (!buyerPhone) errors.buyerPhone = "Enter a valid phone number with 7 to 15 digits";
  if (!b.googlePlaceId) errors.googlePlaceId = "Select your business from Google Places";
  if (!b.address.trim()) errors.address = "Choose a Google listing that includes its formatted address";
  if (b.name.trim().length > 200) errors.name = "Keep it under 200 characters";
  if (b.category.trim().length > 120) errors.category = "Keep it under 120 characters";
  Object.assign(errors, reviewProfileErrors(b));
  const profile = validateReviewKeywordSelection({
    category: b.businessCategory,
    subcategory: b.businessSubcategory,
    productKeywords: b.productKeywords,
    experienceKeywords: b.experienceKeywords,
  });
  const phone = safePhoneNumber(b.phone);
  if (b.phone.trim() && !phone) errors.phone = "Enter a real phone number, 7 to 15 digits";

  const website = b.website.trim() ? safeWebsiteUrl(withScheme(b.website)) : null;
  if (b.website.trim() && !website) errors.website = "Use a full http:// or https:// address";
  const instagramUrl = b.instagramUrl.trim() ? safeSocialUrl(withScheme(b.instagramUrl), "instagram") : null;
  if (b.instagramUrl.trim() && !instagramUrl) errors.instagramUrl = "Use an instagram.com link";
  const facebookUrl = b.facebookUrl.trim() ? safeSocialUrl(withScheme(b.facebookUrl), "facebook") : null;
  if (b.facebookUrl.trim() && !facebookUrl) errors.facebookUrl = "Use a facebook.com link";
  let whatsappNumber: string | null = null;
  if (b.whatsappNumber.trim()) {
    const digits = safeWhatsappNumber(b.whatsappNumber);
    if (!digits) errors.whatsappNumber = "Use international format, such as +91 98290 12345";
    else whatsappNumber = `+${digits}`;
  }

  if (Object.keys(errors).length) return { errors };
  return {
    errors,
    buyerEmail,
    buyerPhone: buyerPhone!,
    business: {
      name: b.name.trim() || "Google Maps business",
      category: b.category.trim() || b.businessSubcategory || b.businessCategory,
      phone,
      googlePlaceId: opt(b.googlePlaceId),
      address: opt(b.address),
      businessCategory: b.businessCategory,
      businessSubcategory: b.businessSubcategory || null,
      productKeywords: profile.valid ? profile.value.productKeywords : b.productKeywords,
      experienceKeywords: profile.valid ? profile.value.experienceKeywords : b.experienceKeywords,
      website,
      instagramUrl,
      facebookUrl,
      whatsappNumber,
      latitude: b.latitude,
      longitude: b.longitude,
      googleRating: b.googleRating,
      googleReviewCount: b.googleReviewCount,
    },
  };
}

/* ---------- Attempt persistence (sessionStorage, same tab only) ---------- */

const ATTEMPT_KEY = "5star.productOrderAttempt";
export const ATTEMPT_UPDATED_EVENT = "5star:product-order-attempt-updated";

export interface StoredAttempt {
  requestId: string;
  accessToken: string;
  fingerprint: string;
  input: Omit<ProductOrderInput, "requestId" | "accessToken">;
  /** Kept only to resume an older order whose input hash included a pre-checkout email. */
  legacyBuyerEmail?: string;
  /** Kept in this tab only; sent as Razorpay prefill and never persisted on the server. */
  buyerPhone?: string;
  orderId?: string;
  razorpayOrderId?: string;
  paymentStarted?: boolean;
  analyticsReadyTracked?: boolean;
  /** This attempt carries a short-lived, server-issued recovery grant, not the original checkout credential. */
  recoveryGrant?: boolean;
}

export function newAccessToken(): string {
  const bytes = new Uint8Array(32);
  crypto.getRandomValues(bytes);
  return Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
}

export function fingerprintOf(input: StoredAttempt["input"]): string {
  return JSON.stringify(input);
}

export function loadAttempt(): StoredAttempt | null {
  try {
    const raw = window.sessionStorage.getItem(ATTEMPT_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as StoredAttempt & { input?: Record<string, unknown> };
    if (!parsed?.requestId || !/^[a-f0-9]{64}$/.test(parsed.accessToken ?? "")) return null;
    const input = { ...(parsed.input ?? {}) };
    const storedBuyerEmail = typeof input.buyerEmail === "string" ? input.buyerEmail : undefined;
    const legacyBuyerEmail = parsed.orderId
      ? storedBuyerEmail ?? parsed.legacyBuyerEmail
      : parsed.legacyBuyerEmail;
    if (parsed.orderId) delete input.buyerEmail;
    const cleanedInput = input as StoredAttempt["input"];
    return {
      ...parsed,
      input: cleanedInput,
      fingerprint: fingerprintOf(cleanedInput),
      ...(parsed.orderId && legacyBuyerEmail ? { legacyBuyerEmail } : {}),
    };
  } catch {
    return null;
  }
}

/** Returns false when the recovery token could not be stored (private mode, quota, disabled storage). */
export function saveAttempt(attempt: StoredAttempt): boolean {
  try {
    const raw = JSON.stringify(attempt);
    window.sessionStorage.setItem(ATTEMPT_KEY, raw);
    const saved = window.sessionStorage.getItem(ATTEMPT_KEY) === raw;
    if (saved) window.dispatchEvent(new Event(ATTEMPT_UPDATED_EVENT));
    return saved;
  } catch {
    return false;
  }
}

export function clearAttempt(): void {
  try {
    window.sessionStorage.removeItem(ATTEMPT_KEY);
    window.dispatchEvent(new Event(ATTEMPT_UPDATED_EVENT));
  } catch {
    /* ignore */
  }
}

/** Reuse the stored IDs for identical input; otherwise mint a fresh attempt. */
export function attemptFor(
  input: StoredAttempt["input"],
  existing: StoredAttempt | null,
  buyerPhone?: string,
): StoredAttempt {
  const fingerprint = fingerprintOf(input);
  const { buyerEmail, ...legacyInput } = input;
  const resumesLegacyEmailAttempt = !!existing?.legacyBuyerEmail && !!buyerEmail &&
    existing.legacyBuyerEmail.trim().toLowerCase() === buyerEmail.trim().toLowerCase() &&
    existing.fingerprint === fingerprintOf(legacyInput);
  if (existing && (existing.fingerprint === fingerprint || resumesLegacyEmailAttempt)) {
    const nextBuyerPhone = buyerPhone ?? existing.buyerPhone;
    return existing.buyerPhone === nextBuyerPhone ? existing : { ...existing, buyerPhone: nextBuyerPhone };
  }
  return { requestId: crypto.randomUUID(), accessToken: newAccessToken(), fingerprint, input, buyerPhone };
}

export function apiErrorMessage(error: unknown, fallback: string): string {
  if (error && typeof error === "object") {
    const data = (error as { data?: { message?: unknown } }).data;
    if (data && typeof data.message === "string") return data.message;
  }
  return fallback;
}

export function isNetworkError(error: unknown): boolean {
  if (!error || typeof error !== "object") return true;
  const status = (error as { status?: unknown }).status;
  return typeof status !== "number" || status === 0;
}

export function checkoutErrorMessage(error: unknown): string {
  if (isNetworkError(error)) {
    // A plain Error may also come from loading/opening the Razorpay SDK.
    if (error instanceof Error && !(error instanceof TypeError) && !("status" in error)) return error.message;
    return "We could not reach the server. Press pay again; it safely continues the same order.";
  }
  const message = apiErrorMessage(error, "Your order could not be created. Please retry this same order or contact support.");
  const code = (error as { data?: { code?: unknown } }).data?.code;
  // Only append known, non-sensitive support references, never arbitrary data.
  return code === "PAYMENT_ORDER_MISMATCH" || code === "PAYMENT_OFFER_MISMATCH"
    ? `${message} Reference: ${code}.`
    : message;
}
