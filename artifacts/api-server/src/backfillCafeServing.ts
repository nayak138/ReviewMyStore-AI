import { pool } from "@workspace/db";
import { backfillCafeServingFacts } from "./services/cafeServingBackfill";

const args = process.argv.slice(2);
try {
  if (
    process.env.NODE_ENV === "production" ||
    process.env.REPLIT_DEPLOYMENT === "1"
  )
    throw Error("Not enabled for production");
  if (
    args.length > 1 ||
    args.some((x) => !["--dry-run", "--apply"].includes(x))
  )
    throw Error("Use --dry-run or --apply");
  const dry = !args.includes("--apply");
  const { migrated, ...result } = await backfillCafeServingFacts(dry);
  console.log(
    JSON.stringify({
      ...result,
      [dry ? "wouldMigrate" : "migrated"]: migrated,
    }),
  );
} finally {
  await pool.end();
}
