import { sql } from "drizzle-orm";
import {
  date,
  index,
  integer,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
} from "drizzle-orm/pg-core";
import { businessesTable } from "./businesses";
import { notificationDeliveryStatusEnum } from "./notificationDelivery";
import { usersTable } from "./users";

/** Idempotency and retry state for owner renewal reminder emails. */
export const businessSubscriptionRemindersTable = pgTable(
  "business_subscription_reminders",
  {
    id: text("id")
      .primaryKey()
      .default(sql`gen_random_uuid()`),
    businessId: text("business_id")
      .notNull()
      .references(() => businessesTable.id, { onDelete: "cascade" }),
    userId: text("user_id")
      .notNull()
      .references(() => usersTable.id, { onDelete: "cascade" }),
    renewalDate: date("renewal_date", { mode: "string" }).notNull(),
    status: notificationDeliveryStatusEnum("status")
      .notNull()
      .default("PENDING"),
    attemptCount: integer("attempt_count").notNull().default(1),
    lastAttemptAt: timestamp("last_attempt_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    sentAt: timestamp("sent_at", { withTimezone: true }),
    deliveryError: text("delivery_error"),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    uniqueIndex("business_subscription_reminders_business_user_renewal_idx").on(
      table.businessId,
      table.userId,
      table.renewalDate,
    ),
    index("business_subscription_reminders_status_idx").on(table.status),
  ],
);

export type BusinessSubscriptionReminder =
  typeof businessSubscriptionRemindersTable.$inferSelect;