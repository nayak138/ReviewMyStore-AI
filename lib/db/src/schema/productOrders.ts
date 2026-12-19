import { pgTable, text, integer, timestamp, jsonb, index, uniqueIndex, foreignKey } from "drizzle-orm/pg-core";
import { sql } from "drizzle-orm";
import { createInsertSchema } from "drizzle-zod";
import { businessesTable } from "./businesses";
import { campaignsTable } from "./campaigns";
import { publicReviewUsageAccountsTable } from "./publicReviewUsage";

// Private order snapshots. Never expose tokens, contacts or shipping in public
// review APIs. Receipt IDs and prices are server-owned.
export const productOrdersTable = pgTable("product_orders", {
  id: text("id").primaryKey(),
  orderReference: text("order_reference").notNull().default(sql`upper(substr(translate(encode(uuid_send(gen_random_uuid()), 'base64'), '+/=', 'ABC'), 1, 11))`),
  requestId: text("request_id").notNull().unique(),
  accessHash: text("access_hash"),
  inputHash: text("input_hash"),
  productId: text("product_id").notNull().$type<"QR_PDF" | "NFC_STANDEE">(),
  productName: text("product_name").notNull(),
  amount: integer("amount").notNull(),
  shippingAmount: integer("shipping_amount").notNull(),
  currency: text("currency").notNull().default("INR"),
  mode: text("mode").notNull().$type<"TEST" | "LIVE">(),
  buyerEmail: text("buyer_email"),
  buyerPhone: text("buyer_phone"),
  paymentEmail: text("payment_email"),
  businessDetails: jsonb("business_details").$type<Record<string, unknown>>(),
  shipping: jsonb("shipping").$type<Record<string, unknown>>(),
  termsVersion: text("terms_version").notNull(),
  paymentStatus: text("payment_status").notNull().default("PENDING").$type<"PENDING" | "AUTHORIZED" | "PAID" | "FAILED" | "REFUNDED" | "REVIEW_REQUIRED">(),
  provisioningStatus: text("provisioning_status").notNull().default("PENDING").$type<"PENDING" | "READY" | "NEEDS_REVIEW">(),
  fulfilmentStatus: text("fulfilment_status").notNull().default("CONFIGURATION_PENDING").$type<"CONFIGURATION_PENDING" | "CONFIGURING" | "READY_TO_DELIVER" | "SHIPPED" | "COMPLETED">(),
  fulfilmentNotes: text("fulfilment_notes").notNull().default(""),
  razorpayOrderId: text("razorpay_order_id").unique(),
  paymentId: text("payment_id").unique(),
  businessId: text("business_id").unique().references(() => businessesTable.id, { onDelete: "restrict" }),
  campaignId: text("campaign_id").unique().references(() => campaignsTable.id, { onDelete: "restrict" }),
  issue: text("issue"),
  emailStatus: text("email_status").notNull().default("DEFERRED")
    .$type<"DEFERRED" | "WAITING_FOR_PAYMENT" | "WAITING_FOR_SETUP" | "SENDING" | "SENT" | "BOUNCED" | "FAILED" | "MISSING_EMAIL">(),
  emailSentAt: timestamp("email_sent_at", { withTimezone: true }),
  emailErrorCode: text("email_error_code"),
  emailAttempts: integer("email_attempts").notNull().default(0),
  emailLastAttemptAt: timestamp("email_last_attempt_at", { withTimezone: true }),
  emailMessageId: text("email_message_id"),
  emailRecipientOverride: text("email_recipient_override"),
  emailSendKey: text("email_send_key"),
  leaseUntil: timestamp("lease_until", { withTimezone: true }),
  providerAuthorizationExpiredAt: timestamp("provider_authorization_expired_at", { withTimezone: true }),
  reconciliationCheckedAt: timestamp("reconciliation_checked_at", { withTimezone: true }),
  personalDataScrubbedAt: timestamp("personal_data_scrubbed_at", { withTimezone: true }),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
}, table => [
  index("product_orders_created_idx").on(table.createdAt),
  uniqueIndex("product_orders_order_reference_idx").on(table.orderReference),
]);
export const insertProductOrderSchema = createInsertSchema(productOrdersTable);
export type ProductOrder = typeof productOrdersTable.$inferSelect;

/** Minimal Resend webhook receipt for idempotent bounce processing; no raw payload or recipient is stored. */
export const productOrderEmailEventsTable = pgTable("product_order_email_events", {
  providerEventId: text("provider_event_id").primaryKey(),
  orderId: text("order_id").references(() => productOrdersTable.id, { onDelete: "cascade" }),
  emailId: text("email_id").notNull(),
  eventType: text("event_type").notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
}, table => [
  index("product_order_email_events_order_idx").on(table.orderId),
  index("product_order_email_events_email_id_idx").on(table.emailId),
]);
export type ProductOrderEmailEvent = typeof productOrderEmailEventsTable.$inferSelect;

export const productOrderRecoveryChallengesTable = pgTable("product_order_recovery_challenges", {
  id: text("id").primaryKey(),
  emailHash: text("email_hash").notNull(),
  codeHash: text("code_hash").notNull(),
  attempts: integer("attempts").notNull().default(0),
  expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
  consumedAt: timestamp("consumed_at", { withTimezone: true }),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
}, table => [
  index("product_order_recovery_challenges_email_created_idx").on(table.emailHash, table.createdAt),
  index("product_order_recovery_challenges_expires_idx").on(table.expiresAt),
]);
export type ProductOrderRecoveryChallenge = typeof productOrderRecoveryChallengesTable.$inferSelect;

export const productOrderRecoveryChallengeOrdersTable = pgTable("product_order_recovery_challenge_orders", {
  challengeId: text("challenge_id").notNull().references(() => productOrderRecoveryChallengesTable.id, { onDelete: "cascade" }),
  orderId: text("order_id").notNull().references(() => productOrdersTable.id, { onDelete: "cascade" }),
}, table => [
  uniqueIndex("product_order_recovery_challenge_orders_challenge_order_idx").on(table.challengeId, table.orderId),
  index("product_order_recovery_challenge_orders_order_idx").on(table.orderId),
]);

export const productOrderRecoveryGrantsTable = pgTable("product_order_recovery_grants", {
  id: text("id").primaryKey(),
  orderId: text("order_id").notNull().references(() => productOrdersTable.id, { onDelete: "cascade" }),
  tokenHash: text("token_hash").notNull(),
  expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
}, table => [
  uniqueIndex("product_order_recovery_grants_token_hash_idx").on(table.tokenHash),
  index("product_order_recovery_grants_order_expires_idx").on(table.orderId, table.expiresAt),
  index("product_order_recovery_grants_expires_idx").on(table.expiresAt),
]);
export type ProductOrderRecoveryGrant = typeof productOrderRecoveryGrantsTable.$inferSelect;

export const productPaymentEventsTable = pgTable("product_payment_events", {
  id: text("id").primaryKey(),
  bodyHash: text("body_hash").notNull(),
  processedAt: timestamp("processed_at", { withTimezone: true }).notNull().defaultNow(),
});
export const insertProductPaymentEventSchema = createInsertSchema(productPaymentEventsTable);
export type ProductPaymentEvent = typeof productPaymentEventsTable.$inferSelect;

export const productPaymentValidationAlertsTable = pgTable("product_payment_validation_alerts", {
  id: text("id").primaryKey().default(sql`gen_random_uuid()`),
  orderId: text("order_id").notNull().references(() => productOrdersTable.id, { onDelete: "cascade" }),
  paymentId: text("payment_id").notNull(),
  validationCode: text("validation_code").notNull(),
  status: text("status").notNull().default("CLAIMED")
    .$type<"CLAIMED" | "SENT" | "FAILED">(),
  attemptedAt: timestamp("attempted_at", { withTimezone: true }).notNull().defaultNow(),
  sentAt: timestamp("sent_at", { withTimezone: true }),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
}, table => [
  uniqueIndex("product_payment_validation_alerts_order_payment_idx").on(table.orderId, table.paymentId),
  index("product_payment_validation_alerts_attempted_at_idx").on(table.attemptedAt),
]);
export const insertProductPaymentValidationAlertSchema = createInsertSchema(productPaymentValidationAlertsTable);
export type ProductPaymentValidationAlert = typeof productPaymentValidationAlertsTable.$inferSelect;

export const productEntitlementsTable = pgTable("product_entitlements", {
  usageAccountId: text("usage_account_id").primaryKey().references(() => publicReviewUsageAccountsTable.id, { onDelete: "restrict" }),
  businessId: text("business_id").unique(),
  orderId: text("order_id").notNull().unique().references(() => productOrdersTable.id, { onDelete: "restrict" }),
  mode: text("mode").notNull().$type<"TEST" | "LIVE">(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
}, (table) => [
  foreignKey({
    name: "product_entitlements_business_id_fkey",
    columns: [table.businessId],
    foreignColumns: [businessesTable.id],
  }).onDelete("set null"),
]);
export const insertProductEntitlementSchema = createInsertSchema(productEntitlementsTable);
export type ProductEntitlement = typeof productEntitlementsTable.$inferSelect;
