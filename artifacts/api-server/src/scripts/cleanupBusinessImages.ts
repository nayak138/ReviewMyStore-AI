import { db, pool } from "@workspace/db";
import { sql } from "drizzle-orm";
import { objectStorageClient } from "../lib/objectStorage";
import { resolveLegacyBusinessImageObjectPath } from "../lib/legacyBusinessImageCleanup";

interface LegacyBusinessImageRow {
  logo_url: string | null;
  cover_image_url: string | null;
}

interface TextColumnRow {
  table_schema: string;
  table_name: string;
  column_name: string;
}

interface CleanupCandidate {
  objectPath: string;
  status: "delete" | "missing" | "shared" | "active-upload";
}

const args = new Set(process.argv.slice(2));
const applyChanges = args.has("--apply");
const confirmed = args.has("--confirm-business-image-cleanup");
const allowedArgs = new Set(["--apply", "--confirm-business-image-cleanup"]);

function assertArgumentsAreSafe(): void {
  for (const arg of args) {
    if (!allowedArgs.has(arg)) {
      throw new Error(`Unknown argument: ${arg}`);
    }
  }
  if (applyChanges !== confirmed) {
    throw new Error(
      "Use no flags for a dry run. To delete eligible objects and clear the legacy columns, pass both --apply and --confirm-business-image-cleanup.",
    );
  }
}

async function assertLegacyColumnsExist(): Promise<void> {
  const result = await db.execute(sql`
    SELECT column_name
    FROM information_schema.columns
    WHERE table_schema = 'public'
      AND table_name = 'businesses'
      AND column_name IN ('logo_url', 'cover_image_url')
  `);
  const columns = new Set(result.rows.map((row) => String(row.column_name)));
  const missing = ["logo_url", "cover_image_url"].filter(
    (column) => !columns.has(column),
  );
  if (missing.length) {
    throw new Error(
      `Cleanup must run before dropping the legacy business image columns; missing: ${missing.join(", ")}.`,
    );
  }
}

async function readLegacyValues(): Promise<LegacyBusinessImageRow[]> {
  const result = await db.execute(sql`
    SELECT logo_url, cover_image_url
    FROM businesses
    WHERE logo_url IS NOT NULL OR cover_image_url IS NOT NULL
  `);
  return result.rows.map((row) => {
    const logoUrl = row.logo_url;
    const coverImageUrl = row.cover_image_url;
    if (
      (logoUrl !== null && typeof logoUrl !== "string") ||
      (coverImageUrl !== null && typeof coverImageUrl !== "string")
    ) {
      throw new Error("A legacy business image value was not text.");
    }
    return { logo_url: logoUrl, cover_image_url: coverImageUrl };
  });
}

async function getSearchableTextColumns(): Promise<TextColumnRow[]> {
  const result = await db.execute(sql`
    SELECT table_schema, table_name, column_name
    FROM information_schema.columns
    WHERE table_schema = 'public'
      AND (
        data_type IN ('text', 'character varying', 'character', 'json', 'jsonb')
        OR data_type = 'ARRAY'
      )
      AND NOT (
        table_name = 'businesses'
        AND column_name IN ('logo_url', 'cover_image_url')
      )
      AND NOT (table_name = 'object_uploads' AND column_name = 'object_path')
    ORDER BY table_schema, table_name, ordinal_position
  `);
  return result.rows.map((row) => {
    const tableSchema = row.table_schema;
    const tableName = row.table_name;
    const columnName = row.column_name;
    if (
      typeof tableSchema !== "string" ||
      typeof tableName !== "string" ||
      typeof columnName !== "string"
    ) {
      throw new Error("The database returned an invalid searchable-column record.");
    }
    return {
      table_schema: tableSchema,
      table_name: tableName,
      column_name: columnName,
    };
  });
}

async function hasOtherDatabaseReference(
  objectPath: string,
  searchableColumns: TextColumnRow[],
): Promise<boolean> {
  if (!searchableColumns.length) return false;

  // Search by the UUID rather than one URL spelling so references stored as
  // app paths, public URLs, or cloud-storage URLs are all detected.
  const uploadId = objectPath.slice(objectPath.lastIndexOf("/") + 1);
  const probes = searchableColumns.map(
    (column) => sql`
      EXISTS (
        SELECT 1
        FROM ${sql.identifier(column.table_schema)}.${sql.identifier(column.table_name)}
        WHERE strpos(
          CAST(${sql.identifier(column.column_name)} AS text),
          ${uploadId}
        ) > 0
        LIMIT 1
      )
    `,
  );
  const result = await db.execute(sql`
    SELECT ${sql.join(probes, sql` OR `)} AS referenced
  `);
  return Boolean(result.rows[0]?.referenced);
}

async function hasActiveUploadReference(objectPath: string): Promise<boolean> {
  const result = await db.execute(sql`
    SELECT EXISTS (
      SELECT 1
      FROM object_uploads
      WHERE object_path = ${objectPath}
        AND expires_at > NOW()
      LIMIT 1
    ) AS referenced
  `);
  return Boolean(result.rows[0]?.referenced);
}

function getPrivateObjectFile(objectPath: string) {
  const privateObjectDir = process.env.PRIVATE_OBJECT_DIR;
  if (!privateObjectDir) {
    throw new Error("PRIVATE_OBJECT_DIR is required to inspect uploaded images.");
  }

  const entityPath = `${privateObjectDir.replace(/\/+$/g, "")}/${objectPath.slice("/objects/".length)}`;
  const pathParts = entityPath.replace(/^\/+/g, "").split("/");
  if (pathParts.some((part) => !part || part === "." || part === "..")) {
    throw new Error("PRIVATE_OBJECT_DIR does not resolve to a safe storage bucket path.");
  }
  const [bucketName, ...objectNameParts] = pathParts;
  if (!bucketName || objectNameParts.length === 0) {
    throw new Error("PRIVATE_OBJECT_DIR does not resolve to a storage bucket path.");
  }

  return objectStorageClient
    .bucket(bucketName)
    .file(objectNameParts.join("/"));
}

async function inspectCandidate(
  objectPath: string,
  searchableColumns: TextColumnRow[],
): Promise<CleanupCandidate> {
  if (await hasActiveUploadReference(objectPath)) {
    return { objectPath, status: "active-upload" };
  }
  if (await hasOtherDatabaseReference(objectPath, searchableColumns)) {
    return { objectPath, status: "shared" };
  }

  const [exists] = await getPrivateObjectFile(objectPath).exists();
  return { objectPath, status: exists ? "delete" : "missing" };
}

async function clearLegacyColumns(): Promise<number> {
  const result = await db.execute(sql`
    UPDATE businesses
    SET logo_url = NULL, cover_image_url = NULL
    WHERE logo_url IS NOT NULL OR cover_image_url IS NOT NULL
    RETURNING id
  `);
  return result.rows.length;
}

async function run(): Promise<void> {
  assertArgumentsAreSafe();
  await assertLegacyColumnsExist();

  const privateObjectDir = process.env.PRIVATE_OBJECT_DIR ?? "";
  const rows = await readLegacyValues();
  const values = rows.flatMap((row) =>
    [row.logo_url, row.cover_image_url].filter(
      (value): value is string => typeof value === "string" && value.trim().length > 0,
    ),
  );
  const uniqueValues = [...new Set(values)];
  const objectPaths = new Set<string>();
  let unknownValueCount = 0;

  for (const value of uniqueValues) {
    const objectPath = resolveLegacyBusinessImageObjectPath(value, privateObjectDir);
    if (objectPath) objectPaths.add(objectPath);
    else unknownValueCount += 1;
  }

  const searchableColumns = await getSearchableTextColumns();
  const candidates: CleanupCandidate[] = [];
  for (const objectPath of [...objectPaths].sort()) {
    candidates.push(await inspectCandidate(objectPath, searchableColumns));
  }

  const counts = {
    businessRowsWithLegacyImages: rows.length,
    nonEmptyLegacyValues: values.length,
    resolvableUniqueObjectPaths: objectPaths.size,
    unknownValuesSkipped: unknownValueCount,
    eligibleObjects: candidates.filter((candidate) => candidate.status === "delete").length,
    missingObjects: candidates.filter((candidate) => candidate.status === "missing").length,
    otherDatabaseReferences: candidates.filter((candidate) => candidate.status === "shared").length,
    activeUploadReferences: candidates.filter((candidate) => candidate.status === "active-upload").length,
  };

  console.info(JSON.stringify({ mode: applyChanges ? "apply" : "dry-run", ...counts }, null, 2));
  if (candidates.length) {
    console.info("Resolved private upload paths:");
    for (const candidate of candidates) {
      console.info(`- ${candidate.objectPath} (${candidate.status})`);
    }
  }

  if (!applyChanges) {
    console.info("Dry run only: no objects or database values were changed.");
    return;
  }

  for (const candidate of candidates) {
    if (candidate.status !== "delete") continue;

    // Repeat the checks immediately before deletion; stale plans must not
    // remove an object that another feature started using in the meantime.
    if (
      (await hasActiveUploadReference(candidate.objectPath)) ||
      (await hasOtherDatabaseReference(candidate.objectPath, searchableColumns))
    ) {
      throw new Error(
        `References changed during cleanup for ${candidate.objectPath}; no legacy columns were cleared. Re-run the dry run.`,
      );
    }

    await getPrivateObjectFile(candidate.objectPath).delete({ ignoreNotFound: true });
    console.info(`Removed unreferenced object ${candidate.objectPath}.`);
  }

  const clearedRows = await db.transaction(async (transaction) => {
    const result = await transaction.execute(sql`
      UPDATE businesses
      SET logo_url = NULL, cover_image_url = NULL
      WHERE logo_url IS NOT NULL OR cover_image_url IS NOT NULL
      RETURNING id
    `);
    return result.rows.length;
  });
  console.info(
    `Cleared legacy logo/cover values from ${clearedRows} business rows. Upload tracking rows were left unchanged.`,
  );
}

try {
  await run();
} catch (error) {
  console.error(
    error instanceof Error ? error.message : "Business image cleanup failed.",
  );
  process.exitCode = 1;
} finally {
  await pool.end();
}