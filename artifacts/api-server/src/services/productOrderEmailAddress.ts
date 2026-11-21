const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const RAZORPAY_EMPTY_EMAIL = "void@razorpay.com";

export function normalizeProductOrderEmail(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const email = value.trim().toLowerCase();
  if (email.length > 254 || !EMAIL_PATTERN.test(email) || email === RAZORPAY_EMPTY_EMAIL) return null;
  return email;
}
