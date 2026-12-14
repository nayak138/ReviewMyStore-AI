import { sql } from "drizzle-orm";
import {
  bigint,
  boolean,
  check,
  foreignKey,
  index,
  integer,
  jsonb,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
} from "drizzle-orm/pg-core";
import { cafeRestaurantProfilesTable } from "./cafeRestaurantProfiles";
import { usersTable } from "./users";

/**
 * AI menu import (Marathon 3). Everything here is additive and import-only:
 * no Marathon 2 menu table is altered. Source files and rendered pages live in
 * private object storage and are deleted by the retention cleanup; only the
 * job row, usage ledger and lightweight page statuses remain as history.
 */

export const CAFE_MENU_IMPORT_ACTIVE_STATUSES = [
  "DRAFT",
  "QUEUED",
  "PROCESSING",
  "NEEDS_ATTENTION",
  "READY_FOR_REVIEW",
] as const;

export type CafeMenuImportJobStatus =
  | (typeof CAFE_MENU_IMPORT_ACTIVE_STATUSES)[number]
  | "COMPLETED"
  | "CANCELLED"
  | "FAILED"
  | "EXPIRED";

export type CafeMenuImportVariant = {
  label: string;
  /** The price exactly as written in the source. */
  priceText: string | null;
  /** Integer paise, only when the deterministic INR parser was certain. */
  pricePaise: number | null;
};

export type CafeMenuImportEvidence = {
  text: string;
  /** Normalised 0..1 bounding box of the matched source line, when known. */
  box: { x: number; y: number; w: number; h: number } | null;
};

export const cafeRestaurantMenuImportJobsTable = pgTable(
  "cafe_restaurant_menu_import_jobs",
  {
    id: text("id").primaryKey().default(sql`gen_random_uuid()`),
    profileId: text("profile_id")
      .notNull()
      .references(() => cafeRestaurantProfilesTable.id, { onDelete: "cascade" }),
    createdByUserId: text("created_by_user_id").references(() => usersTable.id, {
      onDelete: "set null",
    }),
    status: text("status").notNull().default("DRAFT"),
    stage: text("stage").notNull().default("UPLOAD"),
    totalPages: integer("total_pages").notNull().default(0),
    totalBytes: bigint("total_bytes", { mode: "number" }).notNull().default(0),
    completedPages: integer("completed_pages").notNull().default(0),
    failedPages: integer("failed_pages").notNull().default(0),
    leaseToken: text("lease_token"),
    leaseExpiresAt: timestamp("lease_expires_at", { withTimezone: true }),
    lastHeartbeatAt: timestamp("last_heartbeat_at", { withTimezone: true }),
    resumeCount: integer("resume_count").notNull().default(0),
    resumedAt: timestamp("resumed_at", { withTimezone: true }),
    cancelRequested: boolean("cancel_requested").notNull().default(false),
    importMode: text("import_mode"),
    importIdempotencyKey: text("import_idempotency_key"),
    draftFingerprint: text("draft_fingerprint"),
    resultSummary: jsonb("result_summary").$type<Record<string, unknown>>(),
    costMicroUsd: bigint("cost_micro_usd", { mode: "number" })
      .notNull()
      .default(0),
    inputTokens: integer("input_tokens").notNull().default(0),
    outputTokens: integer("output_tokens").notNull().default(0),
    modelsUsed: text("models_used").array().notNull().default(sql`'{}'::text[]`),
    failureCode: text("failure_code"),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    cleanedUpAt: timestamp("cleaned_up_at", { withTimezone: true }),
    cleanupOutcome: text("cleanup_outcome"),
    startedAt: timestamp("started_at", { withTimezone: true }),
    completedAt: timestamp("completed_at", { withTimezone: true }),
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
      "cafe_menu_import_jobs_status_check",
      sql`${table.status} IN ('DRAFT','QUEUED','PROCESSING','NEEDS_ATTENTION','READY_FOR_REVIEW','COMPLETED','CANCELLED','FAILED','EXPIRED')`,
    ),
    uniqueIndex("cafe_menu_import_jobs_profile_id_uidx").on(
      table.profileId,
      table.id,
    ),
    // One active import per restaurant, enforced by the database.
    uniqueIndex("cafe_menu_import_jobs_one_active_uidx")
      .on(table.profileId)
      .where(
        sql`${table.status} IN ('DRAFT','QUEUED','PROCESSING','NEEDS_ATTENTION','READY_FOR_REVIEW')`,
      ),
    uniqueIndex("cafe_menu_import_jobs_idempotency_uidx")
      .on(table.profileId, table.importIdempotencyKey)
      .where(sql`${table.importIdempotencyKey} IS NOT NULL`),
    index("cafe_menu_import_jobs_profile_created_idx").on(
      table.profileId,
      table.createdAt,
    ),
    index("cafe_menu_import_jobs_status_lease_idx").on(
      table.status,
      table.leaseExpiresAt,
    ),
    index("cafe_menu_import_jobs_expires_idx").on(table.expiresAt),
  ],
);

export const cafeRestaurantMenuImportFilesTable = pgTable(
  "cafe_restaurant_menu_import_files",
  {
    id: text("id").primaryKey().default(sql`gen_random_uuid()`),
    jobId: text("job_id").notNull(),
    profileId: text("profile_id").notNull(),
    fileName: text("file_name").notNull(),
    declaredMimeType: text("declared_mime_type").notNull(),
    detectedKind: text("detected_kind"),
    declaredSizeBytes: bigint("declared_size_bytes", { mode: "number" })
      .notNull(),
    sizeBytes: bigint("size_bytes", { mode: "number" }),
    storageKey: text("storage_key"),
    status: text("status").notNull().default("PENDING"),
    rejectionCode: text("rejection_code"),
    pageCount: integer("page_count").notNull().default(0),
    sha256: text("sha256"),
    position: integer("position").notNull().default(0),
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
      "cafe_menu_import_files_status_check",
      sql`${table.status} IN ('PENDING','READY','REJECTED')`,
    ),
    foreignKey({
      name: "cafe_menu_import_files_job_fk",
      columns: [table.profileId, table.jobId],
      foreignColumns: [
        cafeRestaurantMenuImportJobsTable.profileId,
        cafeRestaurantMenuImportJobsTable.id,
      ],
    }).onDelete("cascade"),
    uniqueIndex("cafe_menu_import_files_job_id_uidx").on(
      table.jobId,
      table.id,
    ),
    index("cafe_menu_import_files_job_position_idx").on(
      table.jobId,
      table.position,
    ),
  ],
);

export const cafeRestaurantMenuImportPagesTable = pgTable(
  "cafe_restaurant_menu_import_pages",
  {
    id: text("id").primaryKey().default(sql`gen_random_uuid()`),
    jobId: text("job_id").notNull(),
    profileId: text("profile_id").notNull(),
    fileId: text("file_id").notNull(),
    pageIndex: integer("page_index").notNull(),
    pageNumber: integer("page_number").notNull().default(0),
    status: text("status").notNull().default("PENDING"),
    route: text("route"),
    attempts: integer("attempts").notNull().default(0),
    nextAttemptAt: timestamp("next_attempt_at", { withTimezone: true }),
    errorCode: text("error_code"),
    contentHash: text("content_hash"),
    duplicateOfPageId: text("duplicate_of_page_id"),
    renderedKey: text("rendered_key"),
    widthPx: integer("width_px"),
    heightPx: integer("height_px"),
    textLayout: text("text_layout"),
    hasUsableText: boolean("has_usable_text").notNull().default(false),
    model: text("model"),
    inputTokens: integer("input_tokens").notNull().default(0),
    outputTokens: integer("output_tokens").notNull().default(0),
    costMicroUsd: bigint("cost_micro_usd", { mode: "number" })
      .notNull()
      .default(0),
    completedAt: timestamp("completed_at", { withTimezone: true }),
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
      "cafe_menu_import_pages_status_check",
      sql`${table.status} IN ('PENDING','PROCESSING','COMPLETED','FAILED_RECOVERABLE','FAILED_TERMINAL')`,
    ),
    foreignKey({
      name: "cafe_menu_import_pages_job_fk",
      columns: [table.profileId, table.jobId],
      foreignColumns: [
        cafeRestaurantMenuImportJobsTable.profileId,
        cafeRestaurantMenuImportJobsTable.id,
      ],
    }).onDelete("cascade"),
    foreignKey({
      name: "cafe_menu_import_pages_file_fk",
      columns: [table.jobId, table.fileId],
      foreignColumns: [
        cafeRestaurantMenuImportFilesTable.jobId,
        cafeRestaurantMenuImportFilesTable.id,
      ],
    }).onDelete("cascade"),
    uniqueIndex("cafe_menu_import_pages_job_id_uidx").on(table.jobId, table.id),
    uniqueIndex("cafe_menu_import_pages_file_index_uidx").on(
      table.fileId,
      table.pageIndex,
    ),
    index("cafe_menu_import_pages_job_status_idx").on(
      table.jobId,
      table.status,
      table.pageNumber,
    ),
  ],
);

export const cafeRestaurantMenuImportCategoriesTable = pgTable(
  "cafe_restaurant_menu_import_categories",
  {
    id: text("id").primaryKey().default(sql`gen_random_uuid()`),
    jobId: text("job_id").notNull(),
    profileId: text("profile_id").notNull(),
    name: text("name").notNull(),
    sortOrder: integer("sort_order").notNull().default(0),
    firstPageId: text("first_page_id"),
    excluded: boolean("excluded").notNull().default(false),
    /** Existing Marathon 2 category this staged category merges into. */
    matchedCategoryId: text("matched_category_id"),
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
      name: "cafe_menu_import_categories_job_fk",
      columns: [table.profileId, table.jobId],
      foreignColumns: [
        cafeRestaurantMenuImportJobsTable.profileId,
        cafeRestaurantMenuImportJobsTable.id,
      ],
    }).onDelete("cascade"),
    uniqueIndex("cafe_menu_import_categories_job_id_uidx").on(
      table.jobId,
      table.id,
    ),
    index("cafe_menu_import_categories_job_sort_idx").on(
      table.jobId,
      table.sortOrder,
    ),
  ],
);

export const cafeRestaurantMenuImportItemsTable = pgTable(
  "cafe_restaurant_menu_import_items",
  {
    id: text("id").primaryKey().default(sql`gen_random_uuid()`),
    jobId: text("job_id").notNull(),
    profileId: text("profile_id").notNull(),
    categoryId: text("category_id").notNull(),
    pageId: text("page_id"),
    name: text("name").notNull(),
    description: text("description"),
    diet: text("diet"),
    allergens: text("allergens").array().notNull().default(sql`'{}'::text[]`),
    servingSize: text("serving_size"),
    variants: jsonb("variants")
      .$type<CafeMenuImportVariant[]>()
      .notNull()
      .default(sql`'[]'::jsonb`),
    rawPriceText: text("raw_price_text"),
    evidence: jsonb("evidence").$type<CafeMenuImportEvidence | null>(),
    /** Plain-word warning codes recomputed by the server on every edit. */
    warnings: text("warnings").array().notNull().default(sql`'{}'::text[]`),
    reviewStatus: text("review_status").notNull().default("PENDING"),
    /** Existing and staged near-duplicates; never merged automatically. */
    candidates: jsonb("candidates")
      .$type<Array<{ kind: "EXISTING" | "STAGED"; id: string; name: string }>>()
      .notNull()
      .default(sql`'[]'::jsonb`),
    matchDecision: text("match_decision"),
    matchedItemId: text("matched_item_id"),
    edited: boolean("edited").notNull().default(false),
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
    check(
      "cafe_menu_import_items_review_status_check",
      sql`${table.reviewStatus} IN ('PENDING','CONFIRMED','EXCLUDED')`,
    ),
    foreignKey({
      name: "cafe_menu_import_items_job_fk",
      columns: [table.profileId, table.jobId],
      foreignColumns: [
        cafeRestaurantMenuImportJobsTable.profileId,
        cafeRestaurantMenuImportJobsTable.id,
      ],
    }).onDelete("cascade"),
    foreignKey({
      name: "cafe_menu_import_items_category_fk",
      columns: [table.jobId, table.categoryId],
      foreignColumns: [
        cafeRestaurantMenuImportCategoriesTable.jobId,
        cafeRestaurantMenuImportCategoriesTable.id,
      ],
    }).onDelete("cascade"),
    uniqueIndex("cafe_menu_import_items_job_id_uidx").on(table.jobId, table.id),
    index("cafe_menu_import_items_job_category_sort_idx").on(
      table.jobId,
      table.categoryId,
      table.sortOrder,
    ),
    index("cafe_menu_import_items_job_page_idx").on(table.jobId, table.pageId),
  ],
);

export const cafeRestaurantMenuImportUsageTable = pgTable(
  "cafe_restaurant_menu_import_usage",
  {
    id: text("id").primaryKey().default(sql`gen_random_uuid()`),
    purpose: text("purpose").notNull().default("JOB"),
    jobId: text("job_id").references(() => cafeRestaurantMenuImportJobsTable.id, {
      onDelete: "set null",
    }),
    profileId: text("profile_id").references(
      () => cafeRestaurantProfilesTable.id,
      { onDelete: "set null" },
    ),
    pageId: text("page_id"),
    model: text("model").notNull(),
    status: text("status").notNull().default("RESERVED"),
    reservedMicroUsd: bigint("reserved_micro_usd", { mode: "number" }).notNull(),
    actualMicroUsd: bigint("actual_micro_usd", { mode: "number" })
      .notNull()
      .default(0),
    inputTokens: integer("input_tokens").notNull().default(0),
    outputTokens: integer("output_tokens").notNull().default(0),
    latencyMs: integer("latency_ms"),
    failureCode: text("failure_code"),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    settledAt: timestamp("settled_at", { withTimezone: true }),
  },
  (table) => [
    check(
      "cafe_menu_import_usage_status_check",
      sql`${table.status} IN ('RESERVED','SETTLED','RETAINED','RELEASED')`,
    ),
    check(
      "cafe_menu_import_usage_purpose_check",
      sql`${table.purpose} IN ('JOB','BENCHMARK')`,
    ),
    index("cafe_menu_import_usage_job_idx").on(table.jobId, table.status),
    index("cafe_menu_import_usage_profile_day_idx").on(
      table.profileId,
      table.createdAt,
    ),
    index("cafe_menu_import_usage_purpose_created_idx").on(
      table.purpose,
      table.createdAt,
    ),
  ],
);

export type CafeMenuImportJob =
  typeof cafeRestaurantMenuImportJobsTable.$inferSelect;
export type CafeMenuImportFile =
  typeof cafeRestaurantMenuImportFilesTable.$inferSelect;
export type CafeMenuImportPage =
  typeof cafeRestaurantMenuImportPagesTable.$inferSelect;
export type CafeMenuImportCategory =
  typeof cafeRestaurantMenuImportCategoriesTable.$inferSelect;
export type CafeMenuImportItem =
  typeof cafeRestaurantMenuImportItemsTable.$inferSelect;
export type CafeMenuImportUsage =
  typeof cafeRestaurantMenuImportUsageTable.$inferSelect;
