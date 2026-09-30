import assert from "node:assert/strict";
import test from "node:test";
import {
  DEFAULT_BUSINESS_SUBSCRIPTION_REMINDER_DAYS,
  deriveBusinessSubscriptionStatus,
  getBusinessSubscriptionReminderCutoffDate,
  isBusinessSubscriptionReminderDue,
  isValidCalendarDate,
} from "./businessSubscription";

test("a missing renewal date keeps the subscription active", () => {
  assert.equal(deriveBusinessSubscriptionStatus(null, "2026-09-30"), "ACTIVE");
});

test("renewal dates before today are expired", () => {
  assert.equal(
    deriveBusinessSubscriptionStatus("2026-09-29", "2026-09-30"),
    "EXPIRED",
  );
});

test("today and the next 30 calendar days are expiring soon", () => {
  assert.equal(
    deriveBusinessSubscriptionStatus("2026-09-30", "2026-09-30"),
    "EXPIRING_SOON",
  );
  assert.equal(
    deriveBusinessSubscriptionStatus("2026-10-30", "2026-09-30"),
    "EXPIRING_SOON",
  );
});

test("dates after the 30-day window remain active", () => {
  assert.equal(
    deriveBusinessSubscriptionStatus("2026-10-31", "2026-09-30"),
    "ACTIVE",
  );
});

test("calendar date validation rejects impossible dates", () => {
  assert.equal(isValidCalendarDate("2024-02-29"), true);
  assert.equal(isValidCalendarDate("2026-02-29"), false);
  assert.equal(isValidCalendarDate("2026-13-01"), false);
});

test("renewal reminders use the selected lead time and default to 30 days", () => {
  assert.equal(getBusinessSubscriptionReminderCutoffDate("2026-09-30"), "2026-10-30");
  assert.equal(DEFAULT_BUSINESS_SUBSCRIPTION_REMINDER_DAYS, 30);
  assert.equal(
    getBusinessSubscriptionReminderCutoffDate("2026-09-30", 7),
    "2026-10-07",
  );
  assert.equal(
    getBusinessSubscriptionReminderCutoffDate("2026-09-30", 60),
    "2026-11-29",
  );
  assert.equal(isBusinessSubscriptionReminderDue(null, "2026-09-30"), false);
  assert.equal(
    isBusinessSubscriptionReminderDue("2026-10-30", "2026-09-30"),
    true,
  );
  assert.equal(isBusinessSubscriptionReminderDue("2026-10-31", "2026-09-30"), false);
  assert.equal(isBusinessSubscriptionReminderDue("2026-09-30", "2026-09-30"), false);
  assert.equal(
    isBusinessSubscriptionReminderDue("2026-10-08", "2026-09-30", 7),
    false,
  );
  assert.equal(
    isBusinessSubscriptionReminderDue("2026-10-07", "2026-09-30", 7),
    true,
  );
  assert.equal(
    isBusinessSubscriptionReminderDue("2026-10-08", "2026-09-30", 14),
    true,
  );
  assert.equal(
    isBusinessSubscriptionReminderDue("2026-10-08", "2026-09-30", 8),
    false,
  );
});