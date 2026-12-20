import { randomBytes, randomInt, randomUUID } from "node:crypto";
import { symlinkSync, chmodSync, mkdtempSync, rmSync, writeFileSync, readFileSync } from "node:fs";

import { join, resolve } from "node:path";
import { spawnSync } from "node:child_process";
import type { IsolatedTestDatabaseMarker } from "./isolatedTestDatabase.js";

const apiDirectory = process.cwd();
const workspaceRoot = resolve(apiDirectory, "../..");
const dbDirectory = resolve(workspaceRoot, "lib/db");
const runId = randomUUID();
const port = randomInt(20_000, 60_000);
const database = `m6c_test_${runId.replaceAll("-", "").slice(0, 16)}`;
const user = "m6c_runner";
const applicationName = `m6c-test-${runId.slice(0, 8)}-${randomBytes(4).toString("hex")}`;
const args = new Set(process.argv.slice(2));
const focused = args.has("--surprise-me");
const cafeMenuSchemaInit = args.has("--cafe-menu-schema");
const root = mkdtempSync("/tmp/m6c-api-");
const dataDirectory = join(root, "data");
const socketDirectory = root;
const markerPath = join(root, "owner.json");
const logPath = join(root, "postgres.log");
const markerNonce = randomBytes(32).toString("hex");
let postgresStarted = false;

if (
  process.env.REPLIT_DEPLOYMENT === "1" ||
  process.env.NODE_ENV === "production"
) {
  rmSync(root, { recursive: true, force: true });
  throw new Error(
    "Refusing isolated API tests from a deployed or production process.",
  );
}
if (typeof process.getuid !== "function" || process.getuid() === 0) {
  rmSync(root, { recursive: true, force: true });
  throw new Error(
    "The isolated PostgreSQL harness requires a non-root Unix user.",
  );
}

chmodSync(root, 0o700);

function run(
  command: string,
  commandArgs: string[],
  options: {
    cwd?: string;
    env?: NodeJS.ProcessEnv;
    input?: string;
    maxBuffer?: number;
  } = {},
): string {
  const result = spawnSync(command, commandArgs, {
    cwd: options.cwd ?? apiDirectory,
    env: options.env ?? { PATH: process.env.PATH, LC_ALL: "C" },
    input: options.input,
    encoding: "utf8",
    maxBuffer: options.maxBuffer ?? 32 * 1024 * 1024,
  });
  if (result.error) throw result.error;
  if (result.status !== 0) {
    const output = `${result.stdout ?? ""}${result.stderr ?? ""}`.trim();
    throw new Error(
      `${command} ${commandArgs.join(" ")} failed (exit ${result.status ?? "unknown"}):\n${output}`,
    );
  }
  return result.stdout ?? "";
}

function psqlEnvironment(connectionDatabase = database): NodeJS.ProcessEnv {
  return {
    PATH: process.env.PATH,
    HOME: process.env.HOME,
    PGHOST: socketDirectory,
    PGPORT: String(port),
    PGUSER: user,
    PGDATABASE: connectionDatabase,
    PGAPPNAME: applicationName,
  };
}

function queryPsql(sql: string, connectionDatabase = database): string[] {
  const output = run(
    "psql",
    [
      "--no-psqlrc",
      "--no-align",
      "--tuples-only",
      "--field-separator",
      "\t",
      "--set",
      "ON_ERROR_STOP=1",
      "--command",
      sql,
    ],
    { env: psqlEnvironment(connectionDatabase) },
  );
  return output.trim().split("\t");
}

const localIdentifier = () =>
  run("pg_controldata", [dataDirectory]).match(
    /Database system identifier:\s+(\d+)/,
  )?.[1];
function validateInitialIdentity(expectedDatabase = database): {
  databaseOid: string;
  systemIdentifier: string;
  actualDataDirectory: string;
} {
  const [
    actualDatabase,
    databaseOid,
    systemIdentifier,
    actualDataDirectory,
    socketDirectories,
    serverAddress,
    actualPort,
    actualUser,
    actualApplicationName,
  ] = queryPsql(
    `
    SELECT current_database(),
           (SELECT oid FROM pg_database WHERE datname = current_database())::text,
           (SELECT system_identifier::text FROM pg_control_system()),
           current_setting('data_directory'),
           current_setting('unix_socket_directories'),
           coalesce(inet_server_addr()::text, ''),
           current_setting('port'),
           current_user,
           current_setting('application_name') WHERE current_setting('listen_addresses') = ''
  `,
    expectedDatabase,
  );
  const sockets = (socketDirectories ?? "")
    .split(",")
    .map((value) => resolve(value.trim()));
  if (
    actualDatabase !== expectedDatabase ||
    systemIdentifier !== localIdentifier() ||
    !/^\d+$/.test(databaseOid ?? "") ||
    !/^\d+$/.test(systemIdentifier ?? "") ||
    resolve(actualDataDirectory ?? "") !== resolve(dataDirectory) ||
    !sockets.includes(resolve(socketDirectory)) ||
    serverAddress !== "" ||
    actualPort !== String(port) ||
    actualUser !== user ||
    actualApplicationName !== applicationName
  ) {
    throw new Error(
      "New local PostgreSQL identity did not match the private harness target.",
    );
  }
  return {
    databaseOid: databaseOid!,
    systemIdentifier: systemIdentifier!,
    actualDataDirectory: actualDataDirectory!,
  };
}

function splitSqlStatements(sql: string): string[] {
  const statements: string[] = [];
  let start = 0;
  let quote: "'" | '"' | null = null;
  let dollarTag: string | null = null;
  let lineComment = false;
  let blockCommentDepth = 0;

  for (let index = 0; index < sql.length; index += 1) {
    const char = sql[index];
    const next = sql[index + 1];

    if (lineComment) {
      if (char === "\n") lineComment = false;
      continue;
    }
    if (blockCommentDepth > 0) {
      if (char === "/" && next === "*") {
        blockCommentDepth += 1;
        index += 1;
      } else if (char === "*" && next === "/") {
        blockCommentDepth -= 1;
        index += 1;
      }
      continue;
    }
    if (dollarTag) {
      if (sql.startsWith(dollarTag, index)) {
        index += dollarTag.length - 1;
        dollarTag = null;
      }
      continue;
    }
    if (!quote && char === "-" && next === "-") {
      lineComment = true;
      index += 1;
      continue;
    }
    if (!quote && char === "/" && next === "*") {
      blockCommentDepth = 1;
      index += 1;
      continue;
    }
    if (quote) {
      if (char === quote && next === quote) {
        index += 1;
        continue;
      }
      if (char === quote) quote = null;
      continue;
    }
    if (char === "'" || char === '"') {
      quote = char;
      continue;
    }
    if (char === "$") {
      const match = sql.slice(index).match(/^\$[A-Za-z_0-9]*\$/);
      if (match) {
        dollarTag = match[0];
        index += dollarTag.length - 1;
        continue;
      }
    }
    if (char === ";") {
      const statement = sql.slice(start, index).trim();
      if (statement) statements.push(statement);
      start = index + 1;
    }
  }

  const remainder = sql.slice(start).trim();
  if (remainder) statements.push(remainder);
  if (quote || dollarTag || blockCommentDepth > 0) {
    throw new Error(
      "The exported schema contains an unterminated SQL string or comment.",
    );
  }
  return statements;
}

function orderSchemaStatements(sql: string): {
  sql: string;
  foreignKeyCount: number;
} {
  const statements = splitSqlStatements(sql);
  if (!statements.length)
    throw new Error("The schema exporter returned no SQL.");

  const foreignKeys: string[] = [];
  const otherStatements: string[] = [];
  for (const statement of statements) {
    const isAlteredForeignKey =
      /^\s*ALTER\s+TABLE\b/i.test(statement) &&
      /\bADD\b[\s\S]*\bFOREIGN\s+KEY\b/i.test(statement);
    if (isAlteredForeignKey) {
      foreignKeys.push(statement);
    } else {
      if (/\bREFERENCES\b/i.test(statement)) {
        throw new Error(
          "The isolated test bootstrap will not apply an inline foreign key before its referenced index.",
        );
      }
      otherStatements.push(statement);
    }
  }

  const uniqueIndex = otherStatements.findIndex((statement) =>
    /\bCREATE\s+(?:UNIQUE\s+)?INDEX\b[\s\S]*cafe_restaurant_chef_specials_profile_id_uidx/i.test(
      statement,
    ),
  );
  const dependentForeignKey = foreignKeys.findIndex((statement) =>
    /cafe_restaurant_chef_special_items_profile_special_fk/i.test(statement),
  );
  if (dependentForeignKey >= 0 && uniqueIndex < 0) {
    throw new Error(
      "Required referenced unique index was absent from the exported schema.",
    );
  }

  return {
    sql: [...otherStatements, ...foreignKeys]
      .map((statement) => `${statement};`)
      .join("\n"),
    foreignKeyCount: foreignKeys.length,
  };
}

function testEnvironment(): NodeJS.ProcessEnv {
  const connectionString =
    `postgresql:///${database}?host=${encodeURIComponent(socketDirectory)}` +
    `&port=${port}&user=${encodeURIComponent(user)}` +
    `&application_name=${encodeURIComponent(applicationName)}`;
  return {
    PATH: process.env.PATH,
    HOME: process.env.HOME,
    TMPDIR: process.env.TMPDIR,
    LANG: process.env.LANG,
    LC_ALL: process.env.LC_ALL,
    NODE_ENV: "test",
    DATABASE_URL: connectionString,
    M6C_ISOLATED_TEST_MARKER: markerPath,
    M6C_ISOLATED_TEST_ROOT: root,
    REPLIT_DEV_DOMAIN: "isolated.example.test",
    CLERK_SECRET_KEY: "sk_test_isolated_fixture",
    GOOGLE_MAPS_API_KEY: "isolated-maps-fixture",
    BNDLE_SOCIAL_API: "fixture-only",
    SESSION_SECRET: randomBytes(32).toString("hex"),
    PRIVATE_OBJECT_DIR: "/isolated-test/private",
    PUBLIC_OBJECT_SEARCH_PATHS: "/isolated-test/public",
    PUBLIC_APP_ORIGIN: "http://127.0.0.1",
    SUPER_ADMIN_EMAILS: "isolated-admin@example.test",
  };
}

function stopPostgres(): void {
  if (!postgresStarted) return;
  run("pg_ctl", ["-D", dataDirectory, "-m", "fast", "-w", "stop"], {
    env: { PATH: process.env.PATH, HOME: process.env.HOME },
  });
  postgresStarted = false;
}

let exitCode = 0;
try {
  run("initdb", [
    "--pgdata",
    dataDirectory,
    "--auth-local=trust",
    "--auth-host=reject",
    "--username",
    user,
    "--encoding=UTF8",
    "--no-locale",
  ]);
  chmodSync(dataDirectory, 0o700);
  run(
    "pg_ctl",
    [
      "-D",
      dataDirectory,
      "-l",
      logPath,
      "-o",
      `-k ${socketDirectory} -c listen_addresses='' -p ${port} -c unix_socket_permissions=0700`,
      "-w",
      "start",
    ],
    { env: { PATH: process.env.PATH, HOME: process.env.HOME } },
  );
  postgresStarted = true;
  validateInitialIdentity("postgres");
  run(
    "createdb",
    [
      "--host",
      socketDirectory,
      "--port",
      String(port),
      "--username",
      user,
      database,
    ],
    {
      env: { PATH: process.env.PATH, HOME: process.env.HOME },
    },
  );

  const initialIdentity = validateInitialIdentity();
  const marker: IsolatedTestDatabaseMarker = {
    format: "m6c-isolated-postgres-v1",
    runId,
    database,
    databaseOid: initialIdentity.databaseOid,
    systemIdentifier: initialIdentity.systemIdentifier,
    dataDirectory: initialIdentity.actualDataDirectory,
    socketDirectory,
    port,
    user,
    ownerUid: process.getuid!(),
    applicationName,
    nonce: markerNonce,
    expiresAt: new Date(Date.now() + 4 * 60 * 60 * 1000).toISOString(),
  };

  // Recheck in the very session performing each write, not just a preceding connection.
  const identityGuard = `DO $$ BEGIN
    IF current_database() <> '${database}' OR current_user <> '${user}'
      OR (SELECT oid FROM pg_database WHERE datname = current_database()) <> ${marker.databaseOid}
      OR (SELECT system_identifier::text FROM pg_control_system()) <> '${marker.systemIdentifier}'
      OR current_setting('data_directory') <> '${dataDirectory}'
      OR current_setting('unix_socket_directories') <> '${socketDirectory}'
      OR inet_server_addr() IS NOT NULL OR current_setting('listen_addresses') <> ''
    THEN RAISE EXCEPTION 'Wrong private cluster'; END IF;
  END $$;`;
  const markerSql = `${identityGuard}
    CREATE TABLE m6c_test_owner_marker (
      singleton boolean PRIMARY KEY DEFAULT true CHECK (singleton = true),
      run_id text NOT NULL,
      nonce text NOT NULL,
      database_name text NOT NULL,
      database_oid text NOT NULL,
      system_identifier text NOT NULL,
      owner_uid integer NOT NULL
    );
    INSERT INTO m6c_test_owner_marker
      (singleton, run_id, nonce, database_name, database_oid, system_identifier, owner_uid)
    VALUES
      (true, '${marker.runId}', '${marker.nonce}', '${marker.database}',
       '${marker.databaseOid}', '${marker.systemIdentifier}', ${marker.ownerUid});
  `;
  run(
    "psql",
    ["--no-psqlrc", "--set", "ON_ERROR_STOP=1", "--single-transaction"],
    { env: psqlEnvironment(), input: markerSql },
  );
  writeFileSync(markerPath, JSON.stringify(marker, null, 2), { mode: 0o600 });
  chmodSync(markerPath, 0o600);

  const sanitizedEnvironment = testEnvironment();
  let schemaStatementCount = 0;
  let foreignKeyCount = 0;
  if (cafeMenuSchemaInit) {
    run(
      "psql",
      ["--no-psqlrc", "--set", "ON_ERROR_STOP=1", "--single-transaction"],
      {
        env: psqlEnvironment(),
        input: `${identityGuard}
          DO $$ BEGIN IF NOT EXISTS(SELECT FROM public.m6c_test_owner_marker WHERE nonce = '${markerNonce}' AND run_id = '${runId}')
          THEN RAISE EXCEPTION 'Missing ownership marker'; END IF; END $$;
          CREATE TABLE public.users (id text PRIMARY KEY);
          CREATE TABLE public.cafe_restaurant_profiles (id text PRIMARY KEY);`,
      },
    );
    schemaStatementCount = 2;
  } else {
    const legacy = args.has("--cafe-legacy");
    const legacySchema = join(root, "legacy");
    if (legacy) {
      const archive = join(root,"schema.tar");
      run("git", ["archive","--output",archive,"4b26e0f899d265bf5b9a82b1d9dcc0a6271c74bc","lib/db/src/schema","artifacts/api-server/src/services/redirectService.ts","artifacts/api-server/src/services/scanEventService.ts","artifacts/api-server/src/lib/logger.ts"],{cwd:workspaceRoot});
      run("mkdir",[legacySchema]);
      run("tar",["-xf",archive,"-C",legacySchema]);
      symlinkSync(join(dbDirectory,"node_modules"),join(legacySchema,"node_modules"));
      const oldApi = join(legacySchema,"artifacts/api-server");
      symlinkSync(join(apiDirectory,"node_modules"),join(oldApi,"node_modules"));
      // Bind historical queries to historical columns but reuse the guarded pool.
      writeFileSync(join(oldApi,"db.ts"),`export {db} from "@workspace/db"; export * from "../../lib/db/src/schema/index";`);
      for (const name of ["redirectService","scanEventService"]) {
        const path = join(oldApi,`src/services/${name}.ts`);
        writeFileSync(path,readFileSync(path,"utf8").replace('"@workspace/db"','"../../db"'));
      }
      Object.assign(sanitizedEnvironment,{CAFE_LEGACY_REDIRECT:join(oldApi,"src/services/redirectService.ts")});
    }
    const schemaExport = run(
      "pnpm",
      legacy ? ["exec","drizzle-kit","export","--dialect","postgresql","--schema",join(legacySchema,"lib/db/src/schema/index.ts")] : ["exec", "drizzle-kit", "export", "--config", "./drizzle.config.ts"],
      {
        cwd: dbDirectory,
        env: sanitizedEnvironment,
        maxBuffer: 64 * 1024 * 1024,
      },
    );
    const orderedSchema = orderSchemaStatements(schemaExport);
    if (!/CREATE\s+TABLE/i.test(orderedSchema.sql)) {
      throw new Error("The schema exporter did not produce table definitions.");
    }
    run(
      "psql",
      ["--no-psqlrc", "--set", "ON_ERROR_STOP=1", "--single-transaction"],
      {
        env: psqlEnvironment(),
        input: `${identityGuard}
          DO $$ BEGIN IF NOT EXISTS(SELECT FROM public.m6c_test_owner_marker WHERE nonce = '${markerNonce}' AND run_id = '${runId}')
          THEN RAISE EXCEPTION 'Missing ownership marker'; END IF; END $$;
          ${orderedSchema.sql}`,
      },
    );
    schemaStatementCount = splitSqlStatements(schemaExport).length;
    foreignKeyCount = orderedSchema.foreignKeyCount;
  }
  validateInitialIdentity();

  const testFiles = args.has("--cafe-legacy") || args.has("--cafe-fresh")
    ? ["src/testSupport/cafeMigration.rehearsal.ts"]
    : args.has("--release-payments") ? ["src/services/productOrderService.test.ts"]
    : args.has("--cafe-place-id-repair") ? ["src/testSupport/cafePublishedPlaceIdRepair.test.ts"]
    : args.has("--admin-portal-concurrency") ? [
      "src/routes/adminAccess.test.ts",
      "src/services/adminService.test.ts",
      "src/services/businessUsageService.test.ts",
    ]
    : args.has("--cafe-corrective") ? ["src/routes/cafeRestaurantMenu.test.ts","src/routes/cafeRestaurantSurpriseMe.test.ts","src/services/cafeSurpriseMeLogic.test.ts","src/services/cafeSurpriseMeUsage.test.ts"]
    : args.has("--cafe-independence") ? [
    "src/routes/cafeIndependentOnboarding.test.ts", "src/routes/cafeRestaurant.test.ts",
    "src/services/cafeRestaurantEngagementService.test.ts", "src/services/publicReviewSecurity.test.ts",
    "src/services/reviewGenerationReservationCleanup.test.ts", "src/services/productOrderService.test.ts",
    "src/routes/platformBusinesses.test.ts",
  ] : focused
    ? [
        "src/testSupport/isolatedTestDatabase.test.ts",
        "src/testSupport/blockExternalTestNetwork.test.ts",
        "src/routes/cafeRestaurantSurpriseMe.test.ts",
        "src/services/cafeSurpriseMeUsage.test.ts",
      ]
    : args.has("--cafe-menu")
      ? [
          "src/services/cafeMenuImageOptimization.test.ts",
          "src/routes/cafeRestaurant.test.ts",
          "src/routes/cafeRestaurantMenu.test.ts",
          "src/routes/cafeRestaurantMenuSpreadsheetImport.test.ts",
        ]
      : cafeMenuSchemaInit
        ? ["../../scripts/src/cafeMenuSchemaInitialization.test.ts"]
        : ["src/**/*.test.ts"];
  process.stdout.write(
    cafeMenuSchemaInit
      ? `Isolated empty PostgreSQL verified: ${database} on private socket (baseline tables: ${schemaStatementCount}).\n`
      : `Isolated PostgreSQL verified: ${database} on private socket (schema statements: ${schemaStatementCount}, foreign keys applied last: ${foreignKeyCount}).\n`,
  );
  const testResult = spawnSync(
    "pnpm",
    [
      "exec",
      "tsx",
      "--import",
      "./src/testSupport/blockExternalTestNetwork.ts",
      "--import",
      "./src/testSupport/blockPaidProviders.ts",
      "--import",
      "./src/testSupport/isolatedPreload.ts",
      "--test",
      ...testFiles,
    ],
    {
      cwd: apiDirectory,
      env: args.has("--capture-catalog") ? {...sanitizedEnvironment,CAFE_CAPTURE_CATALOG:"1"} : sanitizedEnvironment,
      stdio: "inherit",
    },
  );

  if (testResult.error) throw testResult.error;
  exitCode = testResult.status ?? 1;
} catch (error) {
  process.stderr.write(
    `${error instanceof Error ? (error.stack ?? error.message) : String(error)}\n`,
  );
  exitCode = 1;
} finally {
  try {
    stopPostgres();
  } catch (error) {
    process.stderr.write(
      `Isolated PostgreSQL shutdown failed: ${String(error)}\n`,
    );
    exitCode = 1;
  }
  if (!postgresStarted) rmSync(root, { recursive: true, force: true });
}

process.exitCode = exitCode;
