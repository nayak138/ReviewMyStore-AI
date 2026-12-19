import {
  pgTable,
  text,
  timestamp,
  pgEnum,
  boolean,
  index,
  uniqueIndex,
  check,
} from "drizzle-orm/pg-core";
import { sql } from "drizzle-orm";
import { campaignsTable } from "./campaigns";
import { cafeRestaurantProfilesTable } from "./cafeRestaurantProfiles";

export const redirectSourceEnum = pgEnum("redirect_source", ["QR"]);
export const redirectTargetEnum = pgEnum("redirect_target", ["CAMPAIGN", "CAFE"]);

// A short-code redirect target for a campaign QR code. Resolution happens at
// scan time so campaign edits and slug changes do not invalidate printed codes.
export const redirectLinksTable = pgTable(
  "redirect_links",
  {
    id: text("id")
      .primaryKey()
      .default(sql`gen_random_uuid()`),
    code: text("code").notNull(),
    sourceType: redirectSourceEnum("source_type").notNull(),
    targetType: redirectTargetEnum("target_type").notNull().default("CAMPAIGN"),
    campaignId: text("campaign_id")
      .references(() => campaignsTable.id, { onDelete: "cascade" }),
    cafeProfileId: text("cafe_profile_id")
      .references(() => cafeRestaurantProfilesTable.id, { onDelete: "restrict" }),
    active: boolean("active").notNull().default(true),
    retiredAt: timestamp("retired_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    uniqueIndex("redirect_links_code_idx").on(table.code),
    index("redirect_links_campaign_id_idx").on(table.campaignId),
    index("redirect_links_cafe_profile_id_idx").on(table.cafeProfileId),
    // DB-enforced link identity: exactly one QR link per campaign.
    uniqueIndex("redirect_links_qr_campaign_uniq")
      .on(table.campaignId)
      .where(sql`${table.sourceType} = 'QR' AND ${table.targetType} = 'CAMPAIGN'`),
    uniqueIndex("redirect_links_qr_cafe_profile_uniq")
      .on(table.cafeProfileId)
      .where(sql`${table.sourceType} = 'QR' AND ${table.targetType} = 'CAFE' AND ${table.retiredAt} IS NULL`),
    check(
      "redirect_links_target_check",
      sql`(
        (${table.retiredAt} IS NULL AND (
          (${table.targetType} = 'CAMPAIGN' AND ${table.campaignId} IS NOT NULL AND ${table.cafeProfileId} IS NULL)
          OR (${table.targetType} = 'CAFE' AND ${table.campaignId} IS NULL AND ${table.cafeProfileId} IS NOT NULL)
        ))
        OR (${table.retiredAt} IS NOT NULL AND ${table.targetType} = 'CAFE' AND ${table.active} = false AND ${table.campaignId} IS NULL AND ${table.cafeProfileId} IS NULL)
      )`,
    ),
  ],
);

export type RedirectLink = typeof redirectLinksTable.$inferSelect;
