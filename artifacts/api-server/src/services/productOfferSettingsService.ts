import { eq } from "drizzle-orm";
import { db, productOfferSettingsTable } from "@workspace/db";

const SETTINGS_ID = "main";

export type ProductOfferSettingsResponse = {
  flashSaleEndsAt: string | null;
  updatedAt: string | null;
};

function serialize(row: { flashSaleEndsAt: Date | null; updatedAt: Date } | undefined): ProductOfferSettingsResponse {
  return {
    flashSaleEndsAt: row?.flashSaleEndsAt?.toISOString() ?? null,
    updatedAt: row?.updatedAt.toISOString() ?? null,
  };
}

export async function getProductOfferSettings(): Promise<ProductOfferSettingsResponse> {
  const [row] = await db.select({
    flashSaleEndsAt: productOfferSettingsTable.flashSaleEndsAt,
    updatedAt: productOfferSettingsTable.updatedAt,
  }).from(productOfferSettingsTable)
    .where(eq(productOfferSettingsTable.id, SETTINGS_ID))
    .limit(1);
  return serialize(row);
}

export async function updateProductOfferSettings(flashSaleEndsAt: Date | null): Promise<ProductOfferSettingsResponse> {
  const [row] = await db.insert(productOfferSettingsTable)
    .values({ id: SETTINGS_ID, flashSaleEndsAt, updatedAt: new Date() })
    .onConflictDoUpdate({
      target: productOfferSettingsTable.id,
      set: { flashSaleEndsAt, updatedAt: new Date() },
    })
    .returning({
      flashSaleEndsAt: productOfferSettingsTable.flashSaleEndsAt,
      updatedAt: productOfferSettingsTable.updatedAt,
    });
  return serialize(row);
}
