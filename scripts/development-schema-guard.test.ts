import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import {
  VERIFIED_DEVELOPMENT_DATABASE,
  assertDevelopmentSchemaWriteAllowed,
  runGuardedDevelopmentSchemaWrite,
} from "./cafe-menu-import-identity";

const scriptsDir = dirname(fileURLToPath(import.meta.url));

const VALID_DEV_URL = `postgres://postgres:dev@${VERIFIED_DEVELOPMENT_DATABASE.connectionHost}:5432/${VERIFIED_DEVELOPMENT_DATABASE.name}`;

type IdentityRow = {
  name: string;
  oid: string;
  system_identifier: string;
  server_version: string;
};

const VALID_IDENTITY_ROW: IdentityRow = {
  name: VERIFIED_DEVELOPMENT_DATABASE.name,
  oid: VERIFIED_DEVELOPMENT_DATABASE.oid,
  system_identifier: VERIFIED_DEVELOPMENT_DATABASE.systemIdentifier,
  server_version: "16.10",
};

function createMockPool(rows: IdentityRow[] = [VALID_IDENTITY_ROW]) {
  const queries: string[] = [];
  const pool = {
    async query<R = Record<string, string>>(sql: string): Promise<{ rows: R[] }> {
      queries.push(sql);
      return { rows: rows as unknown as R[] };
    },
  };
  return { pool, queries };
}

test("rejects NODE_ENV=production before issuing any database query or mutation", async () => {
  const { pool, queries } = createMockPool();
  let mutated = false;

  await assert.rejects(
    () =>
      runGuardedDevelopmentSchemaWrite(
        pool,
        {
          scriptName: "Test schema setup",
          env: { NODE_ENV: "production", DATABASE_URL: VALID_DEV_URL },
        },
        async () => {
          mutated = true;
          await pool.query("CREATE TABLE should_never_run (id text)");
        },
      ),
    /development-only/i,
  );

  assert.equal(mutated, false);
  assert.equal(queries.length, 0);
});

test("rejects REPLIT_DEPLOYMENT=1 before issuing any database query or mutation", async () => {
  const { pool, queries } = createMockPool();
  let mutated = false;

  await assert.rejects(
    () =>
      runGuardedDevelopmentSchemaWrite(
        pool,
        {
          scriptName: "Test schema setup",
          env: {
            NODE_ENV: "development",
            REPLIT_DEPLOYMENT: "1",
            DATABASE_URL: VALID_DEV_URL,
          },
        },
        async () => {
          mutated = true;
          await pool.query("ALTER TABLE should_never_run ADD COLUMN x text");
        },
      ),
    /development-only/i,
  );

  assert.equal(mutated, false);
  assert.equal(queries.length, 0);
});

for (const [label, databaseUrl, pattern] of [
  ["missing DATABASE_URL", undefined, /DATABASE_URL is missing/i],
  ["blank DATABASE_URL", "   ", /DATABASE_URL is missing/i],
  ["unparseable DATABASE_URL", "not-a-valid-url", /DATABASE_URL is malformed/i],
  [
    "non-postgres protocol",
    "https://helium/heliumdb",
    /must use postgres:\/\/ or postgresql:\/\//i,
  ],
  [
    "missing database path",
    "postgres://postgres:dev@helium:5432/",
    /must include both a host and a database name/i,
  ],
] as const) {
  test(`rejects ${label} before any database query or mutation`, async () => {
    const { pool, queries } = createMockPool();
    let mutated = false;

    await assert.rejects(
      () =>
        runGuardedDevelopmentSchemaWrite(
          pool,
          {
            scriptName: "Test schema setup",
            env: databaseUrl === undefined ? {} : { DATABASE_URL: databaseUrl },
          },
          async () => {
            mutated = true;
            await pool.query("CREATE TABLE should_never_run (id text)");
          },
        ),
      pattern,
    );

    assert.equal(mutated, false);
    assert.equal(queries.length, 0);
  });
}

for (const [label, databaseUrl, rows, expectedMismatch] of [
  [
    "wrong database name",
    VALID_DEV_URL,
    [{ ...VALID_IDENTITY_ROW, name: "production_db" }],
    /database name "production_db"/i,
  ],
  [
    "wrong database OID",
    VALID_DEV_URL,
    [{ ...VALID_IDENTITY_ROW, oid: "99999" }],
    /database OID "99999"/i,
  ],
  [
    "wrong cluster system identifier",
    VALID_DEV_URL,
    [{ ...VALID_IDENTITY_ROW, system_identifier: "1111111111111111111" }],
    /system identifier does not match/i,
  ],
  [
    "wrong connection host",
    "postgres://postgres:prod@ep-live-prod.neon.tech:5432/heliumdb",
    [VALID_IDENTITY_ROW],
    /connection host "ep-live-prod\.neon\.tech"/i,
  ],
  [
    "mismatched DATABASE_URL database name",
    "postgres://postgres:dev@helium:5432/otherdb",
    [VALID_IDENTITY_ROW],
    /DATABASE_URL database does not match/i,
  ],
  [
    "empty identity query result",
    VALID_DEV_URL,
    [],
    /not the verified Development database/i,
  ],
] as const) {
  test(`rejects database identity mismatch (${label}) before any mutation`, async () => {
    const { pool, queries } = createMockPool([...rows]);
    let mutated = false;

    await assert.rejects(
      () =>
        runGuardedDevelopmentSchemaWrite(
          pool,
          {
            scriptName: "Test schema setup",
            env: { DATABASE_URL: databaseUrl },
          },
          async () => {
            mutated = true;
            await pool.query("CREATE TABLE should_never_run (id text)");
          },
        ),
      expectedMismatch,
    );

    assert.equal(mutated, false);
    assert.equal(queries.length, 1, "only the read-only identity check may run");
    assert.match(queries[0], /^\s*SELECT\s+current_database\(\)/i);
  });
}

test("allows verified Development identity even when workspace sets REPLIT_ENVIRONMENT=production", async () => {
  const { pool, queries } = createMockPool([VALID_IDENTITY_ROW]);
  let mutated = false;

  const result = await runGuardedDevelopmentSchemaWrite(
    pool,
    {
      scriptName: "Test schema setup",
      env: {
        REPLIT_ENVIRONMENT: "production",
        DATABASE_URL: VALID_DEV_URL,
      },
    },
    async (identity) => {
      mutated = true;
      await pool.query("CREATE TABLE IF NOT EXISTS noop_test (id text)");
      return identity;
    },
  );

  assert.equal(mutated, true);
  assert.equal(result.name, VERIFIED_DEVELOPMENT_DATABASE.name);
  assert.equal(result.oid, VERIFIED_DEVELOPMENT_DATABASE.oid);
  assert.equal(
    result.systemIdentifier,
    VERIFIED_DEVELOPMENT_DATABASE.systemIdentifier,
  );
  assert.equal(queries.length, 2);
});

test("assertDevelopmentSchemaWriteAllowed returns verified identity for postgresql:// URL", async () => {
  const { pool } = createMockPool([VALID_IDENTITY_ROW]);
  const identity = await assertDevelopmentSchemaWriteAllowed(pool, {
    scriptName: "Test schema setup",
    env: {
      DATABASE_URL: `postgresql://postgres:dev@${VERIFIED_DEVELOPMENT_DATABASE.connectionHost}/${VERIFIED_DEVELOPMENT_DATABASE.name}`,
    },
  });
  assert.equal(identity.connectionHost, VERIFIED_DEVELOPMENT_DATABASE.connectionHost);
  assert.equal(identity.connectionDatabase, VERIFIED_DEVELOPMENT_DATABASE.name);
});

test("post-merge.sh excludes obsolete cleanup-legacy-redirect-columns and guards all DB-writing scripts", () => {
  const postMerge = readFileSync(resolve(scriptsDir, "post-merge.sh"), "utf8");
  assert.doesNotMatch(postMerge, /cleanup-legacy-redirect-columns/);

  const guardedScripts = [
    "ensure-social-media-provider-teams.ts",
    "ensure-shared-provider-usage-schema.ts",
    "ensure-api-test-schema.ts",
    "ensure-product-offer-settings-schema.ts",
    "ensure-team-schema.ts",
    "ensure-business-subscription-schema.ts",
    "src/ensure-platform-business-schema.ts",
    "cleanup-legacy-redirect-columns.ts",
  ];

  for (const relPath of guardedScripts) {
    const source = readFileSync(resolve(scriptsDir, relPath), "utf8");
    const guardIndex = source.indexOf("assertDevelopmentSchemaWriteAllowed(");
    assert.ok(
      guardIndex >= 0,
      `${relPath} must call assertDevelopmentSchemaWriteAllowed`,
    );

    const firstMutationMatch = source.match(/\bpool\.(query|connect)\s*\(/);
    assert.ok(firstMutationMatch && firstMutationMatch.index !== undefined);
    assert.ok(
      guardIndex < firstMutationMatch.index,
      `${relPath} must run assertDevelopmentSchemaWriteAllowed before its first pool.${firstMutationMatch[1]} call`,
    );
  }
});

test("verify-team-schema.ts remains read-only and usable for post-Publish checks", () => {
  const source = readFileSync(resolve(scriptsDir, "verify-team-schema.ts"), "utf8");
  assert.doesNotMatch(
    source,
    /\b(CREATE|ALTER|DROP|INSERT|UPDATE|DELETE|TRUNCATE)\b/,
  );
  assert.doesNotMatch(source, /assertDevelopmentSchemaWriteAllowed/);
});

const POST_MERGE_DB_WRITING_SCRIPTS = [
  "ensure-social-media-provider-teams.ts",
  "ensure-shared-provider-usage-schema.ts",
  "ensure-api-test-schema.ts",
  "ensure-product-offer-settings-schema.ts",
  "ensure-team-schema.ts",
  "ensure-business-subscription-schema.ts",
  "src/ensure-platform-business-schema.ts",
];

for (const relPath of POST_MERGE_DB_WRITING_SCRIPTS) {
  test(`${relPath} rejects REPLIT_DEPLOYMENT=1 in an isolated process without touching any DB`, () => {
    const res = spawnSync("pnpm", ["exec", "tsx", relPath], {
      cwd: scriptsDir,
      env: {
        ...process.env,
        NODE_ENV: "development",
        REPLIT_DEPLOYMENT: "1",
        DATABASE_URL: "postgres://user:pass@prod.example.invalid:5432/proddb",
      },
      encoding: "utf8",
      timeout: 30_000,
    });

    assert.notEqual(res.status, 0, `${relPath} must exit non-zero in REPLIT_DEPLOYMENT=1`);
    assert.match(
      `${res.stdout}\n${res.stderr}`,
      /development-only/i,
      `${relPath} must report development-only rejection`,
    );
  });
}

test("ensure-team-schema.ts rejects NODE_ENV=production in an isolated process without touching any DB", () => {
  const res = spawnSync("pnpm", ["exec", "tsx", "ensure-team-schema.ts"], {
    cwd: scriptsDir,
    env: {
      ...process.env,
      NODE_ENV: "production",
      REPLIT_DEPLOYMENT: "",
      DATABASE_URL: "postgres://user:pass@prod.example.invalid:5432/proddb",
    },
    encoding: "utf8",
    timeout: 30_000,
  });

  assert.notEqual(res.status, 0);
  assert.match(`${res.stdout}\n${res.stderr}`, /development-only/i);
});
