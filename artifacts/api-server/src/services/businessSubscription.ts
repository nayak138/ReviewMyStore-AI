export const SUBSCRIPTION_EXPIRING_SOON_DAYS = 30;

export type DerivedBusinessSubscriptionStatus =
  | "ACTIVE"
  | "EXPIRING_SOON"
  | "EXPIRED";

export function isValidCalendarDate(value: string | null): boolean {
  if (value === null) return true;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;

  const parsed = new Date(`${value}T00:00:00.000Z`);
  return (
    !Number.isNaN(parsed.getTime()) &&
    parsed.toISOString().slice(0, 10) === value
  );
}

export function deriveBusinessSubscriptionStatus(
  renewalDate: string | null,
  today = new Date().toISOString().slice(0, 10),
): DerivedBusinessSubscriptionStatus {
  if (!renewalDate) return "ACTIVE";
  if (renewalDate < today) return "EXPIRED";

  const expiringSoonThrough = new Date(`${today}T00:00:00.000Z`);
  expiringSoonThrough.setUTCDate(
    expiringSoonThrough.getUTCDate() + SUBSCRIPTION_EXPIRING_SOON_DAYS,
  );
  const expiringSoonThroughDate = expiringSoonThrough
    .toISOString()
    .slice(0, 10);

  return renewalDate <= expiringSoonThroughDate
    ? "EXPIRING_SOON"
    : "ACTIVE";
}