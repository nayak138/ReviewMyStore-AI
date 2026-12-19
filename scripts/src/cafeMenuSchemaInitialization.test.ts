import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { pool } from "@workspace/db";
import { test } from "node:test";
import { ensureCafeMenuSchema } from "./cafeMenuSchema.js";
import { verifyCafeMenuSchema } from "./verifyCafeMenuSchema.js";

interface HarnessMarker {
  database: string;
  databaseOid: string;
  systemIdentifier: string;
  dataDirectory: string;
  socketDirectory: string;
  port: number;
  user: string;
  applicationName: string;
  runId: string;
  nonce: string;
}

test(
  "fresh and repeated café menu initialization preserve constraints and existing rows",
  { timeout: 60_000 },
  async () => {
    const markerPath = process.env.M6C_ISOLATED_TEST_MARKER;
    assert.ok(
      markerPath,
      "only the isolated PostgreSQL harness may run this test",
    );
    const marker = JSON.parse(
      readFileSync(markerPath, "utf8"),
    ) as HarnessMarker;

    // The isolated test preload verifies this pool's cluster and marker before
    // any checkout. Read the ownership row again before the first schema write.
    const identity = await pool.query<{
      database: string;
      databaseOid: string;
      systemIdentifier: string;
      dataDirectory: string;
      socketDirectories: string;
      address: string | null;
      port: string;
      user: string;
      applicationName: string;
    }>(`
      SELECT current_database() AS database,
             (SELECT oid FROM pg_database WHERE datname = current_database())::text AS "databaseOid",
             (SELECT system_identifier::text FROM pg_control_system()) AS "systemIdentifier",
             current_setting('data_directory') AS "dataDirectory",
             current_setting('unix_socket_directories') AS "socketDirectories",
             inet_server_addr()::text AS address,
             current_setting('port') AS port,
             current_user AS "user",
             current_setting('application_name') AS "applicationName"
    `);
    const connected = identity.rows[0];
    assert.ok(connected);
    assert.equal(connected.database, marker.database);
    assert.equal(connected.databaseOid, marker.databaseOid);
    assert.equal(connected.systemIdentifier, marker.systemIdentifier);
    assert.equal(connected.dataDirectory, marker.dataDirectory);
    assert.equal(connected.socketDirectories, marker.socketDirectory);
    assert.equal(connected.address, null);
    assert.equal(connected.port, String(marker.port));
    assert.equal(connected.user, marker.user);
    assert.equal(connected.applicationName, marker.applicationName);

    const ownership = await pool.query<{
      runId: string;
      nonce: string;
      databaseName: string;
      databaseOid: string;
      systemIdentifier: string;
    }>(`
      SELECT run_id AS "runId", nonce, database_name AS "databaseName",
             database_oid AS "databaseOid", system_identifier AS "systemIdentifier"
        FROM public.m6c_test_owner_marker
       WHERE singleton = true
    `);
    assert.deepEqual(ownership.rows[0], {
      runId: marker.runId,
      nonce: marker.nonce,
      databaseName: marker.database,
      databaseOid: marker.databaseOid,
      systemIdentifier: marker.systemIdentifier,
    });

    const existingMenuTables = await pool.query<{ table_name: string }>(`
      SELECT table_name
      FROM information_schema.tables
      WHERE table_schema = 'public'
        AND table_name LIKE 'cafe_restaurant_menu_%'
    `);
    assert.equal(
      existingMenuTables.rows.length,
      0,
      "fresh fixture starts without menu tables",
    );

    const statements: string[] = [];
    const tracedPool = {
      query: async (text: string, values?: unknown[]) => {
        statements.push(text);
        return pool.query(text, values as never);
      },
    } as unknown as typeof pool;
    await ensureCafeMenuSchema(tracedPool);
    await verifyCafeMenuSchema(pool);

    const specialUniqueIndexPosition = statements.findIndex((statement) =>
      statement.includes("cafe_restaurant_chef_specials_profile_id_uidx"),
    );
    const specialForeignKeyPosition = statements.findIndex((statement) =>
      statement.includes(
        "cafe_restaurant_chef_special_items_profile_special_fk",
      ),
    );
    assert.ok(specialUniqueIndexPosition >= 0);
    assert.ok(specialForeignKeyPosition > specialUniqueIndexPosition);

    const profileIds = [
      `schema-profile-a-${marker.runId}`,
      `schema-profile-b-${marker.runId}`,
    ];
    await pool.query(
      `INSERT INTO public.cafe_restaurant_profiles (id) VALUES ($1), ($2)`,
      profileIds,
    );
    const [category] = (
      await pool.query<{ id: string }>(
        `INSERT INTO public.cafe_restaurant_menu_categories (profile_id, name)
         VALUES ($1, 'Existing fixture category') RETURNING id`,
        [profileIds[0]],
      )
    ).rows;
    const [item] = (
      await pool.query<{ id: string }>(
        `INSERT INTO public.cafe_restaurant_menu_items (profile_id, category_id, name)
         VALUES ($1, $2, 'Existing fixture item') RETURNING id`,
        [profileIds[0], category.id],
      )
    ).rows;
    const [special] = (
      await pool.query<{ id: string }>(
        `INSERT INTO public.cafe_restaurant_chef_specials (profile_id, starts_at, ends_at)
         VALUES ($1, now(), now() + interval '1 hour') RETURNING id`,
        [profileIds[0]],
      )
    ).rows;

    await assert.rejects(
      pool.query(
        `INSERT INTO public.cafe_restaurant_chef_special_items
          (profile_id, special_id, item_id)
         VALUES ($1, $2, $3)`,
        [profileIds[1], special.id, item.id],
      ),
      (error: unknown) =>
        typeof error === "object" &&
        error !== null &&
        "code" in error &&
        error.code === "23503",
      "the composite foreign key must reject cross-profile references",
    );

    const failureExecutor = {
      query: async (text: string) => {
        if (text.includes("cafe_restaurant_chef_specials_profile_id_uidx")) {
          throw new Error("synthetic SQL error");
        }
        return { rows: [] };
      },
    } as unknown as typeof pool;
    await assert.rejects(
      ensureCafeMenuSchema(failureExecutor),
      /synthetic SQL error/,
      "schema SQL errors must propagate to the command caller",
    );

    const [persistedCategory] = (
      await pool.query<{ name: string }>(
        `SELECT name FROM public.cafe_restaurant_menu_categories WHERE id = $1`,
        [category.id],
      )
    ).rows;
    assert.equal(persistedCategory?.name, "Existing fixture category");

    // Re-run against an existing populated schema to prove idempotency and
    // compatibility without dropping or rebuilding any database objects.
    await ensureCafeMenuSchema(pool);
    await verifyCafeMenuSchema(pool);
    const persistedRows = await pool.query<{ count: string }>(
      `SELECT count(*)::text AS count
         FROM public.cafe_restaurant_menu_categories
        WHERE id = $1`,
      [category.id],
    );
    assert.equal(persistedRows.rows[0]?.count, "1");
  },
);
