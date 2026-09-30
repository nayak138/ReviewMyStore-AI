export const SUBSCRIPTION_EXPIRING_SOON_DAYS = 30;
export const DEFAULT_BUSINESS_SUBSCRIPTION_REMINDER_DAYS = 30;
export const BUSINESS_SUBSCRIPTION_REMINDER_DAY_OPTIONS = [
  7, 14, 30, 60,
] as const;
export type BusinessSubscriptionReminderDays =
  (typeof BUSINESS_SUBSCRIPTION_REMINDER_DAY_OPTIONS)[number];

export function isBusinessSubscriptionReminderDays(
  value: number,
): value is BusinessSubscriptionReminderDays {
  return BUSINESS_SUBSCRIPTION_REMINDER_DAY_OPTIONS.some(
    (option) => option === value,
  );
}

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

export function getBusinessSubscriptionReminderCutoffDate(
  today = new Date().toISOString().slice(0, 10),
  reminderDays = DEFAULT_BUSINESS_SUBSCRIPTION_REMINDER_DAYS,
): string {
  if (!isBusinessSubscriptionReminderDays(reminderDays)) {
    throw new RangeError("Unsupported business subscription reminder window.");
  }
  const cutoff = new Date(`${today}T00:00:00.000Z`);
  cutoff.setUTCDate(cutoff.getUTCDate() + reminderDays);
  return cutoff.toISOString().slice(0, 10);
}

export function isBusinessSubscriptionReminderDue(
  renewalDate: string | null,
  today = new Date().toISOString().slice(0, 10),
  reminderDays = DEFAULT_BUSINESS_SUBSCRIPTION_REMINDER_DAYS,
): boolean {
  return (
    renewalDate !== null &&
    isBusinessSubscriptionReminderDays(reminderDays) &&
    renewalDate > today &&
    renewalDate <= getBusinessSubscriptionReminderCutoffDate(
      today,
      reminderDays,
    )
  );
}