import { pgTable, text, timestamp } from "drizzle-orm/pg-core";

/**
 * Durable completion marker for the Cafe Independence data conversion.
 *
 * The release data conversion may run after Publish has already created its
 * target columns. Column presence is not proof that data was backfilled, so
 * the conversion records completion explicitly and atomically with its writes.
 */
export const cafeIndependenceMigrationStateTable = pgTable(
  "cafe_independence_migration_state",
  {
    migrationKey: text("migration_key").primaryKey(),
    completedAt: timestamp("completed_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
);
