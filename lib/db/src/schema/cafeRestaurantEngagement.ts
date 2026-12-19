import { sql } from "drizzle-orm";
import {
  boolean,
  check,
  index,
  integer,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
} from "drizzle-orm/pg-core";
import { cafeRestaurantProfilesTable } from "./cafeRestaurantProfiles";
import { campaignsTable } from "./campaigns";

export const cafeRestaurantWifiSettingsTable = pgTable(
  "cafe_restaurant_wifi_settings",
  {
    profileId: text("profile_id")
      .primaryKey()
      .references(() => cafeRestaurantProfilesTable.id, { onDelete: "cascade" }),
    enabled: boolean("enabled").notNull().default(false),
    ssid: text("ssid").notNull().default(""),
    networkType: text("network_type").$type<"OPEN" | "SECURED">().notNull().default("SECURED"),
    password: text("password"),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
);

export const cafeRestaurantGameSettingsTable = pgTable(
  "cafe_restaurant_game_settings",
  {
    profileId: text("profile_id")
      .primaryKey()
      .references(() => cafeRestaurantProfilesTable.id, { onDelete: "cascade" }),
    ticTacToeEnabled: boolean("tic_tac_toe_enabled").notNull().default(false),
    memoryMatchEnabled: boolean("memory_match_enabled").notNull().default(false),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
);

export const cafeRestaurantReviewSettingsTable = pgTable(
  "cafe_restaurant_review_settings",
  {
    profileId: text("profile_id")
      .primaryKey()
      .references(() => cafeRestaurantProfilesTable.id, { onDelete: "cascade" }),
    enabled: boolean("enabled").notNull().default(false),
    campaignId: text("campaign_id").references(() => campaignsTable.id, { onDelete: "set null" }),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
);

export const cafeRestaurantReviewSessionsTable = pgTable(
  "cafe_restaurant_review_sessions",
  {
    id: text("id").primaryKey(),
    profileId: text("profile_id")
      .notNull()
      .references(() => cafeRestaurantProfilesTable.id, { onDelete: "cascade" }),
    generationCount: integer("generation_count").notNull().default(0),
    lastReviewText: text("last_review_text"),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    index("cafe_restaurant_review_sessions_profile_idx").on(table.profileId),
    check(
      "cafe_restaurant_review_sessions_generation_count_check",
      sql`${table.generationCount} >= 0 AND ${table.generationCount} <= 3`,
    ),
  ],
);

export const cafeRestaurantReviewKeywordsTable = pgTable(
  "cafe_restaurant_review_keywords",
  {
    id: text("id").primaryKey().default(sql`gen_random_uuid()`),
    profileId: text("profile_id")
      .notNull()
      .references(() => cafeRestaurantProfilesTable.id, { onDelete: "cascade" }),
    category: text("category").$type<"PRODUCT_SERVICE" | "EXPERIENCE">().notNull(),
    label: text("label").notNull(),
    sortOrder: integer("sort_order").notNull().default(0),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index("cafe_restaurant_review_keywords_profile_group_order_idx").on(
      table.profileId,
      table.category,
      table.sortOrder,
    ),
    uniqueIndex("cafe_restaurant_review_keywords_profile_group_label_uidx").on(
      table.profileId,
      table.category,
      sql`lower(${table.label})`,
    ),
  ],
);

export const cafeRestaurantOfferSettingsTable = pgTable(
  "cafe_restaurant_offer_settings",
  {
    profileId: text("profile_id")
      .primaryKey()
      .references(() => cafeRestaurantProfilesTable.id, { onDelete: "cascade" }),
    enabled: boolean("enabled").notNull().default(false),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
);

export const cafeRestaurantOffersTable = pgTable(
  "cafe_restaurant_offers",
  {
    id: text("id").primaryKey().default(sql`gen_random_uuid()`),
    profileId: text("profile_id")
      .notNull()
      .references(() => cafeRestaurantProfilesTable.id, { onDelete: "cascade" }),
    title: text("title").notNull(),
    summary: text("summary").notNull(),
    terms: text("terms").notNull().default(""),
    status: text("status").$type<"DRAFT" | "PUBLISHED" | "PAUSED">().notNull().default("DRAFT"),
    scheduleType: text("schedule_type").$type<"IMMEDIATE" | "SCHEDULED" | "ONGOING">().notNull().default("IMMEDIATE"),
    startsAt: timestamp("starts_at", { withTimezone: true }),
    endsAt: timestamp("ends_at", { withTimezone: true }),
    sortOrder: integer("sort_order").notNull().default(0),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index("cafe_restaurant_offers_profile_order_idx").on(table.profileId, table.sortOrder),
    index("cafe_restaurant_offers_profile_publication_idx").on(
      table.profileId,
      table.status,
      table.startsAt,
      table.endsAt,
    ),
    uniqueIndex("cafe_restaurant_offers_profile_title_uidx").on(
      table.profileId,
      sql`lower(${table.title})`,
    ),
  ],
);
