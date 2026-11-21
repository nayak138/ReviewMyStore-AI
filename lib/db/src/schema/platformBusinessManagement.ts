import { pgTable, text, timestamp, index, check } from "drizzle-orm/pg-core";
import { sql } from "drizzle-orm";
import { createInsertSchema } from "drizzle-zod";
import { organizationsTable } from "./organizations";
import { usersTable } from "./users";

// A dedicated, ownerless tenant. Do not infer platform ownership from a name,
// slug, missing owner, or client-supplied organization ID.
export const platformBusinessWorkspaceTable = pgTable("platform_business_workspace", {
  key: text("key").primaryKey().default("direct"),
  organizationId: text("organization_id").notNull().unique()
    .references(() => organizationsTable.id, { onDelete: "restrict" }),
}, (table) => [
  check("platform_business_workspace_key_check", sql`${table.key} = 'direct'`),
]);

// Additive grants: never promote a staff member to global SUPER_ADMIN.
export const platformBusinessStaffTable = pgTable("platform_business_staff", {
  userId: text("user_id").primaryKey().references(() => usersTable.id, { onDelete: "cascade" }),
  grantedBy: text("granted_by").references(() => usersTable.id, { onDelete: "set null" }),
  grantedAt: timestamp("granted_at", { withTimezone: true }).notNull().defaultNow(),
});

export const platformBusinessAuditTable = pgTable("platform_business_audit", {
  id: text("id").primaryKey().default(sql`gen_random_uuid()`),
  actorUserId: text("actor_user_id").references(() => usersTable.id, { onDelete: "set null" }),
  action: text("action").notNull(),
  targetId: text("target_id").notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
}, (table) => [index("platform_business_audit_target_idx").on(table.targetId)]);

export const insertPlatformBusinessWorkspaceSchema = createInsertSchema(platformBusinessWorkspaceTable);
export const insertPlatformBusinessStaffSchema = createInsertSchema(platformBusinessStaffTable).omit({ grantedAt: true });
export const insertPlatformBusinessAuditSchema = createInsertSchema(platformBusinessAuditTable).omit({ id: true, createdAt: true });
export type PlatformBusinessWorkspace = typeof platformBusinessWorkspaceTable.$inferSelect;
export type PlatformBusinessStaff = typeof platformBusinessStaffTable.$inferSelect;
export type PlatformBusinessAudit = typeof platformBusinessAuditTable.$inferSelect;
