import { sql } from "drizzle-orm";
import {
  bigint,
  boolean,
  check,
  date,
  foreignKey,
  index,
  integer,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
} from "drizzle-orm/pg-core";
import { cafeRestaurantMenuCategoriesTable, cafeRestaurantMenuItemsTable, cafeRestaurantMenuVariantsTable } from "./cafeRestaurantMenus";
import { cafeRestaurantProfilesTable } from "./cafeRestaurantProfiles";
import { usersTable } from "./users";

export const cafeRestaurantSurpriseMeSettingsTable = pgTable(
  "cafe_restaurant_surprise_me_settings",
  {
    profileId: text("profile_id")
      .primaryKey()
      .references(() => cafeRestaurantProfilesTable.id, { onDelete: "cascade" }),
    enabled: boolean("enabled").notNull().default(false),
    customPreferencesEnabled: boolean("custom_preferences_enabled")
      .notNull()
      .default(true),
    quickRequests: text("quick_requests")
      .array()
      .notNull()
      .default(
        sql`ARRAY['No rice','Two mocktails','Light / less spicy','Dessert for everyone','More starters, fewer mains','No mushrooms','Prefer North Indian']::text[]`,
      ),
    minPartySize: integer("min_party_size").notNull().default(1),
    maxPartySize: integer("max_party_size").notNull().default(12),
    minBudgetPaise: integer("min_budget_paise").notNull().default(10_000),
    maxBudgetPaise: integer("max_budget_paise").notNull().default(1_000_000),
    allowedDiets: text("allowed_diets")
      .array()
      .notNull()
      .default(sql`ARRAY['VEG','NON_VEG','BOTH']::text[]`),
    mealStyles: text("meal_styles")
      .array()
      .notNull()
      .default(sql`ARRAY['FULL_MEAL','SNACKS','BEVERAGES','ANYTHING']::text[]`),
    excludedCategoryIds: text("excluded_category_ids")
      .array()
      .notNull()
      .default(sql`'{}'::text[]`),
    excludedItemIds: text("excluded_item_ids")
      .array()
      .notNull()
      .default(sql`'{}'::text[]`),
    prioritizeChefSpecials: boolean("prioritize_chef_specials")
      .notNull()
      .default(true),
    preferCategoryDiversity: boolean("prefer_category_diversity")
      .notNull()
      .default(true),
    taxInclusiveConfirmed: boolean("tax_inclusive_confirmed")
      .notNull()
      .default(false),
    version: integer("version").notNull().default(1),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow()
      .$onUpdate(() => new Date()),
  },
  (table) => [
    check(
      "cafe_surprise_me_settings_party_bounds_check",
      sql`${table.minPartySize} >= 1 AND ${table.maxPartySize} <= 12 AND ${table.minPartySize} <= ${table.maxPartySize}`,
    ),
    check(
      "cafe_surprise_me_settings_budget_bounds_check",
      sql`${table.minBudgetPaise} > 0 AND ${table.maxBudgetPaise} >= ${table.minBudgetPaise}`,
    ),
  ],
);

export const cafeRestaurantSurpriseMeCategoryMetadataTable = pgTable(
  "cafe_restaurant_surprise_me_category_metadata",
  {
    profileId: text("profile_id").notNull(),
    categoryId: text("category_id").notNull(),
    sourceFingerprint: text("source_fingerprint").notNull(),
    cuisineTags: text("cuisine_tags").array().notNull().default(sql`'{}'::text[]`),
    course: text("course"),
    updatedByUserId: text("updated_by_user_id").references(() => usersTable.id, {
      onDelete: "set null",
    }),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow()
      .$onUpdate(() => new Date()),
  },
  (table) => [
    foreignKey({
      name: "cafe_surprise_me_category_metadata_profile_fk",
      columns: [table.profileId],
      foreignColumns: [cafeRestaurantProfilesTable.id],
    }).onDelete("cascade"),
    foreignKey({
      name: "cafe_surprise_me_category_metadata_category_fk",
      columns: [table.profileId, table.categoryId],
      foreignColumns: [
        cafeRestaurantMenuCategoriesTable.profileId,
        cafeRestaurantMenuCategoriesTable.id,
      ],
    }).onDelete("cascade"),
    uniqueIndex("cafe_surprise_me_category_metadata_profile_category_uidx").on(
      table.profileId,
      table.categoryId,
    ),
  ],
);

export const cafeRestaurantSurpriseMeItemMetadataTable = pgTable(
  "cafe_restaurant_surprise_me_item_metadata",
  {
    id: text("id").primaryKey().default(sql`gen_random_uuid()`),
    profileId: text("profile_id").notNull(),
    itemId: text("item_id").notNull(),
    variantId: text("variant_id"),
    sourceFingerprint: text("source_fingerprint").notNull(),
    servesPeople: integer("serves_people"),
    servingNote: text("serving_note"),
    ingredientListComplete: boolean("ingredient_list_complete")
      .notNull()
      .default(false),
    verifiedIngredients: text("verified_ingredients")
      .array()
      .notNull()
      .default(sql`'{}'::text[]`),
    verifiedAllergenAbsence: text("verified_allergen_absence")
      .array()
      .notNull()
      .default(sql`'{}'::text[]`),
    verifiedByUserId: text("verified_by_user_id").references(() => usersTable.id, {
      onDelete: "set null",
    }),
    verifiedAt: timestamp("verified_at", { withTimezone: true }),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow()
      .$onUpdate(() => new Date()),
  },
  (table) => [
    foreignKey({
      name: "cafe_surprise_me_item_metadata_profile_item_fk",
      columns: [table.profileId, table.itemId],
      foreignColumns: [
        cafeRestaurantMenuItemsTable.profileId,
        cafeRestaurantMenuItemsTable.id,
      ],
    }).onDelete("cascade"),
    foreignKey({
      name: "cafe_surprise_me_item_metadata_variant_fk",
      columns: [table.variantId],
      foreignColumns: [cafeRestaurantMenuVariantsTable.id],
    }).onDelete("cascade"),
    check(
      "cafe_surprise_me_item_metadata_serves_check",
      sql`${table.servesPeople} IS NULL OR ${table.servesPeople} BETWEEN 1 AND 50`,
    ),
    uniqueIndex("cafe_surprise_me_item_metadata_item_variant_uidx").on(
      table.profileId,
      table.itemId,
      table.variantId,
    ),
    uniqueIndex("cafe_surprise_me_item_metadata_item_only_uidx")
      .on(table.profileId, table.itemId)
      .where(sql`${table.variantId} IS NULL`),
    index("cafe_surprise_me_item_metadata_profile_item_idx").on(
      table.profileId,
      table.itemId,
    ),
  ],
);

export const cafeRestaurantSurpriseMeUsagePeriodsTable = pgTable(
  "cafe_restaurant_surprise_me_usage_periods",
  {
    scopeKey: text("scope_key").primaryKey(),
    scope: text("scope").notNull().$type<"TENANT" | "PLATFORM">(),
    profileId: text("profile_id"),
    periodDay: date("period_day", { mode: "string" }).notNull(),
    recommendationCount: integer("recommendation_count").notNull().default(0),
    reservedNanoUsd: bigint("reserved_nano_usd", { mode: "number" })
      .notNull()
      .default(0),
    usedNanoUsd: bigint("used_nano_usd", { mode: "number" })
      .notNull()
      .default(0),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow()
      .$onUpdate(() => new Date()),
  },
  (table) => [
    check(
      "cafe_surprise_me_usage_periods_scope_check",
      sql`(${table.scope} = 'TENANT' AND ${table.profileId} IS NOT NULL) OR (${table.scope} = 'PLATFORM' AND ${table.profileId} IS NULL)`,
    ),
    check(
      "cafe_surprise_me_usage_periods_nonnegative_check",
      sql`${table.recommendationCount} >= 0 AND ${table.reservedNanoUsd} >= 0 AND ${table.usedNanoUsd} >= 0`,
    ),
    index("cafe_surprise_me_usage_periods_profile_day_idx").on(
      table.profileId,
      table.periodDay,
    ),
  ],
);

export const cafeRestaurantSurpriseMeReservationsTable = pgTable(
  "cafe_restaurant_surprise_me_reservations",
  {
    id: text("id").primaryKey(),
    profileId: text("profile_id").notNull(),
    periodDay: date("period_day", { mode: "string" }).notNull(),
    tenantScopeKey: text("tenant_scope_key").notNull(),
    platformScopeKey: text("platform_scope_key").notNull(),
    status: text("status")
      .notNull()
      .default("PENDING")
      .$type<"PENDING" | "SUCCEEDED" | "FAILED" | "UNCERTAIN">(),
    reservedNanoUsd: bigint("reserved_nano_usd", { mode: "number" }).notNull(),
    actualNanoUsd: bigint("actual_nano_usd", { mode: "number" }),
    modelsUsed: text("models_used").array().notNull().default(sql`'{}'::text[]`),
    inputTokens: integer("input_tokens").notNull().default(0),
    outputTokens: integer("output_tokens").notNull().default(0),
    latencyMs: integer("latency_ms"),
    failureCode: text("failure_code"),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow()
      .$onUpdate(() => new Date()),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
  },
  (table) => [
    index("cafe_surprise_me_reservations_profile_day_idx").on(
      table.profileId,
      table.periodDay,
    ),
    index("cafe_surprise_me_reservations_status_created_idx").on(
      table.status,
      table.createdAt,
    ),
    index("cafe_surprise_me_reservations_expires_idx").on(table.expiresAt),
  ],
);
