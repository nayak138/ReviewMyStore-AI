import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, before, test } from "node:test";
import { eq } from "drizzle-orm";
import { clerkClient } from "@clerk/express";
import {
  businessSubscriptionRemindersTable,
  businessesTable,
  db,
  organizationsTable,
  pool,
  usersTable,
} from "@workspace/db";
import { processBusinessSubscriptionRenewalReminders } from "./businessSubscriptionReminderService";

type CreateEmail = typeof clerkClient.emails.create;
type EmailPayload = Parameters<CreateEmail>[0];

const originalCreateEmail = clerkClient.emails.create.bind(clerkClient.emails);
const submittedEmails: EmailPayload[] = [];
const runId = randomUUID().slice(0, 8);
let organizationId: string;
let dueBusinessId: string;
let failOwnerB = true;

before(async () => {
  clerkClient.emails.create = (async (payload: EmailPayload) => {
    submittedEmails.push(payload);
    if (payload.to.address === `owner-b-${runId}@example.com` && failOwnerB) {
      throw new Error("Temporary Clerk rejection");
    }
    return {} as Awaited<ReturnType<CreateEmail>>;
  }) as CreateEmail;

  const [organization] = await db
    .insert(organizationsTable)
    .values({
      name: `Subscription reminder test ${runId}`,
      slug: `subscription-reminder-test-${runId}`,
    })
    .returning();
  organizationId = organization.id;

  await db.insert(usersTable).values([
    {
      organizationId,
      clerkUserId: `sub_reminder_a_${runId}`,
      name: "Owner A",
      email: `owner-a-${runId}@example.com`,
      role: "OWNER",
      status: "ACTIVE",
      productUpdatesEnabled: true,
      releaseAnnouncementsEnabled: true,
    },
    {
      organizationId,
      clerkUserId: `sub_reminder_b_${runId}`,
      name: "Owner B",
      email: `owner-b-${runId}@example.com`,
      role: "OWNER",
      status: "ACTIVE",
      productUpdatesEnabled: false,
      releaseAnnouncementsEnabled: false,
    },
    {
      organizationId,
      clerkUserId: `sub_reminder_inactive_${runId}`,
      name: "Inactive Owner",
      email: `inactive-owner-${runId}@example.com`,
      role: "OWNER",
      status: "SUSPENDED",
    },
  ]);

  const [dueBusiness] = await db
    .insert(businessesTable)
    .values({
      organizationId,
      name: "Northstar & Sons",
      category: "Retail",
      slug: `subscription-reminder-due-${runId}`,
      renewalDate: "2026-10-20",
      renewalReminderDays: 14,
    })
    .returning({ id: businessesTable.id });
  dueBusinessId = dueBusiness.id;

  await db.insert(businessesTable).values([
    {
      organizationId,
      name: "No renewal date",
      category: "Retail",
      slug: `subscription-reminder-no-date-${runId}`,
      renewalDate: null,
    },
    {
      organizationId,
      name: "Outside the reminder window",
      category: "Retail",
      slug: `subscription-reminder-outside-${runId}`,
      renewalDate: "2026-10-31",
    },
    {
      organizationId,
      name: "Renewing today",
      category: "Retail",
      slug: `subscription-reminder-today-${runId}`,
      renewalDate: "2026-09-30",
    },
  ]);
});

after(async () => {
  clerkClient.emails.create = originalCreateEmail;
  if (organizationId) {
    await db
      .delete(organizationsTable)
      .where(eq(organizationsTable.id, organizationId));
  }
  await pool.end();
});

test("reminders go to active owners once per renewal date and retry only failed delivery", async () => {
  const now = new Date("2026-09-30T12:00:00.000Z");
  const outsideConfiguredWindow =
    await processBusinessSubscriptionRenewalReminders(now);

  assert.deepEqual(outsideConfiguredWindow, {
    businessCount: 0,
    recipientCount: 0,
    claimedCount: 0,
    sentCount: 0,
    failedCount: 0,
    alreadyHandledCount: 0,
  });
  assert.equal(submittedEmails.length, 0);

  await db
    .update(businessesTable)
    .set({ renewalDate: "2026-10-10" })
    .where(eq(businessesTable.id, dueBusinessId));
  const firstRun = await processBusinessSubscriptionRenewalReminders(now);

  assert.deepEqual(firstRun, {
    businessCount: 1,
    recipientCount: 2,
    claimedCount: 2,
    sentCount: 1,
    failedCount: 1,
    alreadyHandledCount: 0,
  });
  assert.deepEqual(
    submittedEmails.map((email) => email.to.address).sort(),
    [
      `owner-a-${runId}@example.com`,
      `owner-b-${runId}@example.com`,
    ].sort(),
  );
  assert.ok(submittedEmails.every((email) => email.subject?.includes("renewal")));
  assert.ok(
    submittedEmails.every((email) => email.html?.includes("Northstar &amp; Sons")),
  );
  assert.ok(
    !submittedEmails.some((email) =>
      email.to.address?.startsWith("inactive-owner-"),
    ),
  );

  // Product and release emails are optional; this required account-service
  // reminder still reaches the owner who opted out of both.
  failOwnerB = false;
  const retryRun = await processBusinessSubscriptionRenewalReminders(now);
  assert.deepEqual(retryRun, {
    businessCount: 1,
    recipientCount: 2,
    claimedCount: 1,
    sentCount: 1,
    failedCount: 0,
    alreadyHandledCount: 1,
  });
  assert.equal(
    submittedEmails.filter(
      (email) => email.to.address === `owner-a-${runId}@example.com`,
    ).length,
    1,
  );
  assert.equal(
    submittedEmails.filter(
      (email) => email.to.address === `owner-b-${runId}@example.com`,
    ).length,
    2,
  );

  const duplicateRun = await processBusinessSubscriptionRenewalReminders(now);
  assert.equal(duplicateRun.claimedCount, 0);
  assert.equal(duplicateRun.alreadyHandledCount, 2);

  const persisted = await db
    .select({
      status: businessSubscriptionRemindersTable.status,
      attemptCount: businessSubscriptionRemindersTable.attemptCount,
      sentAt: businessSubscriptionRemindersTable.sentAt,
    })
    .from(businessSubscriptionRemindersTable)
    .where(eq(businessSubscriptionRemindersTable.businessId, dueBusinessId));
  assert.equal(persisted.length, 2);
  assert.ok(persisted.every((reminder) => reminder.status === "SENT"));
  assert.ok(persisted.every((reminder) => reminder.sentAt instanceof Date));
  assert.deepEqual(
    persisted.map((reminder) => reminder.attemptCount).sort(),
    [1, 2],
  );
});