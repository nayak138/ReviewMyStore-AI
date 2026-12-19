import { sql } from "drizzle-orm";
import {
  index,
  jsonb,
  pgEnum,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
  doublePrecision,
  integer,
  check,
  foreignKey,
} from "drizzle-orm/pg-core";
import { z } from "zod/v4";
import { createInsertSchema } from "drizzle-zod";
import { businessesTable } from "./businesses";
import { organizationsTable } from "./organizations";
import { publicReviewUsageAccountsTable } from "./publicReviewUsage";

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
    businessId: text("business_id"),
    publicReviewUsageAccountId: text("public_review_usage_account_id").references(
      () => publicReviewUsageAccountsTable.id,
      { onDelete: "set null" },
    ),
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
    address: text("address"),
    phone: text("phone"),
    website: text("website"),
    instagramUrl: text("instagram_url"),
    facebookUrl: text("facebook_url"),
    whatsappNumber: text("whatsapp_number"),
    latitude: doublePrecision("latitude"),
    longitude: doublePrecision("longitude"),
    placeImageUrl: text("place_image_url"),
    defaultLanguage: text("default_language").notNull().default("en"),
    googlePlaceId: text("google_place_id"),
    publishedGooglePlaceId: text("published_google_place_id"),
    googlePlaceIdSource: text("google_place_id_source")
      .notNull()
      .default("LEGACY_UNKNOWN"),
    googleRating: doublePrecision("google_rating"),
    googleReviewCount: integer("google_review_count"),
    googleMetricsSource: text("google_metrics_source")
      .notNull()
      .default("LEGACY_UNVERIFIED"),
    googleDataObservedAt: timestamp("google_data_observed_at", {
      withTimezone: true,
    }),
    googlePlaceVerifiedAt: timestamp("google_place_verified_at", {
      withTimezone: true,
    }),
    disabledAt: timestamp("disabled_at", { withTimezone: true }),
    operatingHours: jsonb("operating_hours").$type<
      Array<{
        day: "MONDAY" | "TUESDAY" | "WEDNESDAY" | "THURSDAY" | "FRIDAY" | "SATURDAY" | "SUNDAY";
        closed: boolean;
        opensAt: string | null;
        closesAt: string | null;
      }> | null
    >(),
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
    foreignKey({
      name: "cafe_restaurant_profiles_business_id_fkey",
      columns: [table.businessId],
      foreignColumns: [businessesTable.id],
    }).onDelete("set null"),
    uniqueIndex("cafe_restaurant_profiles_slug_uidx").on(table.slug),
    uniqueIndex("cafe_restaurant_profiles_business_uidx")
      .on(table.businessId)
      .where(sql`${table.businessId} IS NOT NULL`),
    index("cafe_restaurant_profiles_organization_idx").on(table.organizationId),
    check(
      "cafe_restaurant_profiles_google_rating_check",
      sql`${table.googleRating} IS NULL OR (${table.googleRating} >= 1 AND ${table.googleRating} <= 5)`,
    ),
    check(
      "cafe_restaurant_profiles_google_review_count_check",
      sql`${table.googleReviewCount} IS NULL OR ${table.googleReviewCount} >= 0`,
    ),
    check(
      "cafe_restaurant_profiles_google_place_id_source_check",
      sql`${table.googlePlaceIdSource} IN ('MANUAL', 'GOOGLE_PLACES_RESPONSE', 'LEGACY_UNKNOWN')`,
    ),
    check(
      "cafe_restaurant_profiles_google_metrics_source_check",
      sql`${table.googleMetricsSource} IN ('GOOGLE_PLACES_RESPONSE', 'LEGACY_UNVERIFIED')`,
    ),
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
