import { sql } from "drizzle-orm";
import {
  index,
  jsonb,
  pgEnum,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
} from "drizzle-orm/pg-core";
import { z } from "zod/v4";
import { createInsertSchema } from "drizzle-zod";
import { businessesTable } from "./businesses";
import { organizationsTable } from "./organizations";

export const cafeProfileStatusEnum = pgEnum("cafe_profile_status", [
  "DRAFT",
  "PUBLISHED",
]);

export const cafeFeatureKeys = [
  "menu",
  "surpriseMe",
  "wifi",
  "games",
  "googleReviews",
  "offers",
] as const;

export type CafeFeatures = Record<(typeof cafeFeatureKeys)[number], boolean>;

export const defaultCafeFeatures: CafeFeatures = {
  menu: true,
  surpriseMe: true,
  wifi: true,
  games: true,
  googleReviews: true,
  offers: true,
};

export const cafeRestaurantProfilesTable = pgTable(
  "cafe_restaurant_profiles",
  {
    id: text("id").primaryKey().default(sql`gen_random_uuid()`),
    organizationId: text("organization_id")
      .notNull()
      .references(() => organizationsTable.id, { onDelete: "cascade" }),
    businessId: text("business_id")
      .notNull()
      .references(() => businessesTable.id, { onDelete: "cascade" }),
    slug: text("slug").notNull(),
    displayName: text("display_name").notNull(),
    description: text("description"),
    brandColor: text("brand_color"),
    guestTheme: jsonb("guest_theme").$type<{ secondary: string; accent: string; background: string; coverPosition?: number }>(),
    welcomeMessage: text("welcome_message"),
    logoObjectPath: text("logo_object_path"),
    coverObjectPath: text("cover_object_path"),
    xUrl: text("x_url"),
    youtubeUrl: text("youtube_url"),
    features: jsonb("features").$type<CafeFeatures>().notNull().default(defaultCafeFeatures),
    status: cafeProfileStatusEnum("status").notNull().default("DRAFT"),
    publishedSnapshot: jsonb("published_snapshot").$type<Record<string, unknown>>(),
    publishedAt: timestamp("published_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow()
      .$onUpdate(() => new Date()),
  },
  (table) => [
    uniqueIndex("cafe_restaurant_profiles_slug_uidx").on(table.slug),
    uniqueIndex("cafe_restaurant_profiles_business_uidx").on(table.businessId),
    index("cafe_restaurant_profiles_organization_idx").on(table.organizationId),
  ],
);

export const insertCafeRestaurantProfileSchema = createInsertSchema(
  cafeRestaurantProfilesTable,
).omit({
  id: true,
  createdAt: true,
  updatedAt: true,
  publishedSnapshot: true,
  publishedAt: true,
});

export type InsertCafeRestaurantProfile = z.infer<
  typeof insertCafeRestaurantProfileSchema
>;
export type CafeRestaurantProfile =
  typeof cafeRestaurantProfilesTable.$inferSelect;
