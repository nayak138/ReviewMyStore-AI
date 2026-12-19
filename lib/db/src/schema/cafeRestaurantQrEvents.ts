import { index, pgTable, text, timestamp } from "drizzle-orm/pg-core";
import { sql } from "drizzle-orm";
import { organizationsTable } from "./organizations";
import { cafeRestaurantProfilesTable } from "./cafeRestaurantProfiles";

/** Cafe QR scans are kept separate from Campaign scan and advertising data. */
export const cafeRestaurantQrEventsTable = pgTable(
  "cafe_restaurant_qr_events",
  {
    id: text("id").primaryKey().default(sql`gen_random_uuid()`),
    organizationId: text("organization_id")
      .notNull()
      .references(() => organizationsTable.id, { onDelete: "cascade" }),
    profileId: text("profile_id").references(
      () => cafeRestaurantProfilesTable.id,
      { onDelete: "set null" },
    ),
    profileIdSnapshot: text("profile_id_snapshot").notNull(),
    cafeNameSnapshot: text("cafe_name_snapshot").notNull(),
    cafeSlugSnapshot: text("cafe_slug_snapshot").notNull(),
    redirectLinkId: text("redirect_link_id"),
    codeSnapshot: text("code_snapshot").notNull(),
    redirectSuccess: text("redirect_success").notNull().$type<"SUCCESS" | "UNAVAILABLE">(),
    referrer: text("referrer"),
    userAgent: text("user_agent"),
    country: text("country"),
    region: text("region"),
    city: text("city"),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    index("cafe_restaurant_qr_events_org_created_idx").on(
      table.organizationId,
      table.createdAt,
    ),
    index("cafe_restaurant_qr_events_profile_created_idx").on(
      table.profileIdSnapshot,
      table.createdAt,
    ),
  ],
);

export type CafeRestaurantQrEvent =
  typeof cafeRestaurantQrEventsTable.$inferSelect;
