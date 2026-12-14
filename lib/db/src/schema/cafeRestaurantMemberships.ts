import { sql } from "drizzle-orm";
import {
  index,
  pgEnum,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
} from "drizzle-orm/pg-core";
import { usersTable } from "./users";
import { cafeRestaurantProfilesTable } from "./cafeRestaurantProfiles";
import { organizationsTable } from "./organizations";

export const cafeTeamPermissionEnum = pgEnum("cafe_team_permission", [
  "VIEW",
  "MANAGE",
]);

export const cafeRestaurantMembershipsTable = pgTable(
  "cafe_restaurant_memberships",
  {
    id: text("id").primaryKey().default(sql`gen_random_uuid()`),
    organizationId: text("organization_id")
      .notNull()
      .references(() => organizationsTable.id, { onDelete: "cascade" }),
    profileId: text("profile_id")
      .notNull()
      .references(() => cafeRestaurantProfilesTable.id, {
        onDelete: "cascade",
      }),
    userId: text("user_id")
      .notNull()
      .references(() => usersTable.id, { onDelete: "cascade" }),
    permission: cafeTeamPermissionEnum("permission").notNull().default("VIEW"),
    removedAt: timestamp("removed_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow()
      .$onUpdate(() => new Date()),
  },
  (table) => [
    uniqueIndex("cafe_restaurant_memberships_profile_user_uidx").on(
      table.profileId,
      table.userId,
    ),
    index("cafe_restaurant_memberships_organization_idx").on(
      table.organizationId,
    ),
    index("cafe_restaurant_memberships_user_idx").on(table.userId),
    index("cafe_restaurant_memberships_active_profile_idx")
      .on(table.profileId)
      .where(sql`${table.removedAt} IS NULL`),
  ],
);

export type CafeRestaurantMembership =
  typeof cafeRestaurantMembershipsTable.$inferSelect;
