import type {
  ManagedBusinessFields,
  PlaceDetails,
  ProductOfferItem,
  ProductOrderInput,
  ProductShipping,
} from "@workspace/api-client-react";
import {
  safeHttpsUrl,
  safePhoneNumber,
  safeSocialUrl,
  safeWhatsappNumber,
} from "@/lib/urlValidation";

export type ProductId = "QR_PDF" | "NFC_STANDEE";

/** Static prices used only for the prerendered shell; checkout always uses the server catalog. */
export const FALLBACK_PRODUCTS: ProductOfferItem[] = [
  { id: "QR_PDF", name: "QR Code PDF", price: 99900, shipping: 0, total: 99900 },
  { id: "NFC_STANDEE", name: "NFC + QR Standee", price: 179900, shipping: 8000, total: 187900 },
];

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
  website: string;
  instagramUrl: string;
  facebookUrl: string;
  whatsappNumber: string;
  latitude: number | null;
  longitude: number | null;
  googleRating: number | null;
  googleReviewCount: number | null;
}

export interface ShippingDraft {
  recipient: string;
  phone: string;
  line1: string;
  line2: string;
  city: string;
  state: string;
  postalCode: string;
}

export interface CheckoutDraft {
  buyerEmail: string;
  business: BusinessDraft;
  shipping: ShippingDraft;
}

export const emptyBusiness = (): BusinessDraft => ({
  name: "",
  category: "",
  phone: "",
  googlePlaceId: "",
  address: "",
  website: "",
  instagramUrl: "",
  facebookUrl: "",
  whatsappNumber: "",
  latitude: null,
  longitude: null,
  googleRating: null,
  googleReviewCount: null,
});

export const emptyShipping = (): ShippingDraft => ({
  recipient: "",
  phone: "",
  line1: "",
  line2: "",
  city: "",
  state: "",
  postalCode: "",
});

export const emptyDraft = (): CheckoutDraft => ({
  buyerEmail: "",
  business: emptyBusiness(),
  shipping: emptyShipping(),
});

/**
 * Replace everything Google-derived with the newly selected place. Fields
 * Google cannot supply (socials, WhatsApp) are cleared when the place changes
 * so one shop's details never leak onto another. Shipping is never touched.
 */
export function applyPlace(current: BusinessDraft, place: PlaceDetails): BusinessDraft {
  const samePlace = current.googlePlaceId === place.placeId;
  return {
    name: place.name?.trim() ?? "",
    category: place.category?.trim() ?? "",
    phone: place.phone?.trim() ?? "",
    googlePlaceId: place.placeId,
    address: place.formattedAddress?.trim() ?? "",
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
  if (!place.category?.trim()) missing.push("category");
  if (!safePhoneNumber(place.phone)) missing.push("phone");
  return missing;
}

export type FieldErrors = Record<string, string>;

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
const PIN = /^[1-9][0-9]{5}$/;

const opt = (v: string) => (v.trim() ? v.trim() : null);
const withScheme = (v: string) => (/^https?:\/\//i.test(v.trim()) ? v.trim() : `https://${v.trim()}`);

export function validateDraft(
  draft: CheckoutDraft,
  productId: ProductId,
): { errors: FieldErrors; business?: ManagedBusinessFields; shipping?: ProductShipping; buyerEmail?: string } {
  const errors: FieldErrors = {};
  const b = draft.business;
  const email = draft.buyerEmail.trim();
  if (!email) errors.buyerEmail = "Email is required";
  else if (!EMAIL.test(email) || email.length > 254) errors.buyerEmail = "Enter a valid email address";

  if (!b.name.trim()) errors.name = "Business name is required";
  else if (b.name.trim().length > 200) errors.name = "Keep it under 200 characters";
  if (!b.category.trim()) errors.category = "Category is required";
  else if (b.category.trim().length > 120) errors.category = "Keep it under 120 characters";
  const phone = safePhoneNumber(b.phone);
  if (!b.phone.trim()) errors.phone = "Business phone is required";
  else if (!phone) errors.phone = "Enter a real phone number, 7 to 15 digits";

  const website = b.website.trim() ? safeHttpsUrl(withScheme(b.website)) : null;
  if (b.website.trim() && !website) errors.website = "Use a full https:// address";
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

  let shipping: ProductShipping | undefined;
  if (productId === "NFC_STANDEE") {
    const s = draft.shipping;
    if (!s.recipient.trim()) errors["shipping.recipient"] = "Recipient name is required";
    const sPhone = safePhoneNumber(s.phone);
    if (!s.phone.trim()) errors["shipping.phone"] = "Recipient phone is required";
    else if (!sPhone) errors["shipping.phone"] = "Enter a real phone number";
    if (s.line1.trim().length < 5) errors["shipping.line1"] = "Enter the full street address";
    if (!s.city.trim()) errors["shipping.city"] = "City is required";
    if (!s.state.trim()) errors["shipping.state"] = "State is required";
    if (!PIN.test(s.postalCode.trim())) errors["shipping.postalCode"] = "Enter a 6-digit Indian PIN code";
    if (!Object.keys(errors).some((k) => k.startsWith("shipping."))) {
      shipping = {
        recipient: s.recipient.trim(),
        phone: sPhone!,
        line1: s.line1.trim(),
        ...(s.line2.trim() ? { line2: s.line2.trim() } : {}),
        city: s.city.trim(),
        state: s.state.trim(),
        postalCode: s.postalCode.trim(),
        country: "IN",
      };
    }
  }

  if (Object.keys(errors).length) return { errors };
  return {
    errors,
    buyerEmail: email,
    shipping,
    business: {
      name: b.name.trim(),
      category: b.category.trim(),
      phone: phone!,
      googlePlaceId: opt(b.googlePlaceId),
      address: opt(b.address),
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

export interface StoredAttempt {
  requestId: string;
  accessToken: string;
  fingerprint: string;
  input: Omit<ProductOrderInput, "requestId" | "accessToken">;
  orderId?: string;
  razorpayOrderId?: string;
  paymentStarted?: boolean;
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
    const parsed = JSON.parse(raw) as StoredAttempt;
    if (!parsed?.requestId || !/^[a-f0-9]{64}$/.test(parsed.accessToken ?? "")) return null;
    return parsed;
  } catch {
    return null;
  }
}

/** Returns false when the recovery token could not be stored (private mode, quota, disabled storage). */
export function saveAttempt(attempt: StoredAttempt): boolean {
  try {
    const raw = JSON.stringify(attempt);
    window.sessionStorage.setItem(ATTEMPT_KEY, raw);
    return window.sessionStorage.getItem(ATTEMPT_KEY) === raw;
  } catch {
    return false;
  }
}

export function clearAttempt(): void {
  try {
    window.sessionStorage.removeItem(ATTEMPT_KEY);
  } catch {
    /* ignore */
  }
}

/** Reuse the stored IDs for identical input; otherwise mint a fresh attempt. */
export function attemptFor(input: StoredAttempt["input"], existing: StoredAttempt | null): StoredAttempt {
  const fingerprint = fingerprintOf(input);
  if (existing && existing.fingerprint === fingerprint) return existing;
  return { requestId: crypto.randomUUID(), accessToken: newAccessToken(), fingerprint, input };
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
  return typeof status !== "number" || status === 0 || status >= 500;
}
