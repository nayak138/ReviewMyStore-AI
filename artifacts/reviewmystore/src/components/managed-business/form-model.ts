import type {
  KeywordCategory,
  ManagedBusinessDetail,
  ManagedBusinessSaveInput,
  ManagedCampaignFieldsStatus,
  PlaceDetails,
  SupportedLanguage,
} from "@workspace/api-client-react";
import {
  safeWebsiteUrl,
  safePhoneNumber,
  safeSocialUrl,
  safeWhatsappNumber,
} from "@/lib/urlValidation";

export const MAX_KEYWORDS = 40;

export interface KeywordDraft {
  key: string;
  label: string;
  category: KeywordCategory;
}

export interface ManagedFormValues {
  name: string;
  category: string;
  businessCategory: string;
  businessSubcategory: string;
  needsKeywords: boolean;
  phone: string;
  googlePlaceId: string;
  address: string;
  website: string;
  instagramUrl: string;
  facebookUrl: string;
  whatsappNumber: string;
  latitude: string;
  longitude: string;
  googleRating: string;
  googleReviewCount: string;
  defaultLanguage: SupportedLanguage;
  campaignName: string;
  campaignStatus: ManagedCampaignFieldsStatus;
  campaignDescription: string;
  keywords: KeywordDraft[];
}

export type FormErrors = Partial<Record<keyof ManagedFormValues | "keywords", string>>;

let keySeq = 0;
export const newKeywordKey = () => `kw-${++keySeq}`;

export function emptyFormValues(): ManagedFormValues {
  return {
    name: "",
    category: "",
    businessCategory: "",
    businessSubcategory: "",
    needsKeywords: false,
    phone: "",
    googlePlaceId: "",
    address: "",
    website: "",
    instagramUrl: "",
    facebookUrl: "",
    whatsappNumber: "",
    latitude: "",
    longitude: "",
    googleRating: "",
    googleReviewCount: "",
    defaultLanguage: "en",
    campaignName: "Google Reviews",
    campaignStatus: "ACTIVE",
    campaignDescription: "",
    keywords: [],
  };
}

const str = (v: string | number | null | undefined) => (v === null || v === undefined ? "" : String(v));

export function valuesFromDetail(detail: ManagedBusinessDetail): ManagedFormValues {
  const b = detail.business;
  const status = detail.campaign.status;
  return {
    name: b.name,
    category: b.category,
    businessCategory: b.businessCategory ?? "",
    businessSubcategory: b.businessSubcategory ?? "",
    needsKeywords: detail.needsKeywords,
    phone: str(b.phone),
    googlePlaceId: str(b.googlePlaceId),
    address: str(b.address),
    website: str(b.website),
    instagramUrl: str(b.instagramUrl),
    facebookUrl: str(b.facebookUrl),
    whatsappNumber: b.whatsappNumber ? (b.whatsappNumber.startsWith("+") ? b.whatsappNumber : `+${b.whatsappNumber}`) : "",
    latitude: str(b.latitude),
    longitude: str(b.longitude),
    googleRating: str(b.googleRating),
    googleReviewCount: str(b.googleReviewCount),
    defaultLanguage: b.defaultLanguage,
    campaignName: detail.campaign.name,
    campaignStatus: status === "ARCHIVED" ? "DISABLED" : status,
    campaignDescription: str(detail.campaign.description),
    keywords: [...detail.keywords]
      .sort((a, b2) => a.sortOrder - b2.sortOrder)
      .map((k) => ({ key: newKeywordKey(), label: k.label, category: k.category })),
  };
}

/**
 * Replace Google-derived fields with the selected place's values. Missing
 * values are cleared, never carried over from a previous business. When the
 * place ID changes, manually entered social/contact extras are cleared too so
 * one shop's details never leak onto another. Campaign work is kept.
 */
export function applyPlaceDetails(current: ManagedFormValues, place: PlaceDetails): ManagedFormValues {
  const differentPlace = current.googlePlaceId.trim() !== place.placeId;
  return {
    ...current,
    name: place.name?.trim() ?? "",
    category: str(place.category),
    phone: str(place.phone),
    googlePlaceId: place.placeId,
    address: str(place.formattedAddress),
    website: str(place.website),
    latitude: str(place.latitude),
    longitude: str(place.longitude),
    googleRating: str(place.rating),
    googleReviewCount: str(place.userRatingCount),
    ...(differentPlace ? { instagramUrl: "", facebookUrl: "", whatsappNumber: "" } : {}),
  };
}

/** Required business fields Google did not supply; the team must enter these manually. */
export function missingRequiredFromPlace(place: PlaceDetails): string[] {
  const missing: string[] = [];
  if (!place.name?.trim()) missing.push("Business name");
  if (!place.category?.trim()) missing.push("Category");
  if (!safePhoneNumber(place.phone)) missing.push("Phone");
  return missing;
}

const LENGTH_LIMITS: Partial<Record<keyof ManagedFormValues, number>> = {
  name: 200,
  category: 120,
  phone: 32,
  googlePlaceId: 300,
  address: 1000,
  website: 2000,
  instagramUrl: 2000,
  facebookUrl: 2000,
  whatsappNumber: 32,
  campaignName: 120,
  campaignDescription: 2000,
};

const keywordIdentity = (k: { label: string; category: KeywordCategory }) =>
  `${k.category}::${k.label.trim().toLowerCase()}`;

/** Keys of keywords whose label repeats within the same category (all but the first). */
export function duplicateKeywordKeys(keywords: KeywordDraft[]): Set<string> {
  const seen = new Set<string>();
  const dupes = new Set<string>();
  for (const k of keywords) {
    if (!k.label.trim()) continue;
    const id = keywordIdentity(k);
    if (seen.has(id)) dupes.add(k.key);
    else seen.add(id);
  }
  return dupes;
}

/** Errors that can be shown live, before the user presses save. */
export function liveErrors(values: ManagedFormValues): FormErrors {
  const errors: FormErrors = {};
  for (const [field, max] of Object.entries(LENGTH_LIMITS) as [keyof ManagedFormValues, number][]) {
    const value = (values[field] as string).trim();
    if (value.length > max) errors[field] = `Too long: ${value.length} of ${max} characters`;
  }
  if (duplicateKeywordKeys(values.keywords).size) {
    errors.keywords = "Remove duplicate keywords in the same category";
  } else if (values.keywords.filter((k) => k.label.trim()).length > MAX_KEYWORDS) {
    errors.keywords = `Up to ${MAX_KEYWORDS} keywords`;
  } else if (values.keywords.some((k) => k.label.trim().length > 80)) {
    errors.keywords = "Keywords must be 80 characters or fewer";
  }
  return errors;
}

function optionalNumber(
  raw: string,
  field: keyof ManagedFormValues,
  errors: FormErrors,
  min: number,
  max: number,
  integer = false,
): number | null {
  const t = raw.trim();
  if (!t) return null;
  const n = Number(t);
  if (!Number.isFinite(n) || n < min || n > max || (integer && !Number.isInteger(n))) {
    errors[field] = integer ? `Whole number between ${min} and ${max}` : `Number between ${min} and ${max}`;
    return null;
  }
  return n;
}

const optionalText = (raw: string) => (raw.trim() ? raw.trim() : null);

export function buildPayload(values: ManagedFormValues): { payload?: ManagedBusinessSaveInput; errors: FormErrors } {
  const errors: FormErrors = {};
  if (!values.name.trim()) errors.name = "Business name is required";
  if (!values.category.trim()) errors.category = "Category is required";
  const phone = safePhoneNumber(values.phone);
  if (!values.phone.trim()) errors.phone = "Phone number is required";
  else if (!phone) errors.phone = "Enter a real phone number, 7 to 15 digits";

  const url = (raw: string, field: "website" | "instagramUrl" | "facebookUrl") => {
    if (!raw.trim()) return null;
    const withScheme = /^https?:\/\//i.test(raw.trim()) ? raw.trim() : `https://${raw.trim()}`;
    const normalized =
      field === "website"
        ? safeWebsiteUrl(withScheme)
        : safeSocialUrl(withScheme, field === "instagramUrl" ? "instagram" : "facebook");
    if (!normalized) {
      errors[field] =
        field === "website"
          ? "Use a full http:// or https:// address"
          : `Use an https://${field === "instagramUrl" ? "instagram.com" : "facebook.com"}/... link`;
    }
    return normalized;
  };
  const website = url(values.website, "website");
  const instagramUrl = url(values.instagramUrl, "instagramUrl");
  const facebookUrl = url(values.facebookUrl, "facebookUrl");

  let whatsappNumber: string | null = null;
  if (values.whatsappNumber.trim()) {
    const digits = safeWhatsappNumber(values.whatsappNumber);
    if (!digits) errors.whatsappNumber = "Use international format, such as +91 98290 12345";
    else whatsappNumber = `+${digits}`;
  }

  const latitude = optionalNumber(values.latitude, "latitude", errors, -90, 90);
  const longitude = optionalNumber(values.longitude, "longitude", errors, -180, 180);
  const googleRating = optionalNumber(values.googleRating, "googleRating", errors, 0, 5);
  const googleReviewCount = optionalNumber(values.googleReviewCount, "googleReviewCount", errors, 0, 2147483647, true);

  if (!values.campaignName.trim()) errors.campaignName = "Campaign name is required";
  const keywords = values.keywords
    .map((k) => ({ label: k.label.trim(), category: k.category }))
    .filter((k) => k.label);
  // Length and duplicate checks override format messages for the same field.
  Object.assign(errors, liveErrors(values));

  if (Object.keys(errors).length) return { errors };
  return {
    errors,
    payload: {
      business: {
        name: values.name.trim(),
        category: values.category.trim(),
        businessCategory: optionalText(values.businessCategory),
        businessSubcategory: optionalText(values.businessSubcategory),
        phone: phone!,
        googlePlaceId: optionalText(values.googlePlaceId),
        address: optionalText(values.address),
        website,
        instagramUrl,
        facebookUrl,
        whatsappNumber,
        latitude,
        longitude,
        googleRating,
        googleReviewCount,
        defaultLanguage: values.defaultLanguage,
      },
      campaign: {
        name: values.campaignName.trim(),
        status: values.campaignStatus,
        description: optionalText(values.campaignDescription),
        keywords,
      },
    },
  };
}

export function reviewUrl(reviewPath: string): string {
  const base = import.meta.env.BASE_URL.replace(/\/$/, "");
  const path = reviewPath.startsWith("/") ? reviewPath : `/${reviewPath}`;
  return `${window.location.origin}${base}${path}`;
}

export function errorMessage(error: unknown, fallback: string): string {
  if (error && typeof error === "object") {
    const data = (error as { data?: { message?: unknown } }).data;
    if (data && typeof data.message === "string") return data.message;
    if (error instanceof Error && error.message) return error.message;
  }
  return fallback;
}
