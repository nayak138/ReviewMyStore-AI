import {
  pgTable,
  text,
  timestamp,
  pgEnum,
  index,
  doublePrecision,
  integer,
  date,
  check,
  uniqueIndex,
} from "drizzle-orm/pg-core";
import { createInsertSchema } from "drizzle-zod";
import { z } from "zod/v4";
import { sql } from "drizzle-orm";
import { organizationsTable } from "./organizations";
import { publicReviewUsageAccountsTable } from "./publicReviewUsage";

// Active: operates normally, public review pages (added in a later sprint) are live.
// Suspended: owner can still log in and the business stays visible in the dashboard,
//   but its public review pages will be disabled once they exist (later sprint).
// Disabled: reserved for future implementation (no behavior defined yet).
export const businessStatusEnum = pgEnum("business_status", [
  "ACTIVE",
  "SUSPENDED",
  "DISABLED",
]);
// A single storefront/location owned by an Organization. Every Business
// belongs to exactly one Organization; RBAC (enforced in the service layer,
// not just the route) must always scope queries by the caller's
// organizationId so tenants can never read or mutate each other's rows.
//
// googlePlaceId is a free-text field for MVP manual entry. It is stored as
// its own plain column (not nested/derived) specifically so a future Google
// Places Search API integration can populate/validate it without changing
// the Business model or migrating data.
//
// Soft delete vs. archive are distinct, independent states:
// - deletedAt set -> soft-deleted, excluded from all normal reads.
// - archivedAt set -> archived, excluded from the active list but still
//   restorable and not considered "deleted".
export const businessesTable = pgTable(
  "businesses",
  {
    id: text("id")
      .primaryKey()
      .default(sql`gen_random_uuid()`),
    organizationId: text("organization_id")
      .notNull()
      .references(() => organizationsTable.id, { onDelete: "cascade" }),
    publicReviewUsageAccountId: text("public_review_usage_account_id").references(
      () => publicReviewUsageAccountsTable.id,
      { onDelete: "set null" },
    ),
    name: text("name").notNull(),
    category: text("category").notNull(),
    businessCategory: text("business_category"),
    businessSubcategory: text("business_subcategory"),
    googlePlaceId: text("google_place_id"),
    slug: text("slug").notNull().unique(),
    brandColor: text("brand_color"),
    welcomeMessage: text("welcome_message"),
    // The following are populated when the owner found their business via
    // the Google Places search on the landing page (GoogleBusinessService)
    // and pre-filled onboarding; they stay null for fully manual entry and
    // remain editable afterwards either way.
    address: text("address"),
    phone: text("phone"),
    website: text("website"),
    // Owner-entered social links, shown as icon buttons on the public review
    // page and included in the downloadable .vcf contact card. All optional.
    instagramUrl: text("instagram_url"),
    facebookUrl: text("facebook_url"),
    whatsappNumber: text("whatsapp_number"),
    latitude: doublePrecision("latitude"),
    longitude: doublePrecision("longitude"),
    googleRating: doublePrecision("google_rating"),
    googleReviewCount: integer("google_review_count"),
    placeImageUrl: text("place_image_url"),
    // Default language for this business's public review page and the AI
    // review text it generates. Must stay one of the codes accepted by the
    // `SupportedLanguage` OpenAPI enum (English + the 22 scheduled Indian
    // languages) — see artifacts/api-server/src/services/promptService.ts
    // for the matching display-name map used when prompting the AI.
    defaultLanguage: text("default_language").notNull().default("en"),
    // Quoted base amount is stored in the currency's minor unit (for example,
    // cents) and is used only for manual invoice estimates.
    quotedMonthlyBaseAmountCents: integer("quoted_monthly_base_amount_cents"),
    quotedMonthlyCurrency: text("quoted_monthly_currency")
      .notNull()
      .default("USD"),
    subscriptionPeriod: text("subscription_period")
      .notNull()
      .default("MONTHLY"),
    subscriptionPlan: text("subscription_plan")
      .notNull()
      .default("BASIC"),
    subscriptionStatus: text("subscription_status")
      .notNull()
      .default("ACTIVE"),
    subscriptionPriceCents: integer("subscription_price_cents"),
    subscriptionCurrency: text("subscription_currency")
      .notNull()
      .default("USD"),
    renewalDate: date("renewal_date", { mode: "string" }),
    renewalReminderDays: integer("renewal_reminder_days")
      .notNull()
      .default(30),
    agencyNotes: text("agency_notes"),
    status: businessStatusEnum("status").notNull().default("ACTIVE"),
    archivedAt: timestamp("archived_at", { withTimezone: true }),
    deletedAt: timestamp("deleted_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    index("businesses_organization_id_idx").on(table.organizationId),
    uniqueIndex("businesses_public_review_usage_account_uidx")
      .on(table.publicReviewUsageAccountId)
      .where(sql`${table.publicReviewUsageAccountId} IS NOT NULL`),
    check(
      "businesses_renewal_reminder_days_check",
      sql`${table.renewalReminderDays} IN (7, 14, 30, 60)`,
    ),
  ],
);

export const insertBusinessSchema = createInsertSchema(businessesTable).omit({
  id: true,
  publicReviewUsageAccountId: true,
  organizationId: true,
  archivedAt: true,
  deletedAt: true,
  createdAt: true,
  updatedAt: true,
});
export type InsertBusiness = z.infer<typeof insertBusinessSchema>;
export type Business = typeof businessesTable.$inferSelect;
