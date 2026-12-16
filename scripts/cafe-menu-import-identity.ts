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

export function assertNotPublishedDeployment(
  scriptName: string,
  env: NodeJS.ProcessEnv = process.env,
): void {
  if (env.NODE_ENV === "production" || env.REPLIT_DEPLOYMENT === "1") {
    throw new Error(
      `${scriptName} is development-only and cannot run in a published or production environment.`,
    );
  }
}

export function parseVerifiedDatabaseUrl(
  databaseUrl: string | undefined,
): { connectionHost: string; connectionDatabase: string } {
  const raw = databaseUrl?.trim();
  if (!raw) {
    throw new Error("Refusing to continue: DATABASE_URL is missing.");
  }
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    throw new Error("Refusing to continue: DATABASE_URL is malformed.");
  }
  if (url.protocol !== "postgres:" && url.protocol !== "postgresql:") {
    throw new Error(
      `Refusing to continue: DATABASE_URL must use postgres:// or postgresql:// (got "${url.protocol}").`,
    );
  }
  const connectionHost = url.hostname.toLowerCase();
  const connectionDatabase = decodeURIComponent(url.pathname.replace(/^\//, ""));
  if (!connectionHost || !connectionDatabase) {
    throw new Error(
      "Refusing to continue: DATABASE_URL must include both a host and a database name.",
    );
  }
  return { connectionHost, connectionDatabase };
}

export async function readDatabaseIdentity(
  pool: Pool,
  env: NodeJS.ProcessEnv = process.env,
): Promise<DatabaseIdentity> {
  const { connectionHost, connectionDatabase } = parseVerifiedDatabaseUrl(
    env.DATABASE_URL,
  );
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
  return {
    name: row?.name ?? "",
    oid: row?.oid ?? "",
    systemIdentifier: row?.system_identifier ?? "",
    serverVersion: row?.server_version ?? "",
    connectionHost,
    connectionDatabase,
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
  env: NodeJS.ProcessEnv = process.env,
): Promise<DatabaseIdentity> {
  const identity = await readDatabaseIdentity(pool, env);
  const problems = describeIdentityMismatches(identity);
  if (problems.length) {
    throw new Error(
      `Refusing to continue: the connected database is not the verified Development database. Mismatches: ${problems.join("; ")}.`,
    );
  }
  return identity;
}

/**
 * Enforces both deployment-environment rejection and verified Development
 * database identity before any schema mutation may execute.
 */
export async function assertDevelopmentSchemaWriteAllowed(
  pool: Pool,
  options: { scriptName: string; env?: NodeJS.ProcessEnv },
): Promise<DatabaseIdentity> {
  const env = options.env ?? process.env;
  assertNotPublishedDeployment(options.scriptName, env);
  return assertVerifiedDevelopmentDatabase(pool, env);
}

/** Runs a schema mutation callback only after all Development safety checks pass. */
export async function runGuardedDevelopmentSchemaWrite<T>(
  pool: Pool,
  options: { scriptName: string; env?: NodeJS.ProcessEnv },
  mutate: (identity: DatabaseIdentity) => Promise<T>,
): Promise<T> {
  const identity = await assertDevelopmentSchemaWriteAllowed(pool, options);
  return mutate(identity);
}

export function formatIdentity(identity: DatabaseIdentity): string {
  return `${identity.name} (OID ${identity.oid}, system ${identity.systemIdentifier}, host ${identity.connectionHost}, PostgreSQL ${identity.serverVersion})`;
}
