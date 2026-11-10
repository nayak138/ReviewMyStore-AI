import { and, eq } from "drizzle-orm";
import { db, platformBusinessStaffTable, platformBusinessWorkspaceTable, usersTable } from "@workspace/db";

export class PlatformBusinessError extends Error {
  constructor(readonly status: number, readonly code: string, message: string) {
    super(message);
    this.name = "PlatformBusinessError";
  }
}

export async function getPlatformBusinessAccess(userId: string) {
  const [user] = await db.select({ role: usersTable.role, status: usersTable.status })
    .from(usersTable).where(eq(usersTable.id, userId)).limit(1);
  if (!user || user.status !== "ACTIVE") {
    return { canManageBusinesses: false, canManageStaff: false };
  }
  if (user.role === "SUPER_ADMIN") {
    return { canManageBusinesses: true, canManageStaff: true };
  }
  const [grant] = await db.select({ userId: platformBusinessStaffTable.userId })
    .from(platformBusinessStaffTable).where(eq(platformBusinessStaffTable.userId, userId)).limit(1);
  return { canManageBusinesses: !!grant, canManageStaff: false };
}

export async function requirePlatformBusinessAccess(userId: string, staffAdmin = false) {
  const access = await getPlatformBusinessAccess(userId);
  if (!access.canManageBusinesses || (staffAdmin && !access.canManageStaff)) {
    throw new PlatformBusinessError(403, "FORBIDDEN", "Platform business management permission is required.");
  }
}

export async function isPlatformBusinessOrganization(organizationId: string) {
  const [workspace] = await db.select({ key: platformBusinessWorkspaceTable.key })
    .from(platformBusinessWorkspaceTable)
    .where(and(eq(platformBusinessWorkspaceTable.key, "direct"), eq(platformBusinessWorkspaceTable.organizationId, organizationId)))
    .limit(1);
  return !!workspace;
}
