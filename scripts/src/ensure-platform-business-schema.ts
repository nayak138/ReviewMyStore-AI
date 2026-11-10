import { pool } from "@workspace/db";

if (process.env.NODE_ENV === "production") {
  throw new Error("Platform business schema setup is development-only. Use Publish for production.");
}

try {
  await pool.query(`
    CREATE TABLE IF NOT EXISTS platform_business_workspace (
      key text PRIMARY KEY DEFAULT 'direct',
      organization_id text NOT NULL,
      CONSTRAINT platform_business_workspace_organization_id_unique UNIQUE (organization_id),
      CONSTRAINT platform_business_workspace_key_check CHECK (key = 'direct'),
      CONSTRAINT platform_business_workspace_organization_id_organizations_id_fk
        FOREIGN KEY (organization_id) REFERENCES organizations(id) ON DELETE RESTRICT
    );
    CREATE TABLE IF NOT EXISTS platform_business_staff (
      user_id text PRIMARY KEY,
      granted_by text,
      granted_at timestamptz NOT NULL DEFAULT now(),
      CONSTRAINT platform_business_staff_user_id_users_id_fk
        FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
      CONSTRAINT platform_business_staff_granted_by_users_id_fk
        FOREIGN KEY (granted_by) REFERENCES users(id) ON DELETE SET NULL
    );
    CREATE TABLE IF NOT EXISTS platform_business_audit (
      id text PRIMARY KEY DEFAULT gen_random_uuid(),
      actor_user_id text,
      action text NOT NULL,
      target_id text NOT NULL,
      created_at timestamptz NOT NULL DEFAULT now(),
      CONSTRAINT platform_business_audit_actor_user_id_users_id_fk
        FOREIGN KEY (actor_user_id) REFERENCES users(id) ON DELETE SET NULL
    );
    CREATE INDEX IF NOT EXISTS platform_business_audit_target_idx ON platform_business_audit(target_id);
  `);
  console.log("Platform business schema applied to development.");
} finally {
  await pool.end();
}
