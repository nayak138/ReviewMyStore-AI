type Pool = {
  query: <R = Record<string, string>>(
    sql: string,
  ) => Promise<{ rows: R[] }>;
};

/**
 * The Development database verified for Marathon 3. Several independent
 * identifiers must all match before any import-schema write; a database name
 * alone is never enough.
 */
export const VERIFIED_DEVELOPMENT_DATABASE = {
  name: "heliumdb",
  oid: "16384",
  systemIdentifier: "7669936998506754068",
  connectionHost: "helium",
} as const;

export type DatabaseIdentity = {
  name: string;
  oid: string;
  systemIdentifier: string;
  serverVersion: string;
  connectionHost: string;
  connectionDatabase: string;
};

export async function readDatabaseIdentity(pool: Pool): Promise<DatabaseIdentity> {
  const result = await pool.query<{
    name: string;
    oid: string;
    system_identifier: string;
    server_version: string;
  }>(`
    SELECT current_database() AS name,
           (SELECT oid FROM pg_database WHERE datname = current_database())::text AS oid,
           (SELECT system_identifier::text FROM pg_control_system()) AS system_identifier,
           current_setting('server_version') AS server_version
  `);
  const row = result.rows[0];
  const url = new URL(process.env.DATABASE_URL ?? "postgres://invalid/invalid");
  return {
    name: row?.name ?? "",
    oid: row?.oid ?? "",
    systemIdentifier: row?.system_identifier ?? "",
    serverVersion: row?.server_version ?? "",
    connectionHost: url.hostname.toLowerCase(),
    connectionDatabase: url.pathname.replace(/^\//, ""),
  };
}

export function describeIdentityMismatches(identity: DatabaseIdentity): string[] {
  const expected = VERIFIED_DEVELOPMENT_DATABASE;
  const problems: string[] = [];
  if (identity.name !== expected.name) {
    problems.push(`database name "${identity.name}" (expected "${expected.name}")`);
  }
  if (identity.oid !== expected.oid) {
    problems.push(`database OID "${identity.oid}" (expected "${expected.oid}")`);
  }
  if (identity.systemIdentifier !== expected.systemIdentifier) {
    problems.push("server system identifier does not match the verified Development cluster");
  }
  if (identity.connectionHost !== expected.connectionHost) {
    problems.push(`connection host "${identity.connectionHost}" (expected "${expected.connectionHost}")`);
  }
  if (identity.connectionDatabase !== expected.name) {
    problems.push("DATABASE_URL database does not match the connected database");
  }
  return problems;
}

/** Throws unless every identifier matches the verified Development database. */
export async function assertVerifiedDevelopmentDatabase(
  pool: Pool,
): Promise<DatabaseIdentity> {
  const identity = await readDatabaseIdentity(pool);
  const problems = describeIdentityMismatches(identity);
  if (problems.length) {
    throw new Error(
      `Refusing to continue: the connected database is not the verified Development database. Mismatches: ${problems.join("; ")}.`,
    );
  }
  return identity;
}

export function formatIdentity(identity: DatabaseIdentity): string {
  return `${identity.name} (OID ${identity.oid}, system ${identity.systemIdentifier}, host ${identity.connectionHost}, PostgreSQL ${identity.serverVersion})`;
}
