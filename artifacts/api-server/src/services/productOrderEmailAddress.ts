// Matches Zod v4's z.email() (z.regexes.email) so frontend, OpenAPI/Zod, and
// backend email validation agree on every address.
const EMAIL_PATTERN =
  /^(?!\.)(?!.*\.\.)([A-Za-z0-9_'+\-.]*)[A-Za-z0-9_+-]@([A-Za-z0-9][A-Za-z0-9-]*\.)+[A-Za-z]{2,}$/;
const RAZORPAY_EMPTY_EMAIL = "void@razorpay.com";
const INVISIBLE_AUTOFILL_CHARS = /[\u200B-\u200F\u202A-\u202E\u2060\u2066-\u2069\uFEFF]/g;
const UNICODE_SPACES = /[\u00A0\u1680\u2000-\u200A\u202F\u205F\u3000]/g;

/**
 * Strip only harmless invisible/autofill marks and outer whitespace without
 * silently altering characters inside a malformed email address.
 */
export function sanitizeProductOrderEmailInput(value: string): string {
  return value
    .replace(INVISIBLE_AUTOFILL_CHARS, "")
    .replace(UNICODE_SPACES, " ")
    .trim()
    .toLowerCase();
}

export function normalizeProductOrderEmail(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const email = sanitizeProductOrderEmailInput(value);
  if (email.length > 254 || !EMAIL_PATTERN.test(email) || email === RAZORPAY_EMPTY_EMAIL) return null;
  return email;
}
