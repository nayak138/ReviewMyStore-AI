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
} from "../lib/objectStorage";
import {
  ObjectPermission,
  canAccessObject,
  getObjectAclPolicy,
  setObjectAclPolicy,
} from "../lib/objectAcl";
import {
  sendCafeRestaurantInvitationEmail,
  type InvitationDeliveryResult,
} from "./notificationService";
import { assertCafeRestaurantSchemaReady } from "./cafeRestaurantSchemaReadiness";

const MAX_CAFE_TEAM_SEATS = 5;
const DEFAULT_INVITATION_DAYS = 14;
const objectStorage = new ObjectStorageService();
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

type CafePermission = "VIEW" | "MANAGE";
type CafeAssetType = "logo" | "cover";

interface CafeProfileAccess {
  profile: CafeRestaurantProfile;
  business: typeof businessesTable.$inferSelect;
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

function publicAssetUrl(slug: string, assetType: CafeAssetType) {
  return `/api/v1/public/cafes/${encodeURIComponent(slug)}/assets/${assetType}`;
}

function businessContact(business: typeof businessesTable.$inferSelect) {
  return {
    address: business.address,
    phone: business.phone,
    website: business.website,
    instagramUrl: business.instagramUrl,
    facebookUrl: business.facebookUrl,
    whatsappNumber: business.whatsappNumber,
    latitude: business.latitude,
    longitude: business.longitude,
    placeImageUrl: business.placeImageUrl,
  };
}

function profileDto(
  profile: CafeRestaurantProfile,
  business: typeof businessesTable.$inferSelect,
  permission: CafePermission,
  isOwner: boolean,
) {
  return {
    id: profile.id,
    organizationId: profile.organizationId,
    businessId: profile.businessId,
    businessName: business.name,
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
    features: safeFeatures(profile.features),
    status: profile.status,
    publishedAt: profile.publishedAt?.toISOString() ?? null,
    canManage: isOwner || permission === "MANAGE",
    canManageTeam: isOwner,
    businessContact: businessContact(business),
  };
}

function activeBusinessWhere() {
  return and(
    eq(businessesTable.status, "ACTIVE"),
    isNull(businessesTable.archivedAt),
    isNull(businessesTable.deletedAt),
  );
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
    eq(businessesTable.organizationId, user.organizationId),
    activeBusinessWhere(),
  );

  if (user.role === "OWNER") {
    const [row] = await db
      .select({ profile: cafeRestaurantProfilesTable, business: businessesTable })
      .from(cafeRestaurantProfilesTable)
      .innerJoin(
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
    .innerJoin(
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
      .innerJoin(
        businessesTable,
        eq(businessesTable.id, cafeRestaurantProfilesTable.businessId),
      )
      .where(
        and(
          eq(cafeRestaurantProfilesTable.organizationId, user.organizationId),
          eq(businessesTable.organizationId, user.organizationId),
          activeBusinessWhere(),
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
    .innerJoin(
      businessesTable,
      eq(businessesTable.id, cafeRestaurantProfilesTable.businessId),
    )
    .where(
      and(
        eq(cafeRestaurantMembershipsTable.userId, user.id),
        eq(cafeRestaurantMembershipsTable.organizationId, user.organizationId),
        isNull(cafeRestaurantMembershipsTable.removedAt),
        eq(cafeRestaurantProfilesTable.organizationId, user.organizationId),
        eq(businessesTable.organizationId, user.organizationId),
        activeBusinessWhere(),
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
    await tx.execute(
      sql`select pg_advisory_xact_lock(hashtext(${`cafe-business:${input.businessId}`}))`,
    );
    const [business] = await tx
      .select()
      .from(businessesTable)
      .where(
        and(
          eq(businessesTable.id, input.businessId),
          eq(businessesTable.organizationId, owner.organizationId!),
          activeBusinessWhere(),
        ),
      )
      .limit(1);
    if (!business) throw new CafeNotFoundError("Business not found.");
    const [existing] = await tx
      .select({ id: cafeRestaurantProfilesTable.id })
      .from(cafeRestaurantProfilesTable)
      .where(eq(cafeRestaurantProfilesTable.businessId, input.businessId))
      .limit(1);
    if (existing) {
      throw new CafeConflictError("This business already has a Cafe profile.");
    }
    const slug = await generateUniqueSlug(business.name, tx);
    const [profile] = await tx
      .insert(cafeRestaurantProfilesTable)
      .values({
        organizationId: owner.organizationId!,
        businessId: business.id,
        slug,
        displayName: business.name,
        brandColor: business.brandColor,
        welcomeMessage: business.welcomeMessage,
      })
      .returning();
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
  if (input.features !== undefined) update.features = safeFeatures(input.features);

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
    features: safeFeatures(access.profile.features),
    businessContact: businessContact(access.business),
  };
  const nextPaths = [
    access.profile.logoObjectPath,
    access.profile.coverObjectPath,
  ].filter((value): value is string => !!value);
  for (const path of new Set(nextPaths)) await setAssetVisibility(path, "public");
  for (const path of new Set(previousPaths)) {
    if (!nextPaths.includes(path)) await setAssetVisibility(path, "private");
  }

  const [updated] = await db
    .update(cafeRestaurantProfilesTable)
    .set({
      status: "PUBLISHED",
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

export async function getPublicCafeRestaurant(slug: string) {
  await assertCafeRestaurantSchemaReady();
  const [row] = await db
    .select({ profile: cafeRestaurantProfilesTable, googleRating: businessesTable.googleRating, googleReviewCount: businessesTable.googleReviewCount })
    .from(cafeRestaurantProfilesTable)
    .innerJoin(
      businessesTable,
      eq(businessesTable.id, cafeRestaurantProfilesTable.businessId),
    )
    .where(
      and(
        eq(cafeRestaurantProfilesTable.slug, slug),
        eq(cafeRestaurantProfilesTable.status, "PUBLISHED"),
        activeBusinessWhere(),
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
  const contact =
    snapshot.businessContact &&
    typeof snapshot.businessContact === "object" &&
    !Array.isArray(snapshot.businessContact)
      ? snapshot.businessContact
      : {};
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
    googleRating: typeof row.googleRating === "number" && Number.isFinite(row.googleRating) && row.googleRating >= 1 && row.googleRating <= 5 ? row.googleRating : null,
    googleReviewCount: typeof row.googleReviewCount === "number" && Number.isInteger(row.googleReviewCount) && row.googleReviewCount >= 0 ? row.googleReviewCount : null,
    welcomeMessage:
      typeof snapshot.welcomeMessage === "string"
        ? snapshot.welcomeMessage
        : null,
    logoUrl: logoObjectPath ? publicAssetUrl(slug, "logo") : null,
    coverUrl: coverObjectPath ? publicAssetUrl(slug, "cover") : null,
    xUrl: typeof snapshot.xUrl === "string" ? snapshot.xUrl : null,
    youtubeUrl: typeof snapshot.youtubeUrl === "string" ? snapshot.youtubeUrl : null,
    features: safeFeatures(snapshot.features as CafeFeatures | null),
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
) {
  await assertCafeRestaurantSchemaReady();
  const [row] = await db
    .select({ profile: cafeRestaurantProfilesTable })
    .from(cafeRestaurantProfilesTable)
    .innerJoin(
      businessesTable,
      eq(businessesTable.id, cafeRestaurantProfilesTable.businessId),
    )
    .where(
      and(
        eq(cafeRestaurantProfilesTable.slug, slug),
        eq(cafeRestaurantProfilesTable.status, "PUBLISHED"),
        activeBusinessWhere(),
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
  const file = await objectStorage.getObjectEntityFile(objectPath);
  const allowed = await canAccessObject({
    objectFile: file,
    requestedPermission: ObjectPermission.READ,
  });
  if (!allowed) throw new CafeNotFoundError("Cafe image not found.");
  return objectStorage.downloadObject(file);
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
    .innerJoin(
      businessesTable,
      eq(businessesTable.id, cafeRestaurantProfilesTable.businessId),
    )
    .where(
      and(
        eq(cafeRestaurantInvitationsTable.tokenHash, hashToken(token)),
        eq(cafeRestaurantInvitationsTable.status, "PENDING"),
        gt(cafeRestaurantInvitationsTable.expiresAt, new Date()),
        eq(organizationsTable.status, "ACTIVE"),
        eq(businessesTable.status, "ACTIVE"),
        isNull(businessesTable.archivedAt),
        isNull(businessesTable.deletedAt),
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
        businessesTable,
        eq(businessesTable.id, cafeRestaurantProfilesTable.businessId),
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
          eq(businessesTable.status, "ACTIVE"),
          isNull(businessesTable.archivedAt),
          isNull(businessesTable.deletedAt),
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

