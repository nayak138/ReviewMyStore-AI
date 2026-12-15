import {
  boolean,
  index,
  integer,
  jsonb,
  pgTable,
  primaryKey,
  text,
  timestamp,
} from "drizzle-orm/pg-core";
import { cafeRestaurantProfilesTable } from "./cafeRestaurantProfiles";

export type CafeAnalyticsEventType =
  | "cafe_open"
  | "feature_open"
  | "menu_item_view"
  | "surprise_result"
  | "wifi_copy"
  | "game_start"
  | "game_complete"
  | "review_draft_generated"
  | "review_draft_copy"
  | "google_review_click"
  | "offer_detail_view";

export type CafeAnalyticsDimensionKey =
  | ""
  | "menu"
  | "surprise_me"
  | "wifi"
  | "games"
  | "google_reviews"
  | "offers"
  | "tic_tac_toe"
  | "memory_match";

export interface CafeAnalyticsEnabledInterval {
  startedAt: string;
  endedAt: string | null;
}

export const cafeRestaurantAnalyticsSettingsTable = pgTable(
  "cafe_restaurant_analytics_settings",
  {
    profileId: text("profile_id")
      .primaryKey()
      .references(() => cafeRestaurantProfilesTable.id, { onDelete: "cascade" }),
    enabled: boolean("enabled").notNull().default(false),
    retentionDays: integer("retention_days").notNull().default(365),
    enabledIntervals: jsonb("enabled_intervals")
      .$type<CafeAnalyticsEnabledInterval[]>()
      .notNull()
      .default([]),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
);

export const cafeRestaurantAnalyticsDailyTable = pgTable(
  "cafe_restaurant_analytics_daily",
  {
    profileId: text("profile_id")
      .notNull()
      .references(() => cafeRestaurantProfilesTable.id, { onDelete: "cascade" }),
    localDate: text("local_date").notNull(),
    eventType: text("event_type").$type<CafeAnalyticsEventType>().notNull(),
    dimensionKey: text("dimension_key")
      .$type<CafeAnalyticsDimensionKey>()
      .notNull()
      .default(""),
    eventCount: integer("event_count").notNull().default(0),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    primaryKey({
      name: "cafe_restaurant_analytics_daily_pk",
      columns: [
        table.profileId,
        table.localDate,
        table.eventType,
        table.dimensionKey,
      ],
    }),
    index("cafe_restaurant_analytics_daily_profile_date_idx").on(
      table.profileId,
      table.localDate,
    ),
    index("cafe_restaurant_analytics_daily_local_date_idx").on(table.localDate),
  ],
);
