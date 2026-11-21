import { sql } from "drizzle-orm";
import {
  check,
  index,
  pgTable,
  text,
  timestamp,
} from "drizzle-orm/pg-core";
import { campaignsTable } from "./campaigns";
import { redirectLinksTable } from "./redirectLinks";

/**
 * Short-lived, single-use proof that a visitor arrived through a live QR link.
 * The bearer token itself is never stored; only its SHA-256 digest is.
 */
export const googleRedirectTrackingTokensTable = pgTable(
  "google_redirect_tracking_tokens",
  {
    tokenHash: text("token_hash").primaryKey(),
    redirectLinkId: text("redirect_link_id")
      .notNull()
      .references(() => redirectLinksTable.id, { onDelete: "cascade" }),
    campaignId: text("campaign_id")
      .notNull()
      .references(() => campaignsTable.id, { onDelete: "cascade" }),
    action: text("action").notNull(),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    consumedAt: timestamp("consumed_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    check(
      "google_redirect_tracking_tokens_action_check",
      sql`${table.action} = 'GOOGLE_REDIRECT'`,
    ),
    index("google_redirect_tracking_tokens_expires_at_idx").on(table.expiresAt),
  ],
);

/**
 * Ephemeral privacy-preserving QR dedupe claims. Fingerprints are keyed and
 * rotated daily; each claim expires after the documented 10-minute window.
 */
export const qrScanDedupeFingerprintsTable = pgTable(
  "qr_scan_dedupe_fingerprints",
  {
    fingerprint: text("fingerprint").primaryKey(),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
  },
  (table) => [
    index("qr_scan_dedupe_fingerprints_expires_at_idx").on(table.expiresAt),
  ],
);

/**
 * Privacy-safe record of automated/prefetch public traffic excluded from
 * customer analytics. No IP address, user-agent, referrer, or token is kept.
 */
export const publicTrafficDiagnosticsTable = pgTable(
  "public_traffic_diagnostics",
  {
    id: text("id")
      .primaryKey()
      .default(sql`gen_random_uuid()`),
    redirectLinkId: text("redirect_link_id").references(
      () => redirectLinksTable.id,
      { onDelete: "set null" },
    ),
    eventType: text("event_type").notNull(),
    reason: text("reason").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    index("public_traffic_diagnostics_created_at_idx").on(table.createdAt),
  ],
);