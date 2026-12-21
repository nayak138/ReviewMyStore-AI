import { createHash, randomBytes } from "node:crypto";
import {
  and,
  count,
  eq,
  gt,
  isNull,
  sql,
} from "drizzle-orm";
import {
  businessesTable,
  cafeRestaurantInvitationsTable,
  cafeRestaurantMembershipsTable,
  cafeRestaurantProfilesTable,
  db,
  objectUploadsTable,
  organizationsTable,
  usersTable,
  type CafeFeatures,
  type CafeRestaurantInvitation,
  type CafeRestaurantProfile,
  type User,
} from "@workspace/db";
import type {
  CafeAssetFinalizeInput,
  CafeAssetUploadInput,
  CafeInvitationCreateInput,
  CafeProfileCreateInput,
  CafeProfileUpdateInput,
  CafeGuestTheme,
} from "@workspace/api-zod";
import {
  ObjectNotFoundError,
  ObjectStorageService,
  objectStorageClient,
} from "../lib/objectStorage";
import type { File } from "@google-cloud/storage";
import {
  getObjectAclPolicy,
  setObjectAclPolicy,
} from "../lib/objectAcl";
import {
  sendCafeRestaurantInvitationEmail,
  type InvitationDeliveryResult,
} from "./notificationService";
import {
  appendImageVersion,
  ensurePersistentCafeHeroDerivatives,
  readPublicCafeAssetBytes,
  type CafeHeroVariantWidth,
  type PublicImagePayload,
} from "./cafePublicImageDelivery";
import { assertCafeRestaurantSchemaReady } from "./cafeRestaurantSchemaReadiness";
import {
  ensureCafeQrLinkInTransaction,
  retireCafeQrInTransaction,
} from "./redirectService";

const MAX_CAFE_TEAM_SEATS = 5;
const DEFAULT_INVITATION_DAYS = 14;
const objectStorage = new ObjectStorageService();
const CAFE_WEEKDAYS = [
  "MONDAY",
  "TUESDAY",
  "WEDNESDAY",
  "THURSDAY",
  "FRIDAY",
  "SATURDAY",
  "SUNDAY",
] as const;
type CafeOperatingHour = {
  day: (typeof CAFE_WEEKDAYS)[number];
  closed: boolean;
  opensAt: string | null;
  closesAt: string | null;
};
let invitationDeliveryOverride:
  | ((data: {
      to: string;
      expiresAt: string;
      joinUrl: string;
    }) => Promise<InvitationDeliveryResult>)
  | undefined;

export function setCafeInvitationDeliveryForTests(
  sender:
    | ((data: {
        to: string;
        expiresAt: string;
        joinUrl: string;
      }) => Promise<InvitationDeliveryResult>)
    | undefined,
) {
  invitationDeliveryOverride = sender;
}

export class CafeForbiddenError extends Error {}
export class CafeNotFoundError extends Error {}
export class CafeConflictError extends Error {}
export class CafeInvalidInputError extends Error {}
export class CafeInvitationEmailMismatchError extends Error {}
export class CafeAllowanceExceededError extends CafeConflictError {}

type CafePermission = "VIEW" | "MANAGE";
type CafeAssetType = "logo" | "cover";

function publicCafeObjectFile(objectPath: string): File {
  const entityParts = objectPath.slice("/objects/".length).split("/");
  if (
    !objectPath.startsWith("/objects/") ||
    entityParts.length < 2 ||
    entityParts.some((part) => !part || part === "." || part === "..")
  ) {
    throw new CafeNotFoundError("Cafe image not found.");
  }

  let privateDir = objectStorage.getPrivateObjectDir();
  if (!privateDir.startsWith("/")) privateDir = `/${privateDir}`;
  if (!privateDir.endsWith("/")) privateDir = `${privateDir}/`;
  const fullPath = `${privateDir}${entityParts.join("/")}`;
  const pathParts = fullPath.slice(1).split("/");
  const bucketName = pathParts[0];
  const objectName = pathParts.slice(1).join("/");
  if (!bucketName || !objectName) {
    throw new CafeNotFoundError("Cafe image not found.");
  }
  // Avoid a separate GCS exists() round-trip; the ACL metadata check below
  // also returns 404 for a missing original object.
  return objectStorageClient.bucket(bucketName).file(objectName);
}

function isStorageNotFound(error: unknown): boolean {
  if (!error || typeof error !== "object") return false;
  const detail = error as { code?: unknown; status?: unknown; statusCode?: unknown };
  return [detail.code, detail.status, detail.statusCode].some(
    (value) => Number(value) === 404,
  );
}

interface CafeProfileAccess {
  profile: CafeRestaurantProfile;
  business: typeof businessesTable.$inferSelect | null;
  permission: CafePermission;
  isOwner: boolean;
}

function hashToken(token: string) {
  return createHash("sha256").update(token).digest("hex");
}

function normalizeEmail(email: string) {
  return email.trim().toLowerCase();
}

function slugify(value: string) {
  return (
    value
      .normalize("NFKD")
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "")
      .slice(0, 80)
      .replace(/-+$/g, "") || "cafe"
  );
}

function normalizeOptionalWebUrl(value: string | null | undefined) {
  if (value == null || value.trim() === "") return null;
  let url: URL;
  try {
    url = new URL(value.trim().includes("://") ? value.trim() : `https://${value.trim()}`);
  } catch {
    throw new CafeInvalidInputError("Enter a valid website address.");
  }
  if (!["http:", "https:"].includes(url.protocol) || url.username || url.password) {
    throw new CafeInvalidInputError("Enter a valid website address.");
  }
  return url.toString();
}

function normalizeGooglePlaceId(value: string | null | undefined) {
  if (value == null || value.trim() === "") return null;
  const placeId = value.trim();
  if (placeId.length > 512 || /[\u0000-\u001f\u007f]/.test(placeId)) {
    throw new CafeInvalidInputError("Enter a valid Google Place ID.");
  }
  return placeId;
}

function normalizeSlug(value: string) {
  const slug = value.trim().toLowerCase();
  if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(slug) || slug.length > 80) {
    throw new CafeInvalidInputError(
      "The page address must use lowercase letters, numbers, and single hyphens.",
    );
  }
  return slug;
}

function validateBrandColor(value: string | null | undefined) {
  if (value == null || value === "") return null;
  if (!/^#[0-9a-f]{6}$/i.test(value)) {
    throw new CafeInvalidInputError("Choose a valid six-digit brand color.");
  }
  return value.toLowerCase();
}

function normalizeGuestTheme(value: unknown): CafeGuestTheme | null {
  if (value === null || value === undefined) return null;
  if (typeof value !== "object" || Array.isArray(value)) throw new CafeInvalidInputError("Choose valid guest theme colours.");
  const theme = value as Record<string, unknown>;
  if (Object.keys(theme).some(key => !["secondary", "accent", "background", "coverPosition"].includes(key)) || !["secondary", "accent", "background"].every((key) => typeof theme[key] === "string" && /^#[0-9a-f]{6}$/i.test(theme[key] as string))) {
    throw new CafeInvalidInputError("Choose valid six-digit secondary, accent and background colours.");
  }
  const pos = theme.coverPosition;
  if (pos !== undefined && (typeof pos !== "number" || !Number.isInteger(pos) || pos < 0 || pos > 100)) throw new CafeInvalidInputError("Choose a cover position from 0 to 100.");
  return { secondary: (theme.secondary as string).toLowerCase(), accent: (theme.accent as string).toLowerCase(), background: (theme.background as string).toLowerCase(), ...(typeof pos === "number" ? { coverPosition: pos } : {}) };
}

export function readGuestTheme(value: unknown): CafeGuestTheme | null {
  try { return normalizeGuestTheme(value); } catch { return null; }
}

function expiry(days = DEFAULT_INVITATION_DAYS) {
  const safeDays = Math.min(Math.max(Math.floor(days), 1), 90);
  return new Date(Date.now() + safeDays * 24 * 60 * 60 * 1000);
}

function safeFeatures(features: CafeFeatures | null | undefined): CafeFeatures {
  const keys = [
    "menu",
    "surpriseMe",
    "wifi",
    "games",
    "googleReviews",
    "offers",
  ] as const;
  return Object.fromEntries(
    keys.map((key) => [key, features?.[key] === true]),
  ) as CafeFeatures;
}

function assertOwner(user: User) {
  if (user.role !== "OWNER" || !user.organizationId) {
    throw new CafeForbiddenError("Only the agency owner can manage Cafe teams.");
  }
}

function assertCanManage(access: CafeProfileAccess) {
  if (!access.isOwner && access.permission !== "MANAGE") {
    throw new CafeForbiddenError("Cafe manager permission is required.");
  }
}

function internalAssetUrl(profileId: string, assetType: CafeAssetType) {
  return `/api/v1/cafe-restaurant/profiles/${encodeURIComponent(profileId)}/assets/${assetType}`;
}

function publicAssetUrl(
  slug: string,
  assetType: CafeAssetType,
  objectPath?: string | null,
) {
  const base = `/api/v1/public/cafes/${encodeURIComponent(slug)}/assets/${assetType}`;
  return objectPath ? appendImageVersion(base, objectPath) : base;
}

function businessContact(profile?: CafeRestaurantProfile) {
  return {
    address: profile?.address ?? null,
    phone: profile?.phone ?? null,
    website: profile?.website ?? null,
    instagramUrl: profile?.instagramUrl ?? null,
    facebookUrl: profile?.facebookUrl ?? null,
    whatsappNumber: profile?.whatsappNumber ?? null,
    latitude: profile?.latitude ?? null,
    longitude: profile?.longitude ?? null,
    placeImageUrl: profile?.placeImageUrl ?? null,
    googlePlaceId: profile?.googlePlaceId ?? null,
  };
}

function profileDto(
  profile: CafeRestaurantProfile,
  business: typeof businessesTable.$inferSelect | null,
  permission: CafePermission,
  isOwner: boolean,
) {
  return {
    id: profile.id,
    organizationId: profile.organizationId,
    businessId: profile.businessId,
    businessName: business?.name ?? null,
    displayName: profile.displayName,
    slug: profile.slug,
    description: profile.description,
    brandColor: profile.brandColor,
    guestTheme: readGuestTheme(profile.guestTheme),
    welcomeMessage: profile.welcomeMessage,
    logoObjectPath: profile.logoObjectPath,
    coverObjectPath: profile.coverObjectPath,
    logoUrl: profile.logoObjectPath
      ? internalAssetUrl(profile.id, "logo")
      : null,
    coverUrl: profile.coverObjectPath
      ? internalAssetUrl(profile.id, "cover")
      : null,
    xUrl: profile.xUrl,
    youtubeUrl: profile.youtubeUrl,
    ...businessContact(profile),
    publishedGooglePlaceId: profile.publishedGooglePlaceId,
    googlePlaceIdSource: profile.googlePlaceIdSource,
    googleRating:
      profile.googleMetricsSource === "GOOGLE_PLACES_RESPONSE" &&
      profile.googlePlaceVerifiedAt
        ? profile.googleRating
        : null,
    googleReviewCount:
      profile.googleMetricsSource === "GOOGLE_PLACES_RESPONSE" &&
      profile.googlePlaceVerifiedAt
        ? profile.googleReviewCount
        : null,
    googleMetricsSource: profile.googleMetricsSource,
    googlePlaceVerifiedAt: profile.googlePlaceVerifiedAt?.toISOString() ?? null,
    defaultLanguage: profile.defaultLanguage,
    disabledAt: profile.disabledAt?.toISOString() ?? null,
    operatingHours: readOperatingHours(profile.operatingHours),
    features: safeFeatures(profile.features),
    status: profile.status,
    publishedAt: profile.publishedAt?.toISOString() ?? null,
    canManage: isOwner || permission === "MANAGE",
    canManageTeam: isOwner,
    businessContact: businessContact(profile),
  };
}

function readOperatingHours(value: unknown): CafeOperatingHour[] | null {
  if (!Array.isArray(value) || value.length !== CAFE_WEEKDAYS.length) return null;
  const hours = value as CafeOperatingHour[];
  if (hours.some((hour, index) =>
    !hour ||
    hour.day !== CAFE_WEEKDAYS[index] ||
    typeof hour.closed !== "boolean" ||
    (hour.closed
      ? hour.opensAt !== null || hour.closesAt !== null
      : !/^([01]\d|2[0-3]):[0-5]\d$/.test(hour.opensAt ?? "") ||
        !/^([01]\d|2[0-3]):[0-5]\d$/.test(hour.closesAt ?? "") ||
        hour.opensAt === hour.closesAt),
  )) return null;
  return hours.map((hour) => ({ ...hour }));
}

function normalizeOperatingHours(value: unknown): CafeOperatingHour[] | null {
  if (value === null) return null;
  const normalized = readOperatingHours(value);
  if (!normalized) {
    throw new CafeInvalidInputError(
      "Set exactly one valid opening-hours entry for each day, or clear the weekly hours.",
    );
  }
  return normalized;
}

async function generateUniqueSlug(
  name: string,
  executor: Pick<typeof db, "select"> = db,
) {
  const base = slugify(name);
  let candidate = base;
  let suffix = 2;
  while (true) {
    const [existing] = await executor
      .select({ id: cafeRestaurantProfilesTable.id })
      .from(cafeRestaurantProfilesTable)
      .where(eq(cafeRestaurantProfilesTable.slug, candidate))
      .limit(1);
    if (!existing) return candidate;
    const tail = `-${suffix}`;
    candidate = `${base.slice(0, 80 - tail.length).replace(/-+$/g, "")}${tail}`;
    suffix += 1;
  }
}

export async function getCafeProfileAccess(
  profileId: string,
  user: User,
): Promise<CafeProfileAccess> {
  await assertCafeRestaurantSchemaReady();
  if (!user.organizationId) throw new CafeForbiddenError();

  const baseWhere = and(
    eq(cafeRestaurantProfilesTable.id, profileId),
    eq(cafeRestaurantProfilesTable.organizationId, user.organizationId),
  );

  if (user.role === "OWNER") {
    const [row] = await db
      .select({ profile: cafeRestaurantProfilesTable, business: businessesTable })
      .from(cafeRestaurantProfilesTable)
      .leftJoin(
        businessesTable,
        eq(businessesTable.id, cafeRestaurantProfilesTable.businessId),
      )
      .where(baseWhere)
      .limit(1);
    if (!row) throw new CafeNotFoundError("Cafe profile not found.");
    return {
      profile: row.profile,
      business: row.business,
      permission: "MANAGE",
      isOwner: true,
    };
  }

  if (user.role !== "CAFE_TEAM_MEMBER") throw new CafeForbiddenError();
  const [row] = await db
    .select({
      profile: cafeRestaurantProfilesTable,
      business: businessesTable,
      permission: cafeRestaurantMembershipsTable.permission,
    })
    .from(cafeRestaurantProfilesTable)
    .leftJoin(
      businessesTable,
      eq(businessesTable.id, cafeRestaurantProfilesTable.businessId),
    )
    .innerJoin(
      cafeRestaurantMembershipsTable,
      and(
        eq(cafeRestaurantMembershipsTable.profileId, cafeRestaurantProfilesTable.id),
        eq(cafeRestaurantMembershipsTable.organizationId, user.organizationId),
        eq(cafeRestaurantMembershipsTable.userId, user.id),
        isNull(cafeRestaurantMembershipsTable.removedAt),
      ),
    )
    .where(baseWhere)
    .limit(1);
  if (!row) throw new CafeNotFoundError("Cafe profile not found.");
  return {
    profile: row.profile,
    business: row.business,
    permission: row.permission,
    isOwner: false,
  };
}

export async function listCafeRestaurantProfiles(user: User) {
  await assertCafeRestaurantSchemaReady();
  if (!user.organizationId) throw new CafeForbiddenError();

  if (user.role === "OWNER") {
    const rows = await db
      .select({ profile: cafeRestaurantProfilesTable, business: businessesTable })
      .from(cafeRestaurantProfilesTable)
      .leftJoin(
        businessesTable,
        eq(businessesTable.id, cafeRestaurantProfilesTable.businessId),
      )
      .where(
        and(
          eq(cafeRestaurantProfilesTable.organizationId, user.organizationId),
        ),
      )
      .orderBy(cafeRestaurantProfilesTable.createdAt);
    return {
      profiles: rows.map(({ profile, business }) =>
        profileDto(profile, business, "MANAGE", true),
      ),
    };
  }

  if (user.role !== "CAFE_TEAM_MEMBER") throw new CafeForbiddenError();
  const rows = await db
    .select({
      profile: cafeRestaurantProfilesTable,
      business: businessesTable,
      permission: cafeRestaurantMembershipsTable.permission,
    })
    .from(cafeRestaurantMembershipsTable)
    .innerJoin(
      cafeRestaurantProfilesTable,
      eq(cafeRestaurantProfilesTable.id, cafeRestaurantMembershipsTable.profileId),
    )
    .leftJoin(
      businessesTable,
      eq(businessesTable.id, cafeRestaurantProfilesTable.businessId),
    )
    .where(
      and(
        eq(cafeRestaurantMembershipsTable.userId, user.id),
        eq(cafeRestaurantMembershipsTable.organizationId, user.organizationId),
        isNull(cafeRestaurantMembershipsTable.removedAt),
        eq(cafeRestaurantProfilesTable.organizationId, user.organizationId),
      ),
    )
    .orderBy(cafeRestaurantProfilesTable.createdAt);
  return {
    profiles: rows.map(({ profile, business, permission }) =>
      profileDto(profile, business, permission, false),
    ),
  };
}

export async function getCafeRestaurantProfile(profileId: string, user: User) {
  const access = await getCafeProfileAccess(profileId, user);
  return profileDto(
    access.profile,
    access.business,
    access.permission,
    access.isOwner,
  );
}

export async function createCafeRestaurantProfile(
  input: CafeProfileCreateInput,
  owner: User,
) {
  assertOwner(owner);
  await assertCafeRestaurantSchemaReady();
  return db.transaction(async (tx) => {
    await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${`cafe-org:${owner.organizationId}`}))`);
    const [organization] = await tx
      .select({
        id: organizationsTable.id,
        cafeRestaurantsLimit: organizationsTable.cafeRestaurantsLimit,
      })
      .from(organizationsTable)
      .where(eq(organizationsTable.id, owner.organizationId!))
      .for("update")
      .limit(1);
    if (!organization) throw new CafeNotFoundError("Agency not found.");

    const [existingCount] = await tx
      .select({ value: count() })
      .from(cafeRestaurantProfilesTable)
      .where(eq(cafeRestaurantProfilesTable.organizationId, owner.organizationId!));
    if (Number(existingCount?.value ?? 0) >= organization.cafeRestaurantsLimit) {
      throw new CafeAllowanceExceededError(
        "Your agency does not have an available Cafe allowance. Contact your Super Admin.",
      );
    }

    let business: typeof businessesTable.$inferSelect | null = null;
    if (input.businessId) {
      const [legacyBusiness] = await tx
        .select()
        .from(businessesTable)
        .where(
          and(
            eq(businessesTable.id, input.businessId),
            eq(businessesTable.organizationId, owner.organizationId!),
            eq(businessesTable.status, "ACTIVE"),
            isNull(businessesTable.archivedAt),
            isNull(businessesTable.deletedAt),
          ),
        )
        .limit(1);
      if (!legacyBusiness) throw new CafeNotFoundError("Business not found.");
      business = legacyBusiness;
      const [existing] = await tx
        .select({ id: cafeRestaurantProfilesTable.id })
        .from(cafeRestaurantProfilesTable)
        .where(eq(cafeRestaurantProfilesTable.businessId, legacyBusiness.id))
        .limit(1);
      if (existing) {
        throw new CafeConflictError("This business already has a Cafe profile.");
      }
    }

    const displayName = (input.displayName ?? business?.name ?? "").trim();
    if (!displayName) throw new CafeInvalidInputError("Add a public Cafe name.");
    const slug = input.slug ? normalizeSlug(input.slug) : await generateUniqueSlug(displayName, tx);
    const placeId = normalizeGooglePlaceId(input.googlePlaceId);
    const contact = {
      address: input.address?.trim() || business?.address || null,
      phone: input.phone?.trim() || business?.phone || null,
      website: normalizeOptionalWebUrl(input.website ?? business?.website),
      instagramUrl: normalizeOptionalWebUrl(input.instagramUrl ?? business?.instagramUrl),
      facebookUrl: normalizeOptionalWebUrl(input.facebookUrl ?? business?.facebookUrl),
      whatsappNumber: input.whatsappNumber?.trim() || business?.whatsappNumber || null,
      latitude: input.latitude ?? business?.latitude ?? null,
      longitude: input.longitude ?? business?.longitude ?? null,
      placeImageUrl: input.placeImageUrl?.trim() || business?.placeImageUrl || null,
    };
    const [profile] = await tx
      .insert(cafeRestaurantProfilesTable)
      .values({
        organizationId: owner.organizationId!,
        businessId: business?.id ?? null,
        publicReviewUsageAccountId: business?.publicReviewUsageAccountId ?? null,
        slug,
        displayName,
        description: input.description?.trim() || null,
        brandColor: validateBrandColor(input.brandColor) ?? business?.brandColor ?? "#06452f",
        welcomeMessage: input.welcomeMessage?.trim() || business?.welcomeMessage || null,
        ...contact,
        googlePlaceId: placeId ?? business?.googlePlaceId ?? null,
        publishedGooglePlaceId: null,
        googlePlaceIdSource: placeId ? "MANUAL" : business?.googlePlaceId ? "LEGACY_UNKNOWN" : "MANUAL",
        googleRating: business?.googleRating ?? null,
        googleReviewCount: business?.googleReviewCount ?? null,
        googleMetricsSource: "LEGACY_UNVERIFIED",
        defaultLanguage: input.defaultLanguage ?? business?.defaultLanguage ?? "en",
        operatingHours: normalizeOperatingHours(input.operatingHours ?? null),
      })
      .returning();
    await ensureCafeQrLinkInTransaction(tx, profile.id);
    return profileDto(profile, business, "MANAGE", true);
  });
}

export async function updateCafeRestaurantProfile(
  profileId: string,
  input: CafeProfileUpdateInput,
  user: User,
) {
  const access = await getCafeProfileAccess(profileId, user);
  assertCanManage(access);
  const update: Partial<typeof cafeRestaurantProfilesTable.$inferInsert> = {
    updatedAt: new Date(),
  };
  if (input.slug !== undefined) update.slug = normalizeSlug(input.slug);
  if (input.displayName !== undefined) {
    const name = input.displayName.trim();
    if (!name) throw new CafeInvalidInputError("Add a public Cafe name.");
    update.displayName = name;
  }
  if (input.description !== undefined) {
    update.description = input.description?.trim() || null;
  }
  if (input.brandColor !== undefined) {
    update.brandColor = validateBrandColor(input.brandColor);
  }
  if (input.guestTheme !== undefined) update.guestTheme = normalizeGuestTheme(input.guestTheme);
  // Clear draft references only; published asset visibility changes on republish.
  if (input.clearCover === true) update.coverObjectPath = null;
  if (input.clearLogo === true) update.logoObjectPath = null;
  if (input.welcomeMessage !== undefined) {
    update.welcomeMessage = input.welcomeMessage?.trim() || null;
  }
  if (input.xUrl !== undefined) update.xUrl = normalizeOptionalWebUrl(input.xUrl);
  if (input.youtubeUrl !== undefined) {
    update.youtubeUrl = normalizeOptionalWebUrl(input.youtubeUrl);
  }
  if (input.address !== undefined) update.address = input.address?.trim() || null;
  if (input.phone !== undefined) update.phone = input.phone?.trim() || null;
  if (input.website !== undefined) update.website = normalizeOptionalWebUrl(input.website);
  if (input.instagramUrl !== undefined) update.instagramUrl = normalizeOptionalWebUrl(input.instagramUrl);
  if (input.facebookUrl !== undefined) update.facebookUrl = normalizeOptionalWebUrl(input.facebookUrl);
  if (input.whatsappNumber !== undefined) update.whatsappNumber = input.whatsappNumber?.trim() || null;
  if (input.latitude !== undefined) update.latitude = input.latitude;
  if (input.longitude !== undefined) update.longitude = input.longitude;
  if (input.placeImageUrl !== undefined) update.placeImageUrl = normalizeOptionalWebUrl(input.placeImageUrl);
  if (input.defaultLanguage !== undefined) {
    const language = input.defaultLanguage.trim();
    if (!/^[a-z]{2,3}(?:-[A-Za-z0-9]{2,8})?$/.test(language)) {
      throw new CafeInvalidInputError("Choose a valid default language.");
    }
    update.defaultLanguage = language;
  }
  if (input.googlePlaceId !== undefined && normalizeGooglePlaceId(input.googlePlaceId) !== access.profile.googlePlaceId) {
    update.googlePlaceId = normalizeGooglePlaceId(input.googlePlaceId);
    update.googlePlaceIdSource = "MANUAL";
    update.googleRating = null;
    update.googleReviewCount = null;
    update.googleMetricsSource = "LEGACY_UNVERIFIED";
    update.googleDataObservedAt = null;
    update.googlePlaceVerifiedAt = null;
  }
  if (input.features !== undefined) update.features = safeFeatures(input.features);
  if (input.operatingHours !== undefined) {
    update.operatingHours = normalizeOperatingHours(input.operatingHours);
  }

  try {
    const [profile] = await db
      .update(cafeRestaurantProfilesTable)
      .set(update)
      .where(
        and(
          eq(cafeRestaurantProfilesTable.id, profileId),
          eq(cafeRestaurantProfilesTable.organizationId, user.organizationId!),
        ),
      )
      .returning();
    if (!profile) throw new CafeNotFoundError("Cafe profile not found.");
    return profileDto(profile, access.business, access.permission, access.isOwner);
  } catch (error) {
    if (
      typeof error === "object" &&
      error !== null &&
      (error as { code?: string }).code === "23505"
    ) {
      throw new CafeConflictError("That Cafe page address is already in use.");
    }
    throw error;
  }
}

async function setAssetVisibility(
  objectPath: string | null | undefined,
  visibility: "public" | "private",
) {
  if (!objectPath) return;
  const file = await objectStorage.getObjectEntityFile(objectPath);
  const current = await getObjectAclPolicy(file);
  if (!current) {
    throw new CafeInvalidInputError("Cafe image access could not be verified.");
  }
  await setObjectAclPolicy(file, { ...current, visibility });
}

async function ensureCafeHeroDerivatives(objectPath: string | null | undefined) {
  if (!objectPath) return;
  const file = await objectStorage.getObjectEntityFile(objectPath);
  await ensurePersistentCafeHeroDerivatives(file);
}

function snapshotAssetPaths(snapshot: Record<string, unknown> | null) {
  if (!snapshot) return [];
  return [snapshot.logoObjectPath, snapshot.coverObjectPath].filter(
    (value): value is string => typeof value === "string" && value.startsWith("/objects/"),
  );
}

export async function publishCafeRestaurantProfile(
  profileId: string,
  user: User,
) {
  const access = await getCafeProfileAccess(profileId, user);
  assertCanManage(access);
  const previousPaths = snapshotAssetPaths(access.profile.publishedSnapshot);
  const nextSnapshot = {
    displayName: access.profile.displayName,
    description: access.profile.description,
    brandColor: access.profile.brandColor,
    guestTheme: readGuestTheme(access.profile.guestTheme),
    welcomeMessage: access.profile.welcomeMessage,
    logoObjectPath: access.profile.logoObjectPath,
    coverObjectPath: access.profile.coverObjectPath,
    xUrl: access.profile.xUrl,
    youtubeUrl: access.profile.youtubeUrl,
    googlePlaceId: access.profile.googlePlaceId,
    publishedGooglePlaceId: access.profile.googlePlaceId,
    googlePlaceIdSource: access.profile.googlePlaceIdSource,
    googleRating:
      access.profile.googleMetricsSource === "GOOGLE_PLACES_RESPONSE" &&
      access.profile.googlePlaceVerifiedAt
        ? access.profile.googleRating
        : null,
    googleReviewCount:
      access.profile.googleMetricsSource === "GOOGLE_PLACES_RESPONSE" &&
      access.profile.googlePlaceVerifiedAt
        ? access.profile.googleReviewCount
        : null,
    googleMetricsSource: access.profile.googleMetricsSource,
    googleDataObservedAt: access.profile.googleDataObservedAt?.toISOString() ?? null,
    googlePlaceVerifiedAt: access.profile.googlePlaceVerifiedAt?.toISOString() ?? null,
    defaultLanguage: access.profile.defaultLanguage,
    operatingHours: readOperatingHours(access.profile.operatingHours),
    features: safeFeatures(access.profile.features),
    businessContact: businessContact(access.profile),
  };
  const nextPaths = [
    access.profile.logoObjectPath,
    access.profile.coverObjectPath,
  ].filter((value): value is string => !!value);
  await ensureCafeHeroDerivatives(access.profile.coverObjectPath);
  for (const path of new Set(nextPaths)) await setAssetVisibility(path, access.profile.disabledAt ? "private" : "public");
  for (const path of new Set(previousPaths)) {
    if (!nextPaths.includes(path)) await setAssetVisibility(path, "private");
  }

  const [updated] = await db
    .update(cafeRestaurantProfilesTable)
    .set({
      status: "PUBLISHED",
      publishedGooglePlaceId: access.profile.googlePlaceId,
      publishedSnapshot: nextSnapshot,
      publishedAt: new Date(),
      updatedAt: new Date(),
    })
    .where(
      and(
        eq(cafeRestaurantProfilesTable.id, profileId),
        eq(cafeRestaurantProfilesTable.organizationId, user.organizationId!),
      ),
    )
    .returning();
  if (!updated) throw new CafeNotFoundError("Cafe profile not found.");
  return profileDto(updated, access.business, access.permission, access.isOwner);
}

export async function unpublishCafeRestaurantProfile(
  profileId: string,
  user: User,
) {
  const access = await getCafeProfileAccess(profileId, user);
  assertCanManage(access);
  const publicPaths = [
    ...snapshotAssetPaths(access.profile.publishedSnapshot),
    access.profile.logoObjectPath,
    access.profile.coverObjectPath,
  ].filter((value): value is string => !!value);
  for (const path of new Set(publicPaths)) {
    try {
      await setAssetVisibility(path, "private");
    } catch (error) {
      if (!(error instanceof ObjectNotFoundError)) throw error;
    }
  }
  const [updated] = await db
    .update(cafeRestaurantProfilesTable)
    .set({ status: "DRAFT", updatedAt: new Date() })
    .where(
      and(
        eq(cafeRestaurantProfilesTable.id, profileId),
        eq(cafeRestaurantProfilesTable.organizationId, user.organizationId!),
      ),
    )
    .returning();
  if (!updated) throw new CafeNotFoundError("Cafe profile not found.");
  return profileDto(updated, access.business, access.permission, access.isOwner);
}

export async function updateCafeRestaurantAvailability(
  profileId: string,
  enabled: boolean,
  user: User,
) {
  const access = await getCafeProfileAccess(profileId, user);
  assertCanManage(access);
  if (access.profile.status === "PUBLISHED") {
    for (const path of new Set(snapshotAssetPaths(access.profile.publishedSnapshot))) {
      try {
        await setAssetVisibility(path, enabled ? "public" : "private");
      } catch (error) {
        if (!(error instanceof ObjectNotFoundError)) throw error;
      }
    }
  }
  const [updated] = await db
    .update(cafeRestaurantProfilesTable)
    .set({
      disabledAt: enabled ? null : new Date(),
      updatedAt: new Date(),
    })
    .where(and(
      eq(cafeRestaurantProfilesTable.id, profileId),
      eq(cafeRestaurantProfilesTable.organizationId, user.organizationId!),
    ))
    .returning();
  if (!updated) throw new CafeNotFoundError("Cafe profile not found.");
  return profileDto(updated, access.business, access.permission, access.isOwner);
}

/** Permanently deletes a Cafe profile after tombstoning its Cafe QR code so
 * the short code remains reserved and can never be reassigned. */
export async function deleteCafeRestaurantProfile(
  profileId: string,
  owner: User,
) {
  assertOwner(owner);
  const access = await getCafeProfileAccess(profileId, owner);
  const publicPaths = [
    ...snapshotAssetPaths(access.profile.publishedSnapshot),
    access.profile.logoObjectPath,
    access.profile.coverObjectPath,
  ].filter((value): value is string => !!value);
  for (const path of new Set(publicPaths)) {
    try {
      await setAssetVisibility(path, "private");
    } catch (error) {
      if (!(error instanceof ObjectNotFoundError)) throw error;
    }
  }
  await db.transaction(async (tx) => {
    await retireCafeQrInTransaction(tx, profileId);
    await tx
      .delete(cafeRestaurantProfilesTable)
      .where(
        and(
          eq(cafeRestaurantProfilesTable.id, profileId),
          eq(cafeRestaurantProfilesTable.organizationId, owner.organizationId!),
        ),
      );
  });
}

export async function getPublicCafeRestaurant(slug: string) {
  await assertCafeRestaurantSchemaReady();
  const [row] = await db
    .select({ profile: cafeRestaurantProfilesTable })
    .from(cafeRestaurantProfilesTable)
    .innerJoin(
      organizationsTable,
      eq(organizationsTable.id, cafeRestaurantProfilesTable.organizationId),
    )
    .where(
      and(
        eq(cafeRestaurantProfilesTable.slug, slug),
        eq(cafeRestaurantProfilesTable.status, "PUBLISHED"),
        isNull(cafeRestaurantProfilesTable.disabledAt),
        eq(organizationsTable.status, "ACTIVE"),
      ),
    )
    .limit(1);
  if (!row?.profile.publishedSnapshot) {
    throw new CafeNotFoundError("Published Cafe page not found.");
  }
  const snapshot = row.profile.publishedSnapshot;
  const logoObjectPath =
    typeof snapshot.logoObjectPath === "string" ? snapshot.logoObjectPath : null;
  const coverObjectPath =
    typeof snapshot.coverObjectPath === "string" ? snapshot.coverObjectPath : null;
  const snapshotContact =
    snapshot.businessContact &&
    typeof snapshot.businessContact === "object" &&
    !Array.isArray(snapshot.businessContact)
      ? snapshot.businessContact as Record<string, unknown>
      : {};
  const contact = {
    ...businessContact(),
    ...snapshotContact,
    googlePlaceId:
      typeof snapshotContact.googlePlaceId === "string"
        ? snapshotContact.googlePlaceId
        : row.profile.publishedGooglePlaceId,
  };
  const metricsVerified =
    snapshot.googleMetricsSource === "GOOGLE_PLACES_RESPONSE" &&
    typeof snapshot.googlePlaceVerifiedAt === "string" &&
    Number.isFinite(Date.parse(snapshot.googlePlaceVerifiedAt));
  const googleRating =
    metricsVerified &&
    typeof snapshot.googleRating === "number" &&
    Number.isFinite(snapshot.googleRating) &&
    snapshot.googleRating >= 1 &&
    snapshot.googleRating <= 5
      ? snapshot.googleRating
      : null;
  const googleReviewCount =
    metricsVerified &&
    Number.isInteger(snapshot.googleReviewCount) &&
    Number(snapshot.googleReviewCount) >= 0
      ? Number(snapshot.googleReviewCount)
      : null;
  return {
    displayName:
      typeof snapshot.displayName === "string"
        ? snapshot.displayName
        : row.profile.displayName,
    description:
      typeof snapshot.description === "string" ? snapshot.description : null,
    brandColor:
      typeof snapshot.brandColor === "string" ? snapshot.brandColor : null,
    guestTheme: readGuestTheme(snapshot.guestTheme),
    googleRating,
    googleReviewCount,
    googleVerified: metricsVerified,
    defaultLanguage:
      typeof snapshot.defaultLanguage === "string"
        ? snapshot.defaultLanguage
        : "en",
    welcomeMessage:
      typeof snapshot.welcomeMessage === "string"
        ? snapshot.welcomeMessage
        : null,
    logoUrl: logoObjectPath ? publicAssetUrl(slug, "logo", logoObjectPath) : null,
    coverUrl: coverObjectPath ? publicAssetUrl(slug, "cover", coverObjectPath) : null,
    xUrl: typeof snapshot.xUrl === "string" ? snapshot.xUrl : null,
    youtubeUrl: typeof snapshot.youtubeUrl === "string" ? snapshot.youtubeUrl : null,
    features: safeFeatures(snapshot.features as CafeFeatures | null),
    operatingHours: readOperatingHours(snapshot.operatingHours),
    businessContact: contact,
  };
}

async function getProfileAssetPath(
  profileId: string,
  assetType: CafeAssetType,
  user: User,
) {
  const access = await getCafeProfileAccess(profileId, user);
  const path =
    assetType === "logo"
      ? access.profile.logoObjectPath
      : access.profile.coverObjectPath;
  if (!path) throw new CafeNotFoundError("Cafe image not found.");
  return path;
}

export async function getCafeProfileAsset(
  profileId: string,
  assetType: CafeAssetType,
  user: User,
) {
  const path = await getProfileAssetPath(profileId, assetType, user);
  const file = await objectStorage.getObjectEntityFile(path);
  return objectStorage.downloadObject(file);
}

export async function getPublicCafeAsset(
  slug: string,
  assetType: CafeAssetType,
  options?: { acceptsWebp?: boolean; requestedWidth?: number | null },
): Promise<PublicImagePayload> {
  await assertCafeRestaurantSchemaReady();
  const [row] = await db
    .select({ profile: cafeRestaurantProfilesTable })
    .from(cafeRestaurantProfilesTable)
    .innerJoin(
      organizationsTable,
      eq(organizationsTable.id, cafeRestaurantProfilesTable.organizationId),
    )
    .where(
      and(
        eq(cafeRestaurantProfilesTable.slug, slug),
        eq(cafeRestaurantProfilesTable.status, "PUBLISHED"),
        isNull(cafeRestaurantProfilesTable.disabledAt),
        eq(organizationsTable.status, "ACTIVE"),
      ),
    )
    .limit(1);
  if (!row?.profile.publishedSnapshot) {
    throw new CafeNotFoundError("Cafe image not found.");
  }
  const snapshot = row.profile.publishedSnapshot;
  const objectPath =
    assetType === "logo" ? snapshot.logoObjectPath : snapshot.coverObjectPath;
  if (typeof objectPath !== "string" || !objectPath.startsWith("/objects/")) {
    throw new CafeNotFoundError("Cafe image not found.");
  }
  let authorizedFile: File | null = null;
  return readPublicCafeAssetBytes({
    objectPath,
    assetType,
    acceptsWebp: options?.acceptsWebp === true,
    requestedWidth: options?.requestedWidth ?? null,
    authorizeSource: async () => {
      authorizedFile = publicCafeObjectFile(objectPath);
      const policy = await getObjectAclPolicy(authorizedFile);
      if (policy?.visibility !== "public") {
        throw new CafeNotFoundError("Cafe image not found.");
      }
    },
    loadAuthorizedOriginal: async () => {
      if (!authorizedFile) throw new CafeNotFoundError("Cafe image not found.");
      const [metadata] = await authorizedFile.getMetadata();
      const [buffer] = await authorizedFile.download();
      const rawType =
        typeof metadata.contentType === "string"
          ? metadata.contentType.split(";", 1)[0].trim().toLowerCase()
          : "";
      const contentType =
        rawType === "image/png" ||
        rawType === "image/jpeg" ||
        rawType === "image/webp" ||
        rawType === "image/gif"
          ? rawType
          : "application/octet-stream";
      return { buffer, contentType };
    },
    loadPersistentHeroDerivative: async (width: CafeHeroVariantWidth) => {
      if (!authorizedFile) throw new CafeNotFoundError("Cafe image not found.");
      const derivative = authorizedFile.bucket.file(
        `${authorizedFile.name}.cafe-hero-${width}.webp`,
      );
      try {
        const [buffer] = await derivative.download();
        return buffer;
      } catch (error) {
        if (isStorageNotFound(error)) return null;
        throw error;
      }
    },
  });
}

export async function requestCafeAssetUpload(
  profileId: string,
  input: CafeAssetUploadInput,
  user: User,
) {
  const access = await getCafeProfileAccess(profileId, user);
  assertCanManage(access);
  const maxBytes = 5 * 1024 * 1024;
  if (input.size > maxBytes) {
    throw new CafeInvalidInputError("Cafe images must be 5 MB or smaller.");
  }
  if (!["image/jpeg", "image/png", "image/webp"].includes(input.contentType)) {
    throw new CafeInvalidInputError("Choose a JPG, PNG, or WebP image.");
  }
  const uploadURL = await objectStorage.getObjectEntityUploadURL();
  const objectPath = objectStorage.normalizeObjectEntityPath(uploadURL);
  await db.insert(objectUploadsTable).values({
    objectPath,
    ownerClerkUserId: user.clerkUserId,
    expiresAt: new Date(Date.now() + 15 * 60 * 1000),
  });
  return { uploadURL, objectPath };
}

export async function finalizeCafeAssetUpload(
  profileId: string,
  input: CafeAssetFinalizeInput,
  user: User,
) {
  const access = await getCafeProfileAccess(profileId, user);
  assertCanManage(access);
  const [pending] = await db
    .select()
    .from(objectUploadsTable)
    .where(
      and(
        eq(objectUploadsTable.objectPath, input.objectPath),
        gt(objectUploadsTable.expiresAt, new Date()),
      ),
    )
    .limit(1);
  if (
    !pending ||
    pending.ownerClerkUserId !== user.clerkUserId ||
    !input.objectPath.startsWith("/objects/uploads/")
  ) {
    throw new CafeForbiddenError("This Cafe image upload is not available.");
  }
  const file = await objectStorage.getObjectEntityFile(input.objectPath);
  const [metadata] = await file.getMetadata();
  const contentType =
    typeof metadata.contentType === "string"
      ? metadata.contentType.split(";", 1)[0].trim().toLowerCase()
      : "";
  const size = Number(metadata.size ?? 0);
  if (
    !["image/jpeg", "image/png", "image/webp"].includes(contentType) ||
    !Number.isFinite(size) ||
    size < 1 ||
    size > 5 * 1024 * 1024
  ) {
    throw new CafeInvalidInputError("Uploaded image type or size is not allowed.");
  }
  const currentAcl = await getObjectAclPolicy(file);
  if (!currentAcl) {
    await setObjectAclPolicy(file, {
      owner: user.clerkUserId,
      visibility: "private",
    });
  } else {
    await setObjectAclPolicy(file, {
      ...currentAcl,
      owner: user.clerkUserId,
      visibility: "private",
    });
  }
  if (input.assetType === "cover") {
    await ensurePersistentCafeHeroDerivatives(file, contentType);
  }
  await db
    .update(objectUploadsTable)
    .set({ finalizedAt: new Date() })
    .where(eq(objectUploadsTable.id, pending.id));

  const field = input.assetType === "logo" ? "logoObjectPath" : "coverObjectPath";
  const [profile] = await db
    .update(cafeRestaurantProfilesTable)
    .set({ [field]: input.objectPath, updatedAt: new Date() })
    .where(
      and(
        eq(cafeRestaurantProfilesTable.id, profileId),
        eq(cafeRestaurantProfilesTable.organizationId, user.organizationId!),
      ),
    )
    .returning();
  if (!profile) throw new CafeNotFoundError("Cafe profile not found.");
  return profileDto(profile, access.business, access.permission, access.isOwner);
}

function invitationDto(
  row: CafeRestaurantInvitation,
  joinPath?: string | null,
) {
  const status =
    row.status === "PENDING" && row.expiresAt <= new Date()
      ? "EXPIRED"
      : row.status;
  return {
    id: row.id,
    profileId: row.profileId,
    email: row.email,
    invitedName: row.invitedName,
    permission: row.permission,
    status,
    expiresAt: row.expiresAt.toISOString(),
    createdAt: row.createdAt.toISOString(),
    deliveryStatus: row.deliveryStatus,
    deliveryError: row.deliveryError,
    joinPath: joinPath ?? null,
  };
}

export async function listCafeRestaurantTeam(
  profileId: string,
  owner: User,
) {
  assertOwner(owner);
  const access = await getCafeProfileAccess(profileId, owner);
  const [members, invitations, activeCount, pendingCount] = await Promise.all([
    db
      .select({
        id: cafeRestaurantMembershipsTable.id,
        userId: usersTable.id,
        name: usersTable.name,
        email: usersTable.email,
        permission: cafeRestaurantMembershipsTable.permission,
        createdAt: cafeRestaurantMembershipsTable.createdAt,
      })
      .from(cafeRestaurantMembershipsTable)
      .innerJoin(usersTable, eq(usersTable.id, cafeRestaurantMembershipsTable.userId))
      .where(
        and(
          eq(cafeRestaurantMembershipsTable.profileId, profileId),
          eq(cafeRestaurantMembershipsTable.organizationId, owner.organizationId!),
          isNull(cafeRestaurantMembershipsTable.removedAt),
        ),
      )
      .orderBy(cafeRestaurantMembershipsTable.createdAt),
    db
      .select()
      .from(cafeRestaurantInvitationsTable)
      .where(
        and(
          eq(cafeRestaurantInvitationsTable.profileId, profileId),
          eq(cafeRestaurantInvitationsTable.organizationId, owner.organizationId!),
          eq(cafeRestaurantInvitationsTable.status, "PENDING"),
        ),
      )
      .orderBy(cafeRestaurantInvitationsTable.createdAt),
    db
      .select({ value: count() })
      .from(cafeRestaurantMembershipsTable)
      .where(
        and(
          eq(cafeRestaurantMembershipsTable.profileId, profileId),
          isNull(cafeRestaurantMembershipsTable.removedAt),
        ),
      ),
    db
      .select({ value: count() })
      .from(cafeRestaurantInvitationsTable)
      .where(
        and(
          eq(cafeRestaurantInvitationsTable.profileId, profileId),
          eq(cafeRestaurantInvitationsTable.status, "PENDING"),
          gt(cafeRestaurantInvitationsTable.expiresAt, new Date()),
        ),
      ),
  ]);
  return {
    profileId,
    seatLimit: MAX_CAFE_TEAM_SEATS,
    seatsUsed: Number(activeCount[0]?.value ?? 0) + Number(pendingCount[0]?.value ?? 0),
    members: members.map((member) => ({
      ...member,
      createdAt: member.createdAt.toISOString(),
    })),
    invitations: invitations.map((invite) => invitationDto(invite)),
  };
}

async function sendCafeInvitation(
  invitation: CafeRestaurantInvitation,
  token: string,
  publicOrigin: string,
): Promise<{
  invitation: ReturnType<typeof invitationDto>;
  delivery: { sent: boolean; error: string | null };
}> {
  const delivery = await (invitationDeliveryOverride ??
    sendCafeRestaurantInvitationEmail)({
    to: invitation.email,
    expiresAt: invitation.expiresAt.toISOString(),
    joinUrl: `${publicOrigin}/cafe-team/join/${encodeURIComponent(token)}`,
  });
  const [updated] = await db
    .update(cafeRestaurantInvitationsTable)
    .set({
      deliveryStatus: delivery.sent ? "SENT" : "FAILED",
      deliveryError: delivery.sent
        ? null
        : delivery.error ?? "Invitation email could not be submitted.",
      updatedAt: new Date(),
    })
    .where(eq(cafeRestaurantInvitationsTable.id, invitation.id))
    .returning();
  return {
    invitation: invitationDto(
      updated ?? invitation,
      `/cafe-team/join/${encodeURIComponent(token)}`,
    ),
    delivery: { sent: delivery.sent, error: delivery.error ?? null },
  };
}

export async function createCafeRestaurantInvitation(input: {
  profileId: string;
  owner: User;
  body: CafeInvitationCreateInput;
  publicOrigin: string;
}) {
  assertOwner(input.owner);
  const access = await getCafeProfileAccess(input.profileId, input.owner);
  const email = normalizeEmail(input.body.email);
  const [existingUser] = await db
    .select({
      id: usersTable.id,
      role: usersTable.role,
      organizationId: usersTable.organizationId,
    })
    .from(usersTable)
    .where(sql`lower(${usersTable.email}) = ${email}`)
    .limit(1);
  if (
    existingUser &&
    (existingUser.role !== "CAFE_TEAM_MEMBER" ||
      existingUser.organizationId !== input.owner.organizationId)
  ) {
    throw new CafeConflictError(
      "This email already belongs to an account with a different access type or agency.",
    );
  }
  const token = randomBytes(32).toString("base64url");
  const result = await db.transaction(async (tx) => {
    await tx.execute(
      sql`select pg_advisory_xact_lock(hashtext(${`cafe-profile:${input.profileId}`}))`,
    );
    const [activeMember] = existingUser
      ? await tx
          .select({ id: cafeRestaurantMembershipsTable.id })
          .from(cafeRestaurantMembershipsTable)
          .where(
            and(
              eq(cafeRestaurantMembershipsTable.profileId, input.profileId),
              eq(cafeRestaurantMembershipsTable.userId, existingUser.id),
              isNull(cafeRestaurantMembershipsTable.removedAt),
            ),
          )
          .limit(1)
      : [undefined];
    if (activeMember) {
      throw new CafeConflictError("This person already has access to this Cafe.");
    }
    const [seats] = await tx
      .select({ value: count() })
      .from(cafeRestaurantMembershipsTable)
      .where(
        and(
          eq(cafeRestaurantMembershipsTable.profileId, input.profileId),
          isNull(cafeRestaurantMembershipsTable.removedAt),
        ),
      );
    const [pending] = await tx
      .select({ value: count() })
      .from(cafeRestaurantInvitationsTable)
      .where(
        and(
          eq(cafeRestaurantInvitationsTable.profileId, input.profileId),
          eq(cafeRestaurantInvitationsTable.status, "PENDING"),
          gt(cafeRestaurantInvitationsTable.expiresAt, new Date()),
        ),
      );
    if (
      Number(seats?.value ?? 0) + Number(pending?.value ?? 0) >=
      MAX_CAFE_TEAM_SEATS
    ) {
      throw new CafeConflictError("All five Cafe teammate seats are in use.");
    }
    await tx
      .update(cafeRestaurantInvitationsTable)
      .set({ status: "EXPIRED", updatedAt: new Date() })
      .where(
        and(
          eq(cafeRestaurantInvitationsTable.profileId, input.profileId),
          eq(cafeRestaurantInvitationsTable.status, "PENDING"),
          sql`${cafeRestaurantInvitationsTable.expiresAt} <= now()`,
        ),
      );
    const [duplicate] = await tx
      .select({ id: cafeRestaurantInvitationsTable.id })
      .from(cafeRestaurantInvitationsTable)
      .where(
        and(
          eq(cafeRestaurantInvitationsTable.profileId, input.profileId),
          eq(cafeRestaurantInvitationsTable.email, email),
          eq(cafeRestaurantInvitationsTable.status, "PENDING"),
          gt(cafeRestaurantInvitationsTable.expiresAt, new Date()),
        ),
      )
      .limit(1);
    if (duplicate) {
      throw new CafeConflictError("An active invitation already exists for this email.");
    }
    const [invitation] = await tx
      .insert(cafeRestaurantInvitationsTable)
      .values({
        organizationId: input.owner.organizationId!,
        profileId: input.profileId,
        invitedByUserId: input.owner.id,
        email,
        invitedName: input.body.invitedName?.trim() || null,
        tokenHash: hashToken(token),
        permission: input.body.permission,
        expiresAt: expiry(input.body.expiresInDays),
      })
      .returning();
    return invitation;
  });
  return sendCafeInvitation(result, token, input.publicOrigin);
}

export async function getPublicCafeRestaurantInvitation(token: string) {
  await assertCafeRestaurantSchemaReady();
  const [row] = await db
    .select({
      invitation: cafeRestaurantInvitationsTable,
      cafeName: cafeRestaurantProfilesTable.displayName,
      organizationName: organizationsTable.name,
    })
    .from(cafeRestaurantInvitationsTable)
    .innerJoin(
      cafeRestaurantProfilesTable,
      eq(cafeRestaurantProfilesTable.id, cafeRestaurantInvitationsTable.profileId),
    )
    .innerJoin(
      organizationsTable,
      eq(organizationsTable.id, cafeRestaurantInvitationsTable.organizationId),
    )
    .where(
      and(
        eq(cafeRestaurantInvitationsTable.tokenHash, hashToken(token)),
        eq(cafeRestaurantInvitationsTable.status, "PENDING"),
        gt(cafeRestaurantInvitationsTable.expiresAt, new Date()),
        eq(organizationsTable.status, "ACTIVE"),
      ),
    )
    .limit(1);
  if (!row) return null;
  return {
    id: row.invitation.id,
    email: row.invitation.email,
    profileId: row.invitation.profileId,
    cafeName: row.cafeName,
    organizationName: row.organizationName,
    invitedName: row.invitation.invitedName,
    permission: row.invitation.permission,
    expiresAt: row.invitation.expiresAt.toISOString(),
  };
}

export async function acceptCafeRestaurantInvitation(token: string, user: User) {
  await assertCafeRestaurantSchemaReady();
  return db.transaction(async (tx) => {
    await tx.execute(
      sql`select pg_advisory_xact_lock(hashtext(${`cafe-invite:${token}`}))`,
    );
    const [row] = await tx
      .select({ invitation: cafeRestaurantInvitationsTable })
      .from(cafeRestaurantInvitationsTable)
      .innerJoin(
        cafeRestaurantProfilesTable,
        eq(cafeRestaurantProfilesTable.id, cafeRestaurantInvitationsTable.profileId),
      )
      .innerJoin(
        organizationsTable,
        eq(organizationsTable.id, cafeRestaurantInvitationsTable.organizationId),
      )
      .where(
        and(
          eq(cafeRestaurantInvitationsTable.tokenHash, hashToken(token)),
          eq(cafeRestaurantInvitationsTable.status, "PENDING"),
          gt(cafeRestaurantInvitationsTable.expiresAt, new Date()),
          eq(organizationsTable.status, "ACTIVE"),
        ),
      )
      .limit(1);
    if (!row) {
      throw new CafeNotFoundError(
        "This invitation is invalid, expired, revoked, or unavailable.",
      );
    }
    if (normalizeEmail(user.email) !== normalizeEmail(row.invitation.email)) {
      throw new CafeInvitationEmailMismatchError(
        "Sign in with the invited email address to accept this invitation.",
      );
    }
    if (
      user.role !== "CAFE_TEAM_MEMBER" ||
      user.organizationId !== row.invitation.organizationId
    ) {
      throw new CafeForbiddenError(
        "This invitation cannot change an existing account's access type or agency.",
      );
    }
    await tx.execute(
      sql`select pg_advisory_xact_lock(hashtext(${`cafe-profile:${row.invitation.profileId}`}))`,
    );
    const [existingMembership] = await tx
      .select()
      .from(cafeRestaurantMembershipsTable)
      .where(
        and(
          eq(cafeRestaurantMembershipsTable.profileId, row.invitation.profileId),
          eq(cafeRestaurantMembershipsTable.userId, user.id),
        ),
      )
      .limit(1);
    if (!existingMembership || existingMembership.removedAt) {
      const [activeSeats] = await tx
        .select({ value: count() })
        .from(cafeRestaurantMembershipsTable)
        .where(
          and(
            eq(cafeRestaurantMembershipsTable.profileId, row.invitation.profileId),
            isNull(cafeRestaurantMembershipsTable.removedAt),
          ),
        );
      if (Number(activeSeats?.value ?? 0) >= MAX_CAFE_TEAM_SEATS) {
        throw new CafeConflictError("No Cafe teammate seats remain.");
      }
      if (existingMembership) {
        await tx
          .update(cafeRestaurantMembershipsTable)
          .set({
            permission: row.invitation.permission,
            removedAt: null,
            updatedAt: new Date(),
          })
          .where(eq(cafeRestaurantMembershipsTable.id, existingMembership.id));
      } else {
        await tx.insert(cafeRestaurantMembershipsTable).values({
          organizationId: row.invitation.organizationId,
          profileId: row.invitation.profileId,
          userId: user.id,
          permission: row.invitation.permission,
        });
      }
    }
    await tx
      .update(cafeRestaurantInvitationsTable)
      .set({
        status: "ACCEPTED",
        acceptedAt: new Date(),
        updatedAt: new Date(),
      })
      .where(eq(cafeRestaurantInvitationsTable.id, row.invitation.id));
    return {
      id: row.invitation.id,
      status: "ACCEPTED",
      profileId: row.invitation.profileId,
    };
  });
}

export async function updateCafeRestaurantInvitation(
  invitationId: string,
  permission: CafePermission,
  owner: User,
) {
  assertOwner(owner);
  const [invite] = await db
    .update(cafeRestaurantInvitationsTable)
    .set({ permission, updatedAt: new Date() })
    .where(
      and(
        eq(cafeRestaurantInvitationsTable.id, invitationId),
        eq(cafeRestaurantInvitationsTable.organizationId, owner.organizationId!),
        eq(cafeRestaurantInvitationsTable.status, "PENDING"),
      ),
    )
    .returning();
  if (!invite) throw new CafeNotFoundError("Pending invitation not found.");
  return invitationDto(invite);
}

export async function revokeCafeRestaurantInvitation(
  invitationId: string,
  owner: User,
) {
  assertOwner(owner);
  const [invite] = await db
    .update(cafeRestaurantInvitationsTable)
    .set({
      status: "REVOKED",
      revokedAt: new Date(),
      updatedAt: new Date(),
    })
    .where(
      and(
        eq(cafeRestaurantInvitationsTable.id, invitationId),
        eq(cafeRestaurantInvitationsTable.organizationId, owner.organizationId!),
        eq(cafeRestaurantInvitationsTable.status, "PENDING"),
      ),
    )
    .returning();
  if (!invite) throw new CafeNotFoundError("Pending invitation not found.");
  return { id: invite.id, status: invite.status, profileId: invite.profileId };
}

export async function resendCafeRestaurantInvitation(
  invitationId: string,
  owner: User,
  publicOrigin: string,
) {
  assertOwner(owner);
  const token = randomBytes(32).toString("base64url");
  const result = await db.transaction(async (tx) => {
    const [invite] = await tx
      .select()
      .from(cafeRestaurantInvitationsTable)
      .where(
        and(
          eq(cafeRestaurantInvitationsTable.id, invitationId),
          eq(cafeRestaurantInvitationsTable.organizationId, owner.organizationId!),
          eq(cafeRestaurantInvitationsTable.status, "PENDING"),
        ),
      )
      .limit(1);
    if (!invite) throw new CafeNotFoundError("Pending invitation not found.");
    if (invite.lastResentAt && invite.lastResentAt.getTime() > Date.now() - 60_000) {
      throw new CafeConflictError("Please wait before resending this invitation.");
    }
    const [updated] = await tx
      .update(cafeRestaurantInvitationsTable)
      .set({
        tokenHash: hashToken(token),
        expiresAt: expiry(),
        deliveryStatus: "NOT_SENT",
        deliveryError: null,
        lastResentAt: new Date(),
        updatedAt: new Date(),
      })
      .where(eq(cafeRestaurantInvitationsTable.id, invitationId))
      .returning();
    return updated;
  });
  return sendCafeInvitation(result, token, publicOrigin);
}

export async function updateCafeRestaurantMember(
  membershipId: string,
  permission: CafePermission,
  owner: User,
) {
  assertOwner(owner);
  const [member] = await db
    .update(cafeRestaurantMembershipsTable)
    .set({ permission, updatedAt: new Date() })
    .where(
      and(
        eq(cafeRestaurantMembershipsTable.id, membershipId),
        eq(cafeRestaurantMembershipsTable.organizationId, owner.organizationId!),
        isNull(cafeRestaurantMembershipsTable.removedAt),
      ),
    )
    .returning();
  if (!member) throw new CafeNotFoundError("Cafe teammate not found.");
  const [user] = await db
    .select({ name: usersTable.name, email: usersTable.email })
    .from(usersTable)
    .where(eq(usersTable.id, member.userId))
    .limit(1);
  return {
    id: member.id,
    userId: member.userId,
    name: user?.name ?? "",
    email: user?.email ?? "",
    permission: member.permission,
    createdAt: member.createdAt.toISOString(),
  };
}

export async function removeCafeRestaurantMember(
  membershipId: string,
  owner: User,
) {
  assertOwner(owner);
  const [member] = await db
    .update(cafeRestaurantMembershipsTable)
    .set({ removedAt: new Date(), updatedAt: new Date() })
    .where(
      and(
        eq(cafeRestaurantMembershipsTable.id, membershipId),
        eq(cafeRestaurantMembershipsTable.organizationId, owner.organizationId!),
        isNull(cafeRestaurantMembershipsTable.removedAt),
      ),
    )
    .returning();
  if (!member) throw new CafeNotFoundError("Cafe teammate not found.");
  return { id: member.id, status: "REMOVED", profileId: member.profileId };
}

