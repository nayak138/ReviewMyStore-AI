import { pool } from "@workspace/db";

const errors: string[] = [];
try {
  const enumResult = await pool.query<{ name: string; labels: string[] }>(`
    SELECT t.typname AS name,
           array_agg(e.enumlabel ORDER BY e.enumsortorder)::text[] AS labels
    FROM pg_type t
    JOIN pg_enum e ON t.oid = e.enumtypid
    WHERE t.typname IN (
      'user_role', 'cafe_profile_status', 'cafe_team_permission',
      'cafe_invitation_status'
    )
    GROUP BY t.typname
  `);
  const enums = new Map(enumResult.rows.map((row) => [row.name, row.labels]));
  for (const [name, expected] of [
    ["cafe_profile_status", ["DRAFT", "PUBLISHED"]],
    ["cafe_team_permission", ["VIEW", "MANAGE"]],
    ["cafe_invitation_status", ["PENDING", "ACCEPTED", "REVOKED", "EXPIRED"]],
  ] as const) {
    if (JSON.stringify(enums.get(name)) !== JSON.stringify(expected)) {
      errors.push(`enum ${name} is missing or has unexpected labels`);
    }
  }
  if (!enums.get("user_role")?.includes("CAFE_TEAM_MEMBER")) {
    errors.push("user_role is missing CAFE_TEAM_MEMBER");
  }

  const tables = [
    "cafe_restaurant_profiles",
    "cafe_restaurant_memberships",
    "cafe_restaurant_invitations",
  ];
  const tableResult = await pool.query<{ table_name: string; count: string }>(
    `SELECT table_name, count(*)::text AS count
     FROM information_schema.tables
     WHERE table_schema = 'public' AND table_name = ANY($1::text[])
     GROUP BY table_name`,
    [tables],
  );
  const present = new Set(tableResult.rows.map((row) => row.table_name));
  for (const table of tables) {
    if (!present.has(table)) errors.push(`missing table ${table}`);
  }

  const requiredColumns: Record<string, string[]> = {
    cafe_restaurant_profiles: [
      "id",
      "organization_id",
      "business_id",
      "slug",
      "display_name",
      "description",
      "brand_color",
      "guest_theme",
      "welcome_message",
      "logo_object_path",
      "cover_object_path",
      "x_url",
      "youtube_url",
      "features",
      "status",
      "published_snapshot",
      "published_at",
      "created_at",
      "updated_at",
    ],
    cafe_restaurant_memberships: [
      "id",
      "organization_id",
      "profile_id",
      "user_id",
      "permission",
      "removed_at",
      "created_at",
      "updated_at",
    ],
    cafe_restaurant_invitations: [
      "id",
      "organization_id",
      "profile_id",
      "invited_by_user_id",
      "email",
      "invited_name",
      "token_hash",
      "status",
      "permission",
      "expires_at",
      "accepted_at",
      "revoked_at",
      "delivery_status",
      "delivery_error",
      "last_resent_at",
      "created_at",
      "updated_at",
    ],
  };
  const columns = await pool.query<{ table_name: string; column_name: string }>(
    `SELECT table_name, column_name FROM information_schema.columns
     WHERE table_schema = 'public' AND table_name = ANY($1::text[])`,
    [tables],
  );
  const actualColumns = new Set(
    columns.rows.map((row) => `${row.table_name}.${row.column_name}`),
  );
  for (const [table, names] of Object.entries(requiredColumns)) {
    for (const column of names) {
      if (!actualColumns.has(`${table}.${column}`)) {
        errors.push(`missing column ${table}.${column}`);
      }
    }
  }

  const requiredIndexes = [
    "cafe_restaurant_profiles_slug_uidx",
    "cafe_restaurant_profiles_business_uidx",
    "cafe_restaurant_profiles_organization_idx",
    "cafe_restaurant_memberships_profile_user_uidx",
    "cafe_restaurant_memberships_organization_idx",
    "cafe_restaurant_memberships_user_idx",
    "cafe_restaurant_memberships_active_profile_idx",
    "cafe_restaurant_invitations_profile_idx",
    "cafe_restaurant_invitations_organization_idx",
    "cafe_restaurant_invitations_email_idx",
    "cafe_restaurant_invitations_pending_email_profile_uidx",
  ];
  const indexes = await pool.query<{ indexname: string }>(`
    SELECT indexname FROM pg_indexes WHERE schemaname = 'public'
      AND indexname LIKE 'cafe_restaurant_%'
  `);
  const actualIndexes = new Set(indexes.rows.map((row) => row.indexname));
  for (const index of requiredIndexes) {
    if (!actualIndexes.has(index)) errors.push(`missing index ${index}`);
  }

  const foreignKeys = await pool.query<{
    source_table: string;
    target_table: string;
    source_columns: string[];
    target_columns: string[];
    delete_action: string;
    validated: boolean;
  }>(
    `
    SELECT source.relname AS source_table,
           target.relname AS target_table,
           ARRAY(
             SELECT source_column.attname
             FROM unnest(constraint_row.conkey) WITH ORDINALITY AS key(attnum, position)
             JOIN pg_attribute source_column
               ON source_column.attrelid = source.oid AND source_column.attnum = key.attnum
             ORDER BY key.position
           ) AS source_columns,
           ARRAY(
             SELECT target_column.attname
             FROM unnest(constraint_row.confkey) WITH ORDINALITY AS key(attnum, position)
             JOIN pg_attribute target_column
               ON target_column.attrelid = target.oid AND target_column.attnum = key.attnum
             ORDER BY key.position
           ) AS target_columns,
           constraint_row.confdeltype AS delete_action,
           constraint_row.convalidated AS validated
    FROM pg_constraint constraint_row
    JOIN pg_class source ON source.oid = constraint_row.conrelid
    JOIN pg_class target ON target.oid = constraint_row.confrelid
    WHERE constraint_row.contype = 'f'
      AND source.relname = ANY($1::text[])
  `,
    [tables],
  );
  const requiredForeignKeys = [
    ["cafe_restaurant_profiles", "organization_id", "organizations", "c"],
    ["cafe_restaurant_profiles", "business_id", "businesses", "c"],
    ["cafe_restaurant_memberships", "organization_id", "organizations", "c"],
    [
      "cafe_restaurant_memberships",
      "profile_id",
      "cafe_restaurant_profiles",
      "c",
    ],
    ["cafe_restaurant_memberships", "user_id", "users", "c"],
    ["cafe_restaurant_invitations", "organization_id", "organizations", "c"],
    [
      "cafe_restaurant_invitations",
      "profile_id",
      "cafe_restaurant_profiles",
      "c",
    ],
    ["cafe_restaurant_invitations", "invited_by_user_id", "users", "r"],
  ] as const;
  for (const [
    source,
    sourceColumn,
    target,
    deleteAction,
  ] of requiredForeignKeys) {
    const constraint = foreignKeys.rows.find(
      (row) =>
        row.source_table === source &&
        row.target_table === target &&
        JSON.stringify(row.source_columns) === JSON.stringify([sourceColumn]) &&
        JSON.stringify(row.target_columns) === JSON.stringify(["id"]) &&
        row.delete_action === deleteAction &&
        row.validated,
    );
    if (!constraint) {
      errors.push(
        `missing or invalid foreign key from ${source}.${sourceColumn} to ${target}.id`,
      );
    }
  }

  if (errors.length) {
    process.stderr.write(
      `Cafe/Restaurant schema readiness check FAILED:\n${errors.map((error) => `- ${error}`).join("\n")}\n`,
    );
    process.exitCode = 1;
  } else {
    process.stdout.write(
      "Cafe/Restaurant schema readiness check PASSED (development database).\n",
    );
  }
} finally {
  await pool.end();
}
