import { pool } from "@workspace/db";
import { ensureCafeMenuSchema } from "./src/cafeMenuSchema.js";
import { verifyCafeMenuSchema } from "./src/verifyCafeMenuSchema.js";

if (
  process.env.REPLIT_DEPLOYMENT === "1" ||
  process.env.NODE_ENV === "production"
) {
  throw new Error(
    "Cafe menu schema bootstrap is development-only and cannot run in a deployed or production environment.",
  );
}

const databaseUrl = process.env.DATABASE_URL ?? "";
if (!databaseUrl) throw new Error("DATABASE_URL must be set.");
const hostname = new URL(databaseUrl).hostname.toLowerCase();
if (hostname.includes("neon.tech")) {
  throw new Error("Refusing to apply the Cafe menu schema to a Neon host.");
}

try {
  const identity = await pool.query<{ name: string; oid: string }>(`
    SELECT current_database() AS name,
           (SELECT oid FROM pg_database WHERE datname = current_database())::text AS oid
  `);
  if (
    identity.rows[0]?.name !== "heliumdb" ||
    identity.rows[0]?.oid !== "16384" ||
    hostname !== "helium"
  ) {
    throw new Error(
      `Refusing unexpected Cafe menu schema target "${identity.rows[0]?.name ?? "unknown"}" (OID ${identity.rows[0]?.oid ?? "unknown"}).`,
    );
  }

  await ensureCafeMenuSchema(pool);
  await verifyCafeMenuSchema(pool);
  process.stdout.write(
    `Cafe menu schema is ready in Development database ${identity.rows[0].name} (OID ${identity.rows[0].oid}).\n`,
  );
} catch (error) {
  process.stderr.write(
    `Cafe menu schema initialization failed: ${error instanceof Error ? error.message : String(error)}\n`,
  );
  process.exitCode = 1;
} finally {
  await pool.end();
}
