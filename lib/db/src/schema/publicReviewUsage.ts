import { sql } from "drizzle-orm";
import {
  check,
  index,
  integer,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
} from "drizzle-orm/pg-core";
import { organizationsTable } from "./organizations";

export type PublicReviewUsageReservationStatus =
  | "PENDING"
  | "SUCCEEDED"
  | "FAILED";

export const publicReviewUsageAccountsTable = pgTable(
  "public_review_usage_accounts",
  {
    id: text("id").primaryKey().default(sql`gen_random_uuid()`),
    organizationId: text("organization_id")
      .notNull()
      .references(() => organizationsTable.id, { onDelete: "cascade" }),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    index("public_review_usage_accounts_organization_idx").on(
      table.organizationId,
    ),
  ],
);

export const publicReviewUsagePeriodsTable = pgTable(
  "public_review_usage_periods",
  {
    id: text("id").primaryKey().default(sql`gen_random_uuid()`),
    usageAccountId: text("usage_account_id")
      .notNull()
      .references(() => publicReviewUsageAccountsTable.id, {
        onDelete: "no action",
      }),
    organizationId: text("organization_id")
      .notNull()
      .references(() => organizationsTable.id, { onDelete: "cascade" }),
    periodStart: timestamp("period_start", { withTimezone: true }).notNull(),
    periodEnd: timestamp("period_end", { withTimezone: true }).notNull(),
    limit: integer("limit").notNull(),
    used: integer("used").notNull().default(0),
    reserved: integer("reserved").notNull().default(0),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    uniqueIndex("public_review_usage_periods_account_start_idx").on(
      table.usageAccountId,
      table.periodStart,
    ),
    index("public_review_usage_periods_organization_idx").on(
      table.organizationId,
    ),
    check(
      "public_review_usage_periods_counts_check",
      sql`${table.limit} >= 0 AND ${table.used} >= 0 AND ${table.reserved} >= 0 AND ${table.periodEnd} > ${table.periodStart}`,
    ),
  ],
);

export const publicReviewUsageReservationsTable = pgTable(
  "public_review_usage_reservations",
  {
    id: text("id").primaryKey(),
    usageAccountId: text("usage_account_id")
      .notNull()
      .references(() => publicReviewUsageAccountsTable.id, {
        onDelete: "no action",
      }),
    organizationId: text("organization_id")
      .notNull()
      .references(() => organizationsTable.id, { onDelete: "cascade" }),
    periodStart: timestamp("period_start", { withTimezone: true }).notNull(),
    amount: integer("amount").notNull(),
    status: text("status")
      .notNull()
      .default("PENDING")
      .$type<PublicReviewUsageReservationStatus>(),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    index("public_review_usage_reservations_account_idx").on(
      table.usageAccountId,
      table.createdAt,
    ),
    index("public_review_usage_reservations_status_idx").on(table.status),
    index("public_review_usage_reservations_cleanup_idx").on(
      table.status,
      table.updatedAt,
    ),
    check(
      "public_review_usage_reservations_amount_check",
      sql`${table.amount} > 0`,
    ),
    check(
      "public_review_usage_reservations_status_check",
      sql`${table.status} IN ('PENDING', 'SUCCEEDED', 'FAILED')`,
    ),
  ],
);

export type PublicReviewUsageAccount =
  typeof publicReviewUsageAccountsTable.$inferSelect;
export type PublicReviewUsagePeriod =
  typeof publicReviewUsagePeriodsTable.$inferSelect;
export type PublicReviewUsageReservation =
  typeof publicReviewUsageReservationsTable.$inferSelect;
