import { pgTable, text, timestamp } from "drizzle-orm/pg-core";

/** Single server-owned settings row for the public product-offer page. */
export const productOfferSettingsTable = pgTable("product_offer_settings", {
  id: text("id").primaryKey().default("main"),
  flashSaleEndsAt: timestamp("flash_sale_ends_at", { withTimezone: true }),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

export type ProductOfferSettings = typeof productOfferSettingsTable.$inferSelect;
