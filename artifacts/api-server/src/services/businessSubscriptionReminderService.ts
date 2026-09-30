import {
  and,
  eq,
  gt,
  isNotNull,
  isNull,
  lte,
  sql,
} from "drizzle-orm";
import {
  businessSubscriptionRemindersTable,
  businessesTable,
  db,
  usersTable,
} from "@workspace/db";
import {
  BUSINESS_SUBSCRIPTION_REMINDER_DAY_OPTIONS,
  isBusinessSubscriptionReminderDue,
} from "./businessSubscription";
import { sendBusinessSubscriptionRenewalReminder } from "./notificationService";

export interface BusinessSubscriptionReminderRunResult {
  businessCount: number;
  recipientCount: number;
  claimedCount: number;
  sentCount: number;
  failedCount: number;
  alreadyHandledCount: number;
}

async function claimReminder(input: {
  businessId: string;
  userId: string;
  renewalDate: string;
  now: Date;
}): Promise<string | null> {
  const reminders = businessSubscriptionRemindersTable;
  const uniqueTarget = [
    reminders.businessId,
    reminders.userId,
    reminders.renewalDate,
  ];
  const [inserted] = await db
    .insert(reminders)
    .values({
      businessId: input.businessId,
      userId: input.userId,
      renewalDate: input.renewalDate,
      status: "PENDING",
      attemptCount: 1,
      lastAttemptAt: input.now,
      updatedAt: input.now,
    })
    .onConflictDoNothing({ target: uniqueTarget })
    .returning({ id: reminders.id });

  if (inserted) return inserted.id;

  // Failed attempts can be retried by a later run. The conditional update is
  // atomic, so concurrent API instances cannot claim the same failed delivery.
  const [retried] = await db
    .update(reminders)
    .set({
      status: "PENDING",
      attemptCount: sql`${reminders.attemptCount} + 1`,
      lastAttemptAt: input.now,
      deliveryError: null,
      updatedAt: input.now,
    })
    .where(
      and(
        eq(reminders.businessId, input.businessId),
        eq(reminders.userId, input.userId),
        eq(reminders.renewalDate, input.renewalDate),
        eq(reminders.status, "FAILED"),
      ),
    )
    .returning({ id: reminders.id });
  return retried?.id ?? null;
}

/**
 * Send one renewal email to every active owner when the renewal date is within
 * that business's configured reminder window. Delivery rows are keyed by
 * business, owner, and renewal date, so repeated or concurrent job runs cannot
 * resend successful emails.
 */
export async function processBusinessSubscriptionRenewalReminders(
  now = new Date(),
): Promise<BusinessSubscriptionReminderRunResult> {
  const today = now.toISOString().slice(0, 10);
  const maximumReminderDays =
    BUSINESS_SUBSCRIPTION_REMINDER_DAY_OPTIONS[
      BUSINESS_SUBSCRIPTION_REMINDER_DAY_OPTIONS.length - 1
    ];
  const maximumReminderCutoffDate = new Date(`${today}T00:00:00.000Z`);
  maximumReminderCutoffDate.setUTCDate(
    maximumReminderCutoffDate.getUTCDate() + maximumReminderDays,
  );
  const maximumReminderDate = maximumReminderCutoffDate
    .toISOString()
    .slice(0, 10);
  const rows = await db
    .select({
      businessId: businessesTable.id,
      businessName: businessesTable.name,
      renewalDate: businessesTable.renewalDate,
      renewalReminderDays: businessesTable.renewalReminderDays,
      userId: usersTable.id,
      email: usersTable.email,
    })
    .from(businessesTable)
    .innerJoin(
      usersTable,
      and(
        eq(usersTable.organizationId, businessesTable.organizationId),
        eq(usersTable.role, "OWNER"),
        eq(usersTable.status, "ACTIVE"),
      ),
    )
    .where(
      and(
        isNotNull(businessesTable.renewalDate),
        gt(businessesTable.renewalDate, today),
        lte(businessesTable.renewalDate, maximumReminderDate),
        isNull(businessesTable.archivedAt),
        isNull(businessesTable.deletedAt),
      ),
    );
  const dueRows = rows.filter((row) =>
    isBusinessSubscriptionReminderDue(
      row.renewalDate,
      today,
      row.renewalReminderDays,
    ),
  );

  const result: BusinessSubscriptionReminderRunResult = {
    businessCount: new Set(dueRows.map((row) => row.businessId)).size,
    recipientCount: dueRows.length,
    claimedCount: 0,
    sentCount: 0,
    failedCount: 0,
    alreadyHandledCount: 0,
  };

  for (const row of dueRows) {
    if (!row.renewalDate || !row.email.trim()) continue;

    const reminderId = await claimReminder({
      businessId: row.businessId,
      userId: row.userId,
      renewalDate: row.renewalDate,
      now,
    });
    if (!reminderId) {
      result.alreadyHandledCount += 1;
      continue;
    }
    result.claimedCount += 1;

    const delivery = await sendBusinessSubscriptionRenewalReminder({
      to: row.email,
      businessName: row.businessName,
      renewalDate: row.renewalDate,
    });
    const sent = delivery.status === "SENT";
    await db
      .update(businessSubscriptionRemindersTable)
      .set({
        status: sent ? "SENT" : "FAILED",
        sentAt: sent ? now : null,
        deliveryError: delivery.error ?? null,
        updatedAt: now,
      })
      .where(eq(businessSubscriptionRemindersTable.id, reminderId));

    if (sent) result.sentCount += 1;
    else result.failedCount += 1;
  }

  return result;
}