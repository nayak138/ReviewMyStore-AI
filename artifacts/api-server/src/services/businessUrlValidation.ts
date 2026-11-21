const SOCIAL_HOSTS = {
  instagram: new Set(["instagram.com", "m.instagram.com"]),
  facebook: new Set(["facebook.com", "fb.com", "m.facebook.com"]),
} as const;

const PHONE_PATTERN = /^\+?[0-9 ().-]+$/;
const MIN_PHONE_DIGITS = 7;
const MAX_PHONE_DIGITS = 15;

export class InvalidBusinessContactError extends Error {
  readonly status = 400;
  readonly code = "INVALID_BUSINESS_CONTACT";

  constructor(message: string) {
    super(message);
    this.name = "InvalidBusinessContactError";
  }
}

function normalizeUrl(
  value: string | null | undefined,
  label: string,
  protocols: readonly string[],
  protocolDescription: string,
): string | null | undefined {
  if (value === undefined || value === null) return value;
  const trimmed = value.trim();
  if (!trimmed) return null;

  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    throw new InvalidBusinessContactError(
      `${label} must be a valid ${protocolDescription} URL.`,
    );
  }

  if (
    !protocols.includes(parsed.protocol) ||
    !parsed.hostname ||
    parsed.username ||
    parsed.password
  ) {
    throw new InvalidBusinessContactError(
      `${label} must be a valid ${protocolDescription} URL.`,
    );
  }
  return parsed.toString();
}

function normalizeHttpsUrl(
  value: string | null | undefined,
  label: string,
): string | null | undefined {
  return normalizeUrl(value, label, ["https:"], "HTTPS");
}

function normalizeWebsiteUrl(
  value: string | null | undefined,
  label: string,
): string | null | undefined {
  return normalizeUrl(value, label, ["http:", "https:"], "HTTP or HTTPS");
}

function normalizePhoneNumber(
  value: string | null | undefined,
  label: string,
  keepPlus: boolean,
  requireInternational = false,
): string | null | undefined {
  if (value === undefined || value === null) return value;
  const trimmed = value.trim();
  if (!trimmed) return null;

  const digits = trimmed.replace(/\D/g, "");
  if (
    !PHONE_PATTERN.test(trimmed) ||
    digits.length < MIN_PHONE_DIGITS ||
    digits.length > MAX_PHONE_DIGITS ||
    (requireInternational &&
      (!trimmed.startsWith("+") || digits.startsWith("0")))
  ) {
    throw new InvalidBusinessContactError(
      requireInternational
        ? `${label} must be an international number with a country calling code, starting with +, and contain 7 to 15 digits.`
        : `${label} must contain 7 to 15 digits and only standard phone punctuation.`,
    );
  }

  return `${(keepPlus || requireInternational) && trimmed.startsWith("+") ? "+" : ""}${digits}`;
}

function normalizeSocialUrl(
  value: string | null | undefined,
  network: keyof typeof SOCIAL_HOSTS,
  label: string,
): string | null | undefined {
  const normalized = normalizeHttpsUrl(value, label);
  if (!normalized) return normalized;

  const parsed = new URL(normalized);
  const hostname = parsed.hostname.toLowerCase().replace(/^www\./, "");
  if (parsed.port || !SOCIAL_HOSTS[network].has(hostname)) {
    throw new InvalidBusinessContactError(
      `${label} must use an official ${label.toLowerCase()} URL.`,
    );
  }
  return normalized;
}

export interface BusinessUrlFields {
  website?: string | null;
  instagramUrl?: string | null;
  facebookUrl?: string | null;
  phone?: string | null;
  whatsappNumber?: string | null;
}

/**
 * Normalize links and numbers when they enter the API, then defensively filter
 * them again on public rendering. This prevents unsafe values from new writes
 * while safely handling historical rows until the cleanup command is run.
 */
export function normalizeBusinessUrls<T extends BusinessUrlFields>(
  input: T,
): T {
  return {
    ...input,
    ...(input.website !== undefined
      ? { website: normalizeWebsiteUrl(input.website, "Website") }
      : {}),
    ...(input.instagramUrl !== undefined
      ? {
          instagramUrl: normalizeSocialUrl(
            input.instagramUrl,
            "instagram",
            "Instagram",
          ),
        }
      : {}),
    ...(input.facebookUrl !== undefined
      ? {
          facebookUrl: normalizeSocialUrl(
            input.facebookUrl,
            "facebook",
            "Facebook",
          ),
        }
      : {}),
    ...(input.phone !== undefined
      ? { phone: normalizePhoneNumber(input.phone, "Phone", true) }
      : {}),
    ...(input.whatsappNumber !== undefined
      ? {
          whatsappNumber: normalizePhoneNumber(
            input.whatsappNumber,
            "WhatsApp number",
            true,
            true,
          ),
        }
      : {}),
  } as T;
}

export function safePublicHttpUrl(value: string | null): string | null {
  try {
    return normalizeWebsiteUrl(value, "Website") ?? null;
  } catch {
    return null;
  }
}

export function safePublicSocialUrl(
  value: string | null,
  network: keyof typeof SOCIAL_HOSTS,
): string | null {
  try {
    return (
      normalizeSocialUrl(
        value,
        network,
        network === "instagram" ? "Instagram" : "Facebook",
      ) ?? null
    );
  } catch {
    return null;
  }
}

export function safePublicPhoneNumber(value: string | null): string | null {
  try {
    return normalizePhoneNumber(value, "Phone", true) ?? null;
  } catch {
    return null;
  }
}

export function safePublicWhatsappNumber(value: string | null): string | null {
  try {
    return normalizePhoneNumber(value, "WhatsApp number", true, true) ?? null;
  } catch {
    return null;
  }
}

export type InvalidLegacyBusinessUrls = Partial<
  Pick<BusinessUrlFields, "website" | "instagramUrl" | "facebookUrl">
>;

export interface LegacyBusinessUrlValues {
  website: string | null;
  instagramUrl: string | null;
  facebookUrl: string | null;
}

/** Return only invalid persisted URL fields, leaving valid values untouched. */
export function invalidLegacyBusinessUrls(
  input: LegacyBusinessUrlValues,
): InvalidLegacyBusinessUrls {
  const invalid: InvalidLegacyBusinessUrls = {};
  if (input.website !== null && safePublicHttpUrl(input.website) === null) {
    invalid.website = null;
  }
  if (
    input.instagramUrl !== null &&
    safePublicSocialUrl(input.instagramUrl, "instagram") === null
  ) {
    invalid.instagramUrl = null;
  }
  if (
    input.facebookUrl !== null &&
    safePublicSocialUrl(input.facebookUrl, "facebook") === null
  ) {
    invalid.facebookUrl = null;
  }
  return invalid;
}
