import { readFileSync, realpathSync, statSync } from "node:fs";
import { dirname, resolve } from "node:path";

const MARKER_TABLE = "m6c_test_owner_marker";

export interface IsolatedTestDatabaseMarker {
  format: "m6c-isolated-postgres-v1";
  runId: string;
  database: string;
  databaseOid: string;
  systemIdentifier: string;
  dataDirectory: string;
  socketDirectory: string;
  port: number;
  user: string;
  ownerUid: number;
  applicationName: string;
  nonce: string;
  expiresAt: string;
}

interface TestEnvironment {
  NODE_ENV?: string;
  REPLIT_DEPLOYMENT?: string;
  DATABASE_URL?: string;
  M6C_ISOLATED_TEST_MARKER?: string;
}

interface DatabaseIdentity {
  database: string;
  databaseOid: string;
  systemIdentifier: string;
  dataDirectory: string;
  socketDirectories: string;
  address: string | null;
  port: string;
  user: string;
  applicationName: string;
}

interface DatabaseMarkerRow {
  runId: string;
  nonce: string;
  database: string;
  databaseOid: string;
  systemIdentifier: string;
  ownerUid: number;
}

interface QueryablePool {
  options?: { connectionString?: string };
  query<T extends object>(
    text: string,
    values?: unknown[],
  ): Promise<{ rows: T[] }>;
}

function unsafeTarget(reason: string): Error {
  // Never include a URL, marker value, hostname, or credential in guard errors.
  return new Error(`Refusing unsafe API test database: ${reason}.`);
}

function loadAndValidateMarker(env: TestEnvironment): {
  marker: IsolatedTestDatabaseMarker;
  connectionString: string;
} {
  if (env.NODE_ENV !== "test") {
    throw unsafeTarget("NODE_ENV must be test");
  }
  if (env.REPLIT_DEPLOYMENT === "1") {
    throw unsafeTarget("deployed processes are forbidden");
  }
  const markerPath = env.M6C_ISOLATED_TEST_MARKER;
  if (!markerPath) {
    throw unsafeTarget("the harness ownership marker is missing");
  }

  let marker: IsolatedTestDatabaseMarker;
  let canonicalMarkerPath: string;
  let canonicalRoot: string;
  try {
    canonicalMarkerPath = realpathSync(markerPath);
    const markerStat = statSync(canonicalMarkerPath);
    canonicalRoot = realpathSync(dirname(canonicalMarkerPath));
    const rootStat = statSync(canonicalRoot);
    if (
      markerPath !== canonicalMarkerPath ||
      !markerStat.isFile() ||
      !rootStat.isDirectory() ||
      (markerStat.mode & 0o777) !== 0o600 ||
      (rootStat.mode & 0o777) !== 0o700 ||
      typeof process.getuid !== "function" ||
      markerStat.uid !== process.getuid() ||
      rootStat.uid !== process.getuid()
    ) {
      throw unsafeTarget(
        "marker ownership or private file permissions are invalid",
      );
    }
    marker = JSON.parse(
      readFileSync(canonicalMarkerPath, "utf8"),
    ) as IsolatedTestDatabaseMarker;
  } catch (error) {
    if (
      error instanceof Error &&
      error.message.startsWith("Refusing unsafe API test database:")
    ) {
      throw error;
    }
    throw unsafeTarget("the harness ownership marker cannot be verified");
  }

  const expectedDataDirectory = resolve(canonicalRoot, "data");
  const now = Date.now();
  const expiresAt = Date.parse(marker.expiresAt);
  if (
    marker.format !== "m6c-isolated-postgres-v1" ||
    !/^[a-f0-9-]{36}$/i.test(marker.runId) ||
    !/^m6c_test_[a-z0-9_]+$/.test(marker.database) ||
    !/^\d+$/.test(marker.databaseOid) ||
    !/^\d+$/.test(marker.systemIdentifier) ||
    !/^[a-f0-9]{64}$/.test(marker.nonce) ||
    !Number.isInteger(marker.port) ||
    marker.port < 1024 ||
    marker.port > 65535 ||
    !Number.isInteger(marker.ownerUid) ||
    marker.ownerUid !== process.getuid?.() ||
    !marker.applicationName.startsWith(
      `m6c-test-${marker.runId.slice(0, 8)}`,
    ) ||
    resolve(marker.socketDirectory) !== canonicalRoot ||
    resolve(marker.dataDirectory) !== expectedDataDirectory ||
    !Number.isFinite(expiresAt) ||
    expiresAt <= now
  ) {
    throw unsafeTarget("the harness ownership marker is stale or malformed");
  }

  const connectionString = env.DATABASE_URL;
  if (!connectionString) {
    throw unsafeTarget("DATABASE_URL is missing");
  }

  let url: URL;
  try {
    url = new URL(connectionString);
  } catch {
    throw unsafeTarget("DATABASE_URL is malformed");
  }

  const host = url.searchParams.getAll("host");
  const port = url.searchParams.getAll("port");
  const user = url.searchParams.getAll("user");
  const appName = url.searchParams.getAll("application_name");
  if (
    !["postgres:", "postgresql:"].includes(url.protocol) ||
    url.hostname !== "" ||
    url.username !== "" ||
    url.password !== "" ||
    url.pathname !== `/${marker.database}` ||
    host.length !== 1 ||
    host[0] !== canonicalRoot ||
    port.length !== 1 ||
    port[0] !== String(marker.port) ||
    user.length !== 1 ||
    user[0] !== marker.user ||
    appName.length !== 1 ||
    appName[0] !== marker.applicationName ||
    url.searchParams.size !== 4 ||
    url.searchParams.has("sslmode")
  ) {
    throw unsafeTarget(
      "DATABASE_URL does not match the private harness socket",
    );
  }

  return { marker, connectionString };
}

const guardedPools = new WeakSet<object>();
const checkedClients = new WeakSet<object>();

export function guardTestPool(pool: { options: object; totalCount: number }) {
  const { marker, connectionString } = loadAndValidateMarker(process.env);
  if (
    pool.totalCount ||
    (pool as unknown as QueryablePool).options?.connectionString !==
      connectionString ||
    process.env.M6C_ISOLATED_TEST_ROOT !== marker.socketDirectory
  ) {
    throw unsafeTarget("unexpected initial pool configuration");
  }
  let checked = 0;
  // pg-pool awaits this callback before issuing a new client, including parallel reservations.
  Object.defineProperty(pool.options, "onConnect", {
    value: async (client: QueryablePool) => {
      if (Date.parse(marker.expiresAt) <= Date.now())
        throw unsafeTarget("expired run");
      await checkLiveConnection(client, marker);
      checkedClients.add(client);
      checked++;
    },
  });
  Object.freeze(pool.options);
  guardedPools.add(pool);
  process.once("exit", () => {
    if (checked)
      console.log(`Verified private PostgreSQL connections: ${checked}`);
  });
}
export function hasVerifiedIdentity(client: object) {
  return checkedClients.has(client);
}

export async function assertIsolatedTestDatabase(
  pool: unknown,
  env: TestEnvironment = process.env,
): Promise<void> {
  const queryablePool = pool as QueryablePool;
  const { marker, connectionString } = loadAndValidateMarker(env);
  const configuredPool = queryablePool.options?.connectionString;
  if (configuredPool !== connectionString) {
    throw unsafeTarget(
      "the database pool is not bound to the harness connection",
    );
  }

  if (env === process.env && !guardedPools.has(queryablePool))
    throw unsafeTarget("test harness preload required");
  await checkLiveConnection(queryablePool, marker);
}

async function checkLiveConnection(
  queryablePool: QueryablePool,
  marker: IsolatedTestDatabaseMarker,
) {
  const identity = await queryablePool.query<DatabaseIdentity>(`
    SELECT current_database() AS "database",
           (SELECT oid FROM pg_database WHERE datname = current_database())::text AS "databaseOid",
           (SELECT system_identifier::text FROM pg_control_system()) AS "systemIdentifier",
           current_setting('data_directory') AS "dataDirectory",
           current_setting('unix_socket_directories') AS "socketDirectories",
           inet_server_addr()::text AS address,
           current_setting('port') AS port,
           current_user AS "user",
           current_setting('application_name') AS "applicationName" WHERE current_setting('listen_addresses') = ''
  `);
  const actual = identity.rows[0];
  if (
    !actual ||
    actual.database !== marker.database ||
    actual.databaseOid !== marker.databaseOid ||
    actual.systemIdentifier !== marker.systemIdentifier ||
    resolve(actual.dataDirectory) !== resolve(marker.dataDirectory) ||
    !actual.socketDirectories
      .split(",")
      .map((item) => resolve(item.trim()))
      .includes(resolve(marker.socketDirectory)) ||
    actual.address !== null ||
    actual.port !== String(marker.port) ||
    actual.user !== marker.user ||
    actual.applicationName !== marker.applicationName
  ) {
    throw unsafeTarget(
      "the live PostgreSQL connection identity does not match the marker",
    );
  }

  const markerResult = await queryablePool.query<DatabaseMarkerRow>(
    `SELECT run_id AS "runId",
            nonce,
            database_name AS "database",
            database_oid AS "databaseOid",
            system_identifier AS "systemIdentifier",
            owner_uid AS "ownerUid"
       FROM public.${MARKER_TABLE}
      WHERE singleton = true`,
  );
  const databaseMarker = markerResult.rows[0];
  if (
    !databaseMarker ||
    databaseMarker.runId !== marker.runId ||
    databaseMarker.nonce !== marker.nonce ||
    databaseMarker.database !== marker.database ||
    databaseMarker.databaseOid !== marker.databaseOid ||
    databaseMarker.systemIdentifier !== marker.systemIdentifier ||
    Number(databaseMarker.ownerUid) !== marker.ownerUid
  ) {
    throw unsafeTarget("the database ownership marker does not match");
  }
}

export { loadAndValidateMarker as validateIsolatedTestDatabaseConfiguration };
