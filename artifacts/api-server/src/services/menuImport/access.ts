import type { User } from "@workspace/db";
import {
  CafeForbiddenError,
  getCafeProfileAccess,
} from "../cafeRestaurantService";
import { assertCafeMenuSchemaReady } from "../cafeMenuSchemaReadiness";
import { assertMenuImportSchemaReady } from "./readiness";

/** Import is manager-only: owners and restaurant teammates with MANAGE. */
export async function requireMenuImportManager(profileId: string, user: User) {
  const access = await getCafeProfileAccess(profileId, user);
  if (!access.isOwner && access.permission !== "MANAGE") {
    throw new CafeForbiddenError("Cafe manager permission is required.");
  }
  await assertCafeMenuSchemaReady();
  await assertMenuImportSchemaReady();
  return access;
}
