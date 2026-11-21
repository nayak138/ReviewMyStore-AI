import * as z from "zod";

const SOCIAL_HOSTS = {
  instagram: new Set(["instagram.com", "m.instagram.com"]),
  facebook: new Set(["facebook.com", "fb.com", "m.facebook.com"]),
} as const;

const PHONE_PATTERN = /^\+?[0-9 ().-]+$/;
const MIN_PHONE_DIGITS = 7;
const MAX_PHONE_DIGITS = 15;

function parsedUrl(value: unknown, protocols: readonly string[]): URL | null {
  if (typeof value !== "string" || !value.trim()) return null;

  try {
    const url = new URL(value.trim());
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
  const trimmed = value.trim();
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

export function safeWhatsappNumber(value: unknown): string | null {
  const normalized = safeWhatsappInputNumber(value);
  return normalized?.replace(/^\+/, "") ?? null;
}

function safeWhatsappInputNumber(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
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
