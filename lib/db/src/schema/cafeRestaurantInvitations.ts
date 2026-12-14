import { sql } from "drizzle-orm";
import {
  index,
  pgEnum,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
} from "drizzle-orm/pg-core";
import { cafeRestaurantProfilesTable } from "./cafeRestaurantProfiles";
import { cafeTeamPermissionEnum } from "./cafeRestaurantMemberships";
import { organizationsTable } from "./organizations";
import { usersTable } from "./users";

export const cafeInvitationStatusEnum = pgEnum("cafe_invitation_status", [
  "PENDING",
  "ACCEPTED",
  "REVOKED",
  "EXPIRED",
]);

export const cafeRestaurantInvitationsTable = pgTable(
  "cafe_restaurant_invitations",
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
    invitedByUserId: text("invited_by_user_id")
      .notNull()
      .references(() => usersTable.id, { onDelete: "restrict" }),
    email: text("email").notNull(),
    invitedName: text("invited_name"),
    tokenHash: text("token_hash").notNull().unique(),
    status: cafeInvitationStatusEnum("status").notNull().default("PENDING"),
    permission: cafeTeamPermissionEnum("permission").notNull().default("VIEW"),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    acceptedAt: timestamp("accepted_at", { withTimezone: true }),
    revokedAt: timestamp("revoked_at", { withTimezone: true }),
    deliveryStatus: text("delivery_status").notNull().default("NOT_SENT"),
    deliveryError: text("delivery_error"),
    lastResentAt: timestamp("last_resent_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow()
      .$onUpdate(() => new Date()),
  },
  (table) => [
    index("cafe_restaurant_invitations_profile_idx").on(table.profileId),
    index("cafe_restaurant_invitations_organization_idx").on(
      table.organizationId,
    ),
    index("cafe_restaurant_invitations_email_idx").on(table.email),
    uniqueIndex("cafe_restaurant_invitations_pending_email_profile_uidx")
      .on(table.profileId, table.email)
      .where(sql`${table.status} = 'PENDING'`),
  ],
);

export type CafeRestaurantInvitation =
  typeof cafeRestaurantInvitationsTable.$inferSelect;
