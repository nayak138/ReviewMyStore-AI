import { sql } from "drizzle-orm";
import {
  boolean,
  check,
  foreignKey,
  index,
  integer,
  jsonb,
  pgEnum,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
} from "drizzle-orm/pg-core";
import { createInsertSchema } from "drizzle-zod";
import { z } from "zod/v4";
import { cafeRestaurantProfilesTable } from "./cafeRestaurantProfiles";
import { usersTable } from "./users";

export const cafeMenuDietEnum = pgEnum("cafe_menu_diet", [
  "VEG",
  "NON_VEG",
  "VEGAN",
  "EGGETARIAN",
]);

export const cafeMenuCourseEnum = pgEnum("cafe_menu_course", [
  "STARTER",
  "MAIN",
  "SIDE",
  "BEVERAGE",
  "DESSERT",
]);

export type CafeMenuVariantSnapshot = {
  id: string;
  label: string;
  pricePaise: number;
  sortOrder: number;
  servesPeopleMin: number | null;
  servesPeopleMax: number | null;
  servingNote: string | null;
};

export type CafeMenuItemSnapshot = {
  id: string;
  categoryId: string;
  name: string;
  description: string | null;
  diet: "VEG" | "NON_VEG" | "VEGAN" | "EGGETARIAN" | null;
  courseRole: "STARTER" | "MAIN" | "SIDE" | "BEVERAGE" | "DESSERT" | null;
  dietConfirmed: boolean;
  allergens: string[];
  portionLabel: string | null;
  customBadge?: string | null;
  servesPeopleMin: number | null;
  servesPeopleMax: number | null;
  servingNote: string | null;
  badge: string | null;
  available: boolean;
  sortOrder: number;
  imageObjectPath: string | null;
  variants: CafeMenuVariantSnapshot[];
};

export type CafeMenuCategorySnapshot = {
  id: string;
  name: string;
  sortOrder: number;
  items: CafeMenuItemSnapshot[];
};

export type CafeChefSpecialSnapshot = {
  id: string;
  description: string | null;
  startsAt: string;
  endsAt: string;
  timeZone: string;
  enabled: boolean;
  items: Array<{
    itemId: string;
    specialPricePaise: number | null;
    sortOrder: number;
  }>;
};

export type CafePublishedMenuSnapshot = {
  timeZone: string;
  categories: CafeMenuCategorySnapshot[];
  chefSpecials: CafeChefSpecialSnapshot[];
};

export const cafeRestaurantMenuRevisionsTable = pgTable(
  "cafe_restaurant_menu_revisions",
  {
    id: text("id").primaryKey().default(sql`gen_random_uuid()`),
    profileId: text("profile_id")
      .notNull()
      .references(() => cafeRestaurantProfilesTable.id, { onDelete: "cascade" }),
    revision: integer("revision").notNull(),
    snapshot: jsonb("snapshot")
      .$type<CafePublishedMenuSnapshot>()
      .notNull(),
    publishedByUserId: text("published_by_user_id").references(
      () => usersTable.id,
      { onDelete: "set null" },
    ),
    publishedAt: timestamp("published_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    uniqueIndex("cafe_restaurant_menu_revisions_profile_revision_uidx").on(
      table.profileId,
      table.revision,
    ),
    index("cafe_restaurant_menu_revisions_profile_published_idx").on(
      table.profileId,
      table.publishedAt,
    ),
  ],
);

export const cafeRestaurantMenuRevisionAssetsTable = pgTable(
  "cafe_restaurant_menu_revision_assets",
  {
    id: text("id").primaryKey().default(sql`gen_random_uuid()`),
    revisionId: text("revision_id")
      .notNull()
      .references(() => cafeRestaurantMenuRevisionsTable.id, {
        onDelete: "cascade",
      }),
    objectPath: text("object_path").notNull(),
  },
  (table) => [
    uniqueIndex("cafe_restaurant_menu_revision_assets_revision_path_uidx").on(
      table.revisionId,
      table.objectPath,
    ),
    index("cafe_restaurant_menu_revision_assets_object_path_idx").on(
      table.objectPath,
    ),
  ],
);

export const cafeRestaurantMenuSettingsTable = pgTable(
  "cafe_restaurant_menu_settings",
  {
    profileId: text("profile_id")
      .primaryKey()
      .references(() => cafeRestaurantProfilesTable.id, { onDelete: "cascade" }),
    timeZone: text("time_zone").notNull().default("Asia/Kolkata"),
    publishedRevisionId: text("published_revision_id").references(
      () => cafeRestaurantMenuRevisionsTable.id,
      { onDelete: "set null" },
    ),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow()
      .$onUpdate(() => new Date()),
  },
);

export const cafeRestaurantMenuCategoriesTable = pgTable(
  "cafe_restaurant_menu_categories",
  {
    id: text("id").primaryKey().default(sql`gen_random_uuid()`),
    profileId: text("profile_id")
      .notNull()
      .references(() => cafeRestaurantProfilesTable.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    sortOrder: integer("sort_order").notNull().default(0),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow()
      .$onUpdate(() => new Date()),
  },
  (table) => [
    uniqueIndex("cafe_restaurant_menu_categories_profile_id_uidx").on(
      table.profileId,
      table.id,
    ),
    index("cafe_restaurant_menu_categories_profile_sort_idx").on(
      table.profileId,
      table.sortOrder,
    ),
  ],
);

export const cafeRestaurantMenuItemsTable = pgTable(
  "cafe_restaurant_menu_items",
  {
    id: text("id").primaryKey().default(sql`gen_random_uuid()`),
    profileId: text("profile_id")
      .notNull()
      .references(() => cafeRestaurantProfilesTable.id, { onDelete: "cascade" }),
    categoryId: text("category_id")
      .notNull()
      .references(() => cafeRestaurantMenuCategoriesTable.id, {
        onDelete: "restrict",
      }),
    name: text("name").notNull(),
    description: text("description"),
    diet: cafeMenuDietEnum("diet"),
    dietVerifiedByUserId: text("diet_verified_by_user_id").references(
      () => usersTable.id,
      { onDelete: "set null" },
    ),
    dietVerifiedAt: timestamp("diet_verified_at", { withTimezone: true }),
    courseRole: cafeMenuCourseEnum("course_role"),
    courseRoleVerifiedByUserId: text("course_role_verified_by_user_id").references(
      () => usersTable.id,
      { onDelete: "set null" },
    ),
    courseRoleVerifiedAt: timestamp("course_role_verified_at", {
      withTimezone: true,
    }),
    allergens: text("allergens").array().notNull().default(sql`'{}'::text[]`),
    portionLabel: text("portion_label"),
    customBadge: text("custom_badge"),
    servesPeopleMin: integer("serves_people_min"),
    servesPeopleMax: integer("serves_people_max"),
    servingNote: text("serving_note"),
    servingSourceFingerprint: text("serving_source_fingerprint"),
    servingVerifiedByUserId: text("serving_verified_by_user_id").references(
      () => usersTable.id,
      { onDelete: "set null" },
    ),
    servingVerifiedAt: timestamp("serving_verified_at", {
      withTimezone: true,
    }),
    badge: text("badge"),
    available: boolean("available").notNull().default(true),
    sortOrder: integer("sort_order").notNull().default(0),
    imageObjectPath: text("image_object_path"),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow()
      .$onUpdate(() => new Date()),
  },
  (table) => [
    check(
      "cafe_restaurant_menu_items_serves_range_check",
      sql`(${table.servesPeopleMin} IS NULL AND ${table.servesPeopleMax} IS NULL) OR (${table.servesPeopleMin} IS NOT NULL AND ${table.servesPeopleMax} IS NOT NULL AND ${table.servesPeopleMin} BETWEEN 1 AND 50 AND ${table.servesPeopleMax} BETWEEN ${table.servesPeopleMin} AND 50)`,
    ),
    index("cafe_restaurant_menu_items_profile_category_sort_idx").on(
      table.profileId,
      table.categoryId,
      table.sortOrder,
    ),
    uniqueIndex("cafe_restaurant_menu_items_profile_id_uidx").on(
      table.profileId,
      table.id,
    ),
    foreignKey({
      name: "cafe_restaurant_menu_items_profile_category_fk",
      columns: [table.profileId, table.categoryId],
      foreignColumns: [
        cafeRestaurantMenuCategoriesTable.profileId,
        cafeRestaurantMenuCategoriesTable.id,
      ],
    }).onDelete("restrict"),
    index("cafe_restaurant_menu_items_profile_available_idx").on(
      table.profileId,
      table.available,
    ),
  ],
);

export const cafeRestaurantMenuVariantsTable = pgTable(
  "cafe_restaurant_menu_variants",
  {
    id: text("id").primaryKey().default(sql`gen_random_uuid()`),
    itemId: text("item_id")
      .notNull()
      .references(() => cafeRestaurantMenuItemsTable.id, { onDelete: "cascade" }),
    label: text("label").notNull(),
    pricePaise: integer("price_paise").notNull(),
    sortOrder: integer("sort_order").notNull().default(0),
    servesPeopleMin: integer("serves_people_min"),
    servesPeopleMax: integer("serves_people_max"),
    servingNote: text("serving_note"),
    servingSourceFingerprint: text("serving_source_fingerprint"),
    servingVerifiedByUserId: text("serving_verified_by_user_id").references(
      () => usersTable.id,
      { onDelete: "set null" },
    ),
    servingVerifiedAt: timestamp("serving_verified_at", {
      withTimezone: true,
    }),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow()
      .$onUpdate(() => new Date()),
  },
  (table) => [
    check(
      "cafe_restaurant_menu_variants_serves_range_check",
      sql`(${table.servesPeopleMin} IS NULL AND ${table.servesPeopleMax} IS NULL) OR (${table.servesPeopleMin} IS NOT NULL AND ${table.servesPeopleMax} IS NOT NULL AND ${table.servesPeopleMin} BETWEEN 1 AND 50 AND ${table.servesPeopleMax} BETWEEN ${table.servesPeopleMin} AND 50)`,
    ),
    uniqueIndex("cafe_restaurant_menu_variants_item_label_uidx").on(
      table.itemId,
      table.label,
    ),
    index("cafe_restaurant_menu_variants_item_sort_idx").on(
      table.itemId,
      table.sortOrder,
    ),
  ],
);

export const cafeRestaurantChefSpecialsTable = pgTable(
  "cafe_restaurant_chef_specials",
  {
    id: text("id").primaryKey().default(sql`gen_random_uuid()`),
    profileId: text("profile_id")
      .notNull()
      .references(() => cafeRestaurantProfilesTable.id, { onDelete: "cascade" }),
    description: text("description"),
    timeZone: text("time_zone").notNull().default("Asia/Kolkata"),
    startsAt: timestamp("starts_at", { withTimezone: true }).notNull(),
    endsAt: timestamp("ends_at", { withTimezone: true }).notNull(),
    enabled: boolean("enabled").notNull().default(true),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow()
      .$onUpdate(() => new Date()),
  },
  (table) => [
    uniqueIndex("cafe_restaurant_chef_specials_profile_id_uidx").on(
      table.profileId,
      table.id,
    ),
    index("cafe_restaurant_chef_specials_profile_schedule_idx").on(
      table.profileId,
      table.startsAt,
      table.endsAt,
    ),
  ],
);

export const cafeRestaurantChefSpecialItemsTable = pgTable(
  "cafe_restaurant_chef_special_items",
  {
    id: text("id").primaryKey().default(sql`gen_random_uuid()`),
    profileId: text("profile_id")
      .notNull()
      .references(() => cafeRestaurantProfilesTable.id, { onDelete: "cascade" }),
    specialId: text("special_id")
      .notNull(),
    itemId: text("item_id")
      .notNull(),
    specialPricePaise: integer("special_price_paise"),
    sortOrder: integer("sort_order").notNull().default(0),
  },
  (table) => [
    foreignKey({
      name: "cafe_restaurant_chef_special_items_profile_special_fk",
      columns: [table.profileId, table.specialId],
      foreignColumns: [
        cafeRestaurantChefSpecialsTable.profileId,
        cafeRestaurantChefSpecialsTable.id,
      ],
    }).onDelete("cascade"),
    foreignKey({
      name: "cafe_restaurant_chef_special_items_profile_item_fk",
      columns: [table.profileId, table.itemId],
      foreignColumns: [
        cafeRestaurantMenuItemsTable.profileId,
        cafeRestaurantMenuItemsTable.id,
      ],
    }).onDelete("cascade"),
    uniqueIndex("cafe_restaurant_chef_special_items_special_item_uidx").on(
      table.specialId,
      table.itemId,
    ),
    index("cafe_restaurant_chef_special_items_special_sort_idx").on(
      table.specialId,
      table.sortOrder,
    ),
  ],
);

export const insertCafeMenuCategorySchema = createInsertSchema(
  cafeRestaurantMenuCategoriesTable,
).omit({ id: true, createdAt: true, updatedAt: true });
export const insertCafeMenuItemSchema = createInsertSchema(
  cafeRestaurantMenuItemsTable,
).omit({ id: true, createdAt: true, updatedAt: true });
export const insertCafeMenuVariantSchema = createInsertSchema(
  cafeRestaurantMenuVariantsTable,
).omit({ id: true, createdAt: true, updatedAt: true });
export const insertCafeChefSpecialSchema = createInsertSchema(
  cafeRestaurantChefSpecialsTable,
).omit({ id: true, createdAt: true, updatedAt: true });
export const insertCafeChefSpecialItemSchema = createInsertSchema(
  cafeRestaurantChefSpecialItemsTable,
).omit({ id: true });

export type CafeMenuCategory =
  typeof cafeRestaurantMenuCategoriesTable.$inferSelect;
export type CafeMenuItem = typeof cafeRestaurantMenuItemsTable.$inferSelect;
export type CafeMenuVariant =
  typeof cafeRestaurantMenuVariantsTable.$inferSelect;
export type CafeChefSpecial = typeof cafeRestaurantChefSpecialsTable.$inferSelect;
export type CafeChefSpecialItem =
  typeof cafeRestaurantChefSpecialItemsTable.$inferSelect;
export type CafeMenuRevision =
  typeof cafeRestaurantMenuRevisionsTable.$inferSelect;
export type CafeMenuSettings =
  typeof cafeRestaurantMenuSettingsTable.$inferSelect;

export const cafeMenuTimeZoneSchema = z.string().min(1).max(100);
