import { and, eq } from "drizzle-orm";
import { businessesTable, db, pool } from "@workspace/db";
import { logger } from "../lib/logger";
import { invalidLegacyBusinessUrls } from "../services/businessUrlValidation";
import { buildBusinessLinkCleanupReportEntry } from "./businessLinkCleanupReport";

async function cleanupInvalidBusinessLinks(): Promise<void> {
  const businesses = await db
    .select({
      id: businessesTable.id,
      name: businessesTable.name,
      website: businessesTable.website,
      instagramUrl: businessesTable.instagramUrl,
      facebookUrl: businessesTable.facebookUrl,
    })
    .from(businessesTable);

  let clearedRows = 0;
  let clearedFields = 0;

  for (const business of businesses) {
    const invalidFields = invalidLegacyBusinessUrls(business);
    const fieldNames = Object.keys(invalidFields);
    if (fieldNames.length === 0) continue;

    const predicates = [eq(businessesTable.id, business.id)];
    if (invalidFields.website === null) {
      predicates.push(eq(businessesTable.website, business.website!));
    }
    if (invalidFields.instagramUrl === null) {
      predicates.push(
        eq(businessesTable.instagramUrl, business.instagramUrl!),
      );
    }
    if (invalidFields.facebookUrl === null) {
      predicates.push(eq(businessesTable.facebookUrl, business.facebookUrl!));
    }

    const updated = await db
      .update(businessesTable)
      .set(invalidFields)
      .where(and(...predicates))
      .returning({ id: businessesTable.id });
    if (updated.length > 0) {
      clearedRows += 1;
      clearedFields += fieldNames.length;
      logger.info(
        buildBusinessLinkCleanupReportEntry(
          business,
          fieldNames as Array<"website" | "instagramUrl" | "facebookUrl">,
        ),
        "Cleared invalid business contact fields; URL values omitted",
      );
    }
  }

  logger.info(
    {
      scannedRows: businesses.length,
      clearedRows,
      clearedFields,
    },
    "Finished clearing invalid public business website and social links",
  );
}

try {
  await cleanupInvalidBusinessLinks();
} finally {
  await pool.end();
}