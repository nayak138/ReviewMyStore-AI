import assert from "node:assert/strict";
import {
  mkdtempSync,
  mkdirSync,
  rmSync,
  writeFileSync,
  chmodSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import {
  assertIsolatedTestDatabase,
  validateIsolatedTestDatabaseConfiguration,
  type IsolatedTestDatabaseMarker,
} from "./isolatedTestDatabase.js";

const uid = process.getuid?.() ?? -1;

function makeValidTarget() {
  const root = mkdtempSync(join(tmpdir(), "m6c-guard-"));
  chmodSync(root, 0o700);
  mkdirSync(join(root, "data"), { mode: 0o700 });
  const runId = "4dfb1381-c242-43c2-9f34-37a855c36d79";
  const marker: IsolatedTestDatabaseMarker = {
    format: "m6c-isolated-postgres-v1",
    runId,
    database: "m6c_test_fixture",
    databaseOid: "16390",
    systemIdentifier: "7123456789012345678",
    dataDirectory: join(root, "data"),
    socketDirectory: root,
    port: 55432,
    user: "runner",
    ownerUid: uid,
    applicationName: `m6c-test-${runId.slice(0, 8)}`,
    nonce: "a".repeat(64),
    expiresAt: new Date(Date.now() + 60_000).toISOString(),
  };
  const markerPath = join(root, "owner.json");
  writeFileSync(markerPath, JSON.stringify(marker), { mode: 0o600 });
  chmodSync(markerPath, 0o600);
  const connectionString = `postgresql:///m6c_test_fixture?host=${encodeURIComponent(root)}&port=55432&user=runner&application_name=${marker.applicationName}`;
  const env: NodeJS.ProcessEnv = {
    NODE_ENV: "test",
    DATABASE_URL: connectionString,
    M6C_ISOLATED_TEST_MARKER: markerPath,
  };
  return { root, marker, markerPath, connectionString, env };
}

function removeTarget(root: string) {
  rmSync(root, { recursive: true, force: true });
}

test("rejects missing marker before querying a database", async () => {
  const target = makeValidTarget();
  let queries = 0;
  try {
    await assert.rejects(
      assertIsolatedTestDatabase(
        {
          options: { connectionString: target.connectionString },
          query: async () => {
            queries += 1;
            return { rows: [] };
          },
        },
        { ...target.env, M6C_ISOLATED_TEST_MARKER: undefined },
      ),
      /ownership marker is missing/,
    );
    assert.equal(
      queries,
      0,
      "unsafe configurations must be rejected before connecting",
    );
  } finally {
    removeTarget(target.root);
  }
});

test("rejects an arbitrary database URL even when NODE_ENV is test", () => {
  const target = makeValidTarget();
  try {
    assert.throws(
      () =>
        validateIsolatedTestDatabaseConfiguration({
          ...target.env,
          DATABASE_URL: "postgresql://user:password@shared-db.example.test/app",
        }),
      /does not match the private harness socket/,
    );
  } finally {
    removeTarget(target.root);
  }
});

test("rejects Development and Production targets before querying", async () => {
  const target = makeValidTarget();
  let queries = 0;
  try {
    for (const url of [
      "postgresql://runner@helium/heliumdb",
      "postgresql://runner@production-db.example.test/production",
    ]) {
      await assert.rejects(
        assertIsolatedTestDatabase(
          {
            options: { connectionString: url },
            query: async () => {
              queries += 1;
              return { rows: [] };
            },
          },
          { ...target.env, DATABASE_URL: url },
        ),
        /does not match the private harness socket/,
      );
    }
    assert.equal(
      queries,
      0,
      "Development and Production targets must never be queried",
    );
  } finally {
    removeTarget(target.root);
  }
});

test("rejects deployed processes even if they carry a valid marker", async () => {
  const target = makeValidTarget();
  let queries = 0;
  try {
    await assert.rejects(
      assertIsolatedTestDatabase(
        {
          options: { connectionString: target.connectionString },
          query: async () => {
            queries += 1;
            return { rows: [] };
          },
        },
        { ...target.env, REPLIT_DEPLOYMENT: "1" },
      ),
      /deployed processes are forbidden/,
    );
    assert.equal(queries, 0);
  } finally {
    removeTarget(target.root);
  }
});

test("rejects a pool bound to a different URL before querying", async () => {
  const target = makeValidTarget();
  let queries = 0;
  try {
    await assert.rejects(
      assertIsolatedTestDatabase(
        {
          options: { connectionString: "postgresql://wrong@other.test/other" },
          query: async () => {
            queries += 1;
            return { rows: [] };
          },
        },
        target.env,
      ),
      /pool is not bound to the harness connection/,
    );
    assert.equal(queries, 0);
  } finally {
    removeTarget(target.root);
  }
});

test("rejects an expired marker before querying", async () => {
  const target = makeValidTarget();
  let queries = 0;
  try {
    const expired = {
      ...target.marker,
      expiresAt: new Date(Date.now() - 60_000).toISOString(),
    };
    writeFileSync(target.markerPath, JSON.stringify(expired), { mode: 0o600 });
    chmodSync(target.markerPath, 0o600);
    await assert.rejects(
      assertIsolatedTestDatabase(
        {
          options: { connectionString: target.connectionString },
          query: async () => {
            queries += 1;
            return { rows: [] };
          },
        },
        target.env,
      ),
      /stale or malformed/,
    );
    assert.equal(queries, 0);
  } finally {
    removeTarget(target.root);
  }
});

test("rejects a mismatched live cluster identity without allowing writes", async () => {
  const target = makeValidTarget();
  let queries = 0;
  let writes = 0;
  try {
    await assert.rejects(
      (async () => {
        await assertIsolatedTestDatabase(
          {
            options: { connectionString: target.connectionString },
            query: async <T extends object>(sql: string) => {
              queries += 1;
              assert.match(sql, /pg_control_system/);
              return {
                rows: [
                  {
                    database: target.marker.database,
                    databaseOid: target.marker.databaseOid,
                    systemIdentifier: "9999999999999999999",
                    dataDirectory: target.marker.dataDirectory,
                    socketDirectories: target.root,
                    address: null,
                    port: String(target.marker.port),
                    user: target.marker.user,
                    applicationName: target.marker.applicationName,
                  } as T,
                ],
              };
            },
          },
          target.env,
        );
        writes += 1;
      })(),
      /live PostgreSQL connection identity does not match/,
    );
    assert.equal(
      queries,
      1,
      "identity verification performs one read-only query",
    );
    assert.equal(
      writes,
      0,
      "a failed identity check must stop before test writes",
    );
  } finally {
    removeTarget(target.root);
  }
});

test("missing and mismatched database markers allow only identity reads", async () => {
  const target = makeValidTarget();
  const { marker, env, connectionString } = target;
  try {
    for (const rows of [[], [{ ...marker, nonce: "b".repeat(64) }]]) {
      const reads: string[] = [];
      await assert.rejects(
        assertIsolatedTestDatabase(
          {
            options: { connectionString },
            async query(sql: string) {
              assert.match(sql.trim(), /^SELECT /);
              reads.push(sql);
              return {
                rows:
                  reads.length === 1
                    ? [
                        {
                          ...marker,
                          socketDirectories: target.root,
                          address: null,
                          port: String(marker.port),
                        },
                      ]
                    : rows,
              };
            },
          },
          env,
        ),
        /database ownership marker does not match/,
      );
      assert.equal(reads.length, 2);
    }
  } finally {
    removeTarget(target.root);
  }
});

test("rejects extra connection parameters and non-private marker files", () => {
  const target = makeValidTarget();
  try {
    for (const option of [
      "host=helium",
      "database=other",
      "options=override",
      "hostaddr=127.0.0.1",
    ]) {
      assert.throws(
        () =>
          validateIsolatedTestDatabaseConfiguration({
            ...target.env,
            DATABASE_URL: `${target.connectionString}&${option}`,
          }),
        /private harness socket/,
      );
    }
    chmodSync(target.markerPath, 0o644);
    assert.throws(
      () => validateIsolatedTestDatabaseConfiguration(target.env),
      /permissions/,
    );
  } finally {
    removeTarget(target.root);
  }
});

test("concurrent pool checkouts are verified before use", async () => {
  const { pool } = await import("@workspace/db");
  const { hasVerifiedIdentity } = await import("./isolatedTestDatabase.js");
  await assertIsolatedTestDatabase(pool);
  const clients = await Promise.all(
    Array.from({ length: 4 }, () => pool.connect()),
  );
  try {
    assert.equal(new Set(clients).size, 4);
    for (const client of clients) assert.ok(hasVerifiedIdentity(client));
  } finally {
    for (const client of clients) client.release();
    await pool.end();
  }
});
