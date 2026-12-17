import * as z from "zod";

const SOCIAL_HOSTS = {
  instagram: new Set(["instagram.com", "m.instagram.com"]),
  facebook: new Set(["facebook.com", "fb.com", "m.facebook.com"]),
} as const;

const PHONE_PATTERN = /^\+?[0-9 ().-]+$/;
const MIN_PHONE_DIGITS = 7;
const MAX_PHONE_DIGITS = 15;
const INVISIBLE_AUTOFILL_CHARS = /[\u200B-\u200F\u202A-\u202E\u2060\u2066-\u2069\uFEFF]/g;
const UNICODE_SPACES = /[\u00A0\u1680\u2000-\u200A\u202F\u205F\u3000]/g;
const UNICODE_DASHES = /[\u2010-\u2015\u2212]/g;

/** Strip harmless invisible/autofill Unicode marks and normalize Unicode spaces. */
export function cleanAutofillText(value: string): string {
  return value
    .replace(INVISIBLE_AUTOFILL_CHARS, "")
    .replace(UNICODE_SPACES, " ")
    .trim();
}

function sanitizePhoneInput(value: string): string {
  return cleanAutofillText(value)
    .replace(UNICODE_DASHES, "-")
    .replace(/^\(\s*(\+\d{1,4})\s*\)/, "$1 ")
    .trim();
}

function normalizeIndianMobileDigits(digits: string, hasPlus: boolean): string | null {
  if (!hasPlus) {
    if (/^[6-9]\d{9}$/.test(digits)) return `+91${digits}`;
    if (/^0([6-9]\d{9})$/.test(digits)) return `+91${digits.slice(1)}`;
    if (/^91([6-9]\d{9})$/.test(digits)) return `+${digits}`;
    if (/^0091([6-9]\d{9})$/.test(digits)) return `+91${digits.slice(4)}`;
    return null;
  }
  if (/^91([6-9]\d{9})$/.test(digits)) return `+${digits}`;
  if (/^910([6-9]\d{9})$/.test(digits)) return `+91${digits.slice(3)}`;
  return null;
}

function parsedUrl(value: unknown, protocols: readonly string[]): URL | null {
  if (typeof value !== "string") return null;
  const cleaned = cleanAutofillText(value);
  if (!cleaned) return null;

  try {
    const url = new URL(cleaned);
    if (
      !protocols.includes(url.protocol) ||
      !url.hostname ||
      url.username ||
      url.password
    ) {
      return null;
    }
    return url;
  } catch {
    return null;
  }
}

function parsedHttpsUrl(value: unknown): URL | null {
  return parsedUrl(value, ["https:"]);
}

function parsedWebsiteUrl(value: unknown): URL | null {
  return parsedUrl(value, ["http:", "https:"]);
}

function normalizedHostname(url: URL): string {
  return url.hostname.toLowerCase().replace(/^www\./, "");
}

export function safeWebsiteUrl(value: unknown): string | null {
  const url = parsedWebsiteUrl(value);
  return url ? url.toString() : null;
}

export function safeSocialUrl(
  value: unknown,
  network: keyof typeof SOCIAL_HOSTS,
): string | null {
  const url = parsedHttpsUrl(value);
  if (
    !url ||
    url.port ||
    !SOCIAL_HOSTS[network].has(normalizedHostname(url))
  ) {
    return null;
  }
  return url.toString();
}

export function safePhoneNumber(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const trimmed = sanitizePhoneInput(value);
  if (!trimmed) return null;

  const digits = trimmed.replace(/\D/g, "");
  if (
    !PHONE_PATTERN.test(trimmed) ||
    digits.length < MIN_PHONE_DIGITS ||
    digits.length > MAX_PHONE_DIGITS
  ) {
    return null;
  }
  return `${trimmed.startsWith("+") ? "+" : ""}${digits}`;
}

/**
 * Checkout-specific phone normalization: accepts Indian mobile formats
 * (10-digit, leading 0, 91, +91, (+91), autofill spaces/dashes) and normalizes
 * them to +91XXXXXXXXXX, while still allowing other valid 7-15 digit numbers.
 */
export function safeCheckoutPhoneNumber(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const trimmed = sanitizePhoneInput(value);
  if (!trimmed || !PHONE_PATTERN.test(trimmed)) return null;

  const hasPlus = trimmed.startsWith("+");
  const digits = trimmed.replace(/\D/g, "");
  const indian = normalizeIndianMobileDigits(digits, hasPlus);
  if (indian) return indian;

  if (digits.length < MIN_PHONE_DIGITS || digits.length > MAX_PHONE_DIGITS) {
    return null;
  }
  return `${hasPlus ? "+" : ""}${digits}`;
}

/**
 * Checkout-specific WhatsApp normalization: accepts Indian 10-digit/0/91/+91/(+91)
 * mobile numbers (normalizing to +91XXXXXXXXXX) as well as international + numbers.
 */
export function safeCheckoutWhatsappNumber(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const trimmed = sanitizePhoneInput(value);
  if (!trimmed || !PHONE_PATTERN.test(trimmed)) return null;

  const hasPlus = trimmed.startsWith("+");
  const digits = trimmed.replace(/\D/g, "");
  const indian = normalizeIndianMobileDigits(digits, hasPlus);
  if (indian) return indian;

  if (
    !hasPlus ||
    digits.length < MIN_PHONE_DIGITS ||
    digits.length > MAX_PHONE_DIGITS ||
    digits.startsWith("0")
  ) {
    return null;
  }
  return `+${digits}`;
}

export function safeWhatsappNumber(value: unknown): string | null {
  const normalized = safeWhatsappInputNumber(value);
  return normalized?.replace(/^\+/, "") ?? null;
}

function safeWhatsappInputNumber(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const trimmed = sanitizePhoneInput(value);
  if (!trimmed || !trimmed.startsWith("+")) return null;

  const digits = trimmed.replace(/\D/g, "");
  if (
    !PHONE_PATTERN.test(trimmed) ||
    digits.length < MIN_PHONE_DIGITS ||
    digits.length > MAX_PHONE_DIGITS ||
    digits.startsWith("0")
  ) {
    return null;
  }
  return `+${digits}`;
}

export function safePhoneHref(value: unknown): string | null {
  const number = safePhoneNumber(value);
  return number ? `tel:${number}` : null;
}

export function safeWhatsappHref(value: unknown): string | null {
  const number = safeWhatsappNumber(value);
  return number ? `https://wa.me/${number}` : null;
}

const optionalHttpsUrlSchema = z
  .string()
  .nullable()
  .optional()
  .refine(
    (value) =>
      value == null ||
      value.trim() === "" ||
      parsedHttpsUrl(value) !== null,
    "Use a valid https:// URL",
  );

const optionalWebsiteUrlSchema = z
  .string()
  .nullable()
  .optional()
  .refine(
    (value) =>
      value == null ||
      value.trim() === "" ||
      parsedWebsiteUrl(value) !== null,
    "Use a valid http:// or https:// URL",
  );

const optionalPhoneNumberSchema = z
  .string()
  .nullable()
  .optional()
  .refine(
    (value) =>
      value == null ||
      value.trim() === "" ||
      safePhoneNumber(value) !== null,
    "Use a phone number with 7 to 15 digits",
  );

const optionalWhatsappNumberSchema = z
  .string()
  .nullable()
  .optional()
  .refine(
    (value) =>
      value == null ||
      value.trim() === "" ||
      safeWhatsappInputNumber(value) !== null,
    "Use an international WhatsApp number starting with + and including its country code, such as +1 555 123 4567",
  );

export const websiteUrlSchema = optionalWebsiteUrlSchema;

export const instagramUrlSchema = optionalHttpsUrlSchema.refine(
  (value) =>
    value == null ||
    value.trim() === "" ||
    safeSocialUrl(value, "instagram") !== null,
  "Use an HTTPS Instagram URL",
);

export const facebookUrlSchema = optionalHttpsUrlSchema.refine(
  (value) =>
    value == null ||
    value.trim() === "" ||
    safeSocialUrl(value, "facebook") !== null,
  "Use an HTTPS Facebook URL",
);

export const phoneNumberSchema = optionalPhoneNumberSchema;
export const whatsappNumberSchema = optionalWhatsappNumberSchema;

export interface BusinessContactFormInput {
  phone?: string | null;
  website?: string | null;
  instagramUrl?: string | null;
  facebookUrl?: string | null;
  whatsappNumber?: string | null;
}

export type MissingBusinessLinkField =
  | "Website"
  | "Instagram"
  | "Facebook";
/** Blank optional form values become null, and phone values use safe storage formats. */
export function normalizeBusinessContactFields<
  T extends BusinessContactFormInput,
>(values: T): T {
  const blankToNull = (value: string | null | undefined) =>
    value?.trim() || null;
  return {
    ...values,
    phone: safePhoneNumber(values.phone),
    website: blankToNull(values.website),
    instagramUrl: blankToNull(values.instagramUrl),
    facebookUrl: blankToNull(values.facebookUrl),
    whatsappNumber: safeWhatsappInputNumber(values.whatsappNumber),
  } as T;
}

export function getMissingBusinessLinks(
  business: Pick<
    BusinessContactFormInput,
    "website" | "instagramUrl" | "facebookUrl"
  >,
): MissingBusinessLinkField[] {
  const missing: MissingBusinessLinkField[] = [];
  if (!safeWebsiteUrl(business.website)) missing.push("Website");
  if (!safeSocialUrl(business.instagramUrl, "instagram")) {
    missing.push("Instagram");
  }
  if (!safeSocialUrl(business.facebookUrl, "facebook")) {
    missing.push("Facebook");
  }
  return missing;
}
