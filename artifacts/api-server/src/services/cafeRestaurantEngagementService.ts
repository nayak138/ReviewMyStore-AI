import {
  and,
  asc,
  eq,
  isNull,
} from "drizzle-orm";
import {
  businessesTable,
  campaignsTable,
  cafeRestaurantGameSettingsTable,
  cafeRestaurantMenuSettingsTable,
  cafeRestaurantOfferSettingsTable,
  cafeRestaurantOffersTable,
  cafeRestaurantProfilesTable,
  cafeRestaurantReviewKeywordsTable,
  cafeRestaurantReviewSettingsTable,
  cafeRestaurantWifiSettingsTable,
  db,
  organizationsTable,
} from "@workspace/db";
import type { CafeEngagementManagementInput } from "@workspace/api-zod";
import {
  CafeConflictError,
  CafeForbiddenError,
  CafeInvalidInputError,
  CafeNotFoundError,
  getCafeProfileAccess,
  readGuestTheme,
} from "./cafeRestaurantService";
import { assertCafeEngagementSchemaReady } from "./cafeRestaurantEngagementSchemaReadiness";

type Feature = "wifi" | "games" | "googleReviews" | "offers";
type WifiSettings = typeof cafeRestaurantWifiSettingsTable.$inferSelect;
type GameSettings = typeof cafeRestaurantGameSettingsTable.$inferSelect;
type ReviewSettings = typeof cafeRestaurantReviewSettingsTable.$inferSelect;
type OfferSettings = typeof cafeRestaurantOfferSettingsTable.$inferSelect;
type Keyword = typeof cafeRestaurantReviewKeywordsTable.$inferSelect;
type Offer = typeof cafeRestaurantOffersTable.$inferSelect;

function hasPublishedFeature(
  profile: typeof cafeRestaurantProfilesTable.$inferSelect,
  key: Feature,
): boolean {
  const snapshot = profile.publishedSnapshot;
  if (!snapshot || typeof snapshot !== "object") return false;
  const features = snapshot.features;
  return Boolean(
    features &&
      typeof features === "object" &&
      !Array.isArray(features) &&
      (features as Record<string, unknown>)[key] === true,
  );
}

function googleReviewUrl(placeId: string | null | undefined): string | null {
  return placeId
    ? `https://search.google.com/local/writereview?placeid=${encodeURIComponent(placeId)}`
    : null;
}

async function publishedCafe(slug: string) {
  await assertCafeEngagementSchemaReady();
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
    throw new CafeNotFoundError("Published Cafe utility not found.");
  }
  return row;
}

function assertCanManage(access: Awaited<ReturnType<typeof getCafeProfileAccess>>) {
  if (!access.isOwner && access.permission !== "MANAGE") {
    throw new CafeForbiddenError("Cafe manager permission is required.");
  }
}

async function readManagement(
  profileId: string,
  businessId: string | null,
  cafeName: string,
  placeId: string | null,
  canManage: boolean,
) {
  const [
    wifiRows,
    gameRows,
    reviewRows,
    keywordRows,
    offerSettingRows,
    offerRows,
    menuSettingsRows,
  ] = await Promise.all([
    db.select().from(cafeRestaurantWifiSettingsTable).where(eq(cafeRestaurantWifiSettingsTable.profileId, profileId)).limit(1),
    db.select().from(cafeRestaurantGameSettingsTable).where(eq(cafeRestaurantGameSettingsTable.profileId, profileId)).limit(1),
    db.select().from(cafeRestaurantReviewSettingsTable).where(eq(cafeRestaurantReviewSettingsTable.profileId, profileId)).limit(1),
    db.select().from(cafeRestaurantReviewKeywordsTable).where(eq(cafeRestaurantReviewKeywordsTable.profileId, profileId)).orderBy(asc(cafeRestaurantReviewKeywordsTable.category), asc(cafeRestaurantReviewKeywordsTable.sortOrder), asc(cafeRestaurantReviewKeywordsTable.createdAt)),
    db.select().from(cafeRestaurantOfferSettingsTable).where(eq(cafeRestaurantOfferSettingsTable.profileId, profileId)).limit(1),
    db.select().from(cafeRestaurantOffersTable).where(eq(cafeRestaurantOffersTable.profileId, profileId)).orderBy(asc(cafeRestaurantOffersTable.sortOrder), asc(cafeRestaurantOffersTable.createdAt)),
    db.select({ timeZone: cafeRestaurantMenuSettingsTable.timeZone }).from(cafeRestaurantMenuSettingsTable).where(eq(cafeRestaurantMenuSettingsTable.profileId, profileId)).limit(1),
  ]);
  const wifi = wifiRows[0] as WifiSettings | undefined;
  const games = gameRows[0] as GameSettings | undefined;
  const reviews = reviewRows[0] as ReviewSettings | undefined;
  const offersSetting = offerSettingRows[0] as OfferSettings | undefined;
  const campaignRows = reviews?.campaignId && businessId
    ? await db.select({ campaign: campaignsTable, business: businessesTable })
        .from(campaignsTable)
        .innerJoin(businessesTable, eq(businessesTable.id, campaignsTable.businessId))
        .where(and(
          eq(campaignsTable.id, reviews.campaignId),
          eq(campaignsTable.businessId, businessId),
        ))
        .limit(1)
    : [];
  const campaign = campaignRows[0]?.campaign;

  return {
    timeZone: menuSettingsRows[0]?.timeZone ?? "Asia/Kolkata",
    wifi: {
      enabled: wifi?.enabled ?? false,
      ssid: wifi?.ssid ?? "",
      networkType: wifi?.networkType ?? "SECURED",
      hasPassword: Boolean(wifi?.password),
    },
    games: {
      ticTacToeEnabled: games?.ticTacToeEnabled ?? false,
      memoryMatchEnabled: games?.memoryMatchEnabled ?? false,
    },
    reviews: {
      enabled: reviews?.enabled ?? false,
      campaignId: reviews?.campaignId ?? null,
      businessName: cafeName,
      campaignName: campaign?.name ?? null,
      googleReviewUrl: googleReviewUrl(placeId),
    },
    reviewKeywords: keywordRows.map((keyword: Keyword) => ({
      id: keyword.id,
      category: keyword.category,
      label: keyword.label,
      sortOrder: keyword.sortOrder,
    })),
    offersEnabled: offersSetting?.enabled ?? false,
    offers: offerRows.map((offer: Offer) => ({
      id: offer.id,
      title: offer.title,
      summary: offer.summary,
      terms: offer.terms,
      status: offer.status,
      scheduleType: offer.scheduleType,
      startsAt: offer.startsAt?.toISOString() ?? null,
      endsAt: offer.endsAt?.toISOString() ?? null,
      sortOrder: offer.sortOrder,
    })),
    canManage,
  };
}

export async function getCafeEngagementManagement(profileId: string, user: Parameters<typeof getCafeProfileAccess>[1]) {
  await assertCafeEngagementSchemaReady();
  const access = await getCafeProfileAccess(profileId, user);
  const campaigns = access.profile.businessId ? await db.select({
      id: campaignsTable.id,
      name: campaignsTable.name,
      status: campaignsTable.status,
    }).from(campaignsTable).where(and(
      eq(campaignsTable.businessId, access.profile.businessId),
      eq(campaignsTable.status, "ACTIVE"),
      isNull(campaignsTable.archivedAt),
      isNull(campaignsTable.deletedAt),
    )).orderBy(asc(campaignsTable.name)) : [];
  const data = await readManagement(
    profileId,
    access.profile.businessId,
    access.profile.displayName,
    access.profile.googlePlaceId,
    access.isOwner || access.permission === "MANAGE",
  );
  return {
    profileId,
    ...data,
    reviews: {
      ...data.reviews,
      businessName: access.profile.displayName,
      campaigns,
    },
  };
}

function validDate(value: string | Date | null | undefined, label: string): Date | null {
  if (value == null || value === "") return null;
  const date = value instanceof Date ? value : new Date(value);
  if (!Number.isFinite(date.getTime())) throw new CafeInvalidInputError(`${label} is not a valid date.`);
  return date;
}

function validateCollectionIds(
  inputIds: Array<string | null | undefined>,
  existingIds: Set<string>,
  label: string,
) {
  const seen = new Set<string>();
  for (const id of inputIds) {
    if (!id) continue;
    if (seen.has(id)) throw new CafeInvalidInputError(`${label} contains a repeated identifier.`);
    if (!existingIds.has(id)) throw new CafeInvalidInputError(`${label} includes an item from another Cafe.`);
    seen.add(id);
  }
}

export async function updateCafeEngagementManagement(
  profileId: string,
  input: CafeEngagementManagementInput,
  user: Parameters<typeof getCafeProfileAccess>[1],
) {
  await assertCafeEngagementSchemaReady();
  const access = await getCafeProfileAccess(profileId, user);
  assertCanManage(access);

  const ssid = input.wifi.ssid.trim();
  if (input.wifi.enabled && !ssid) {
    throw new CafeInvalidInputError("Enter the guest Wi-Fi network name before enabling it.");
  }
  if (ssid.length > 64) throw new CafeInvalidInputError("Wi-Fi network names can contain up to 64 characters.");
  if (input.wifi.passwordAction === "SET" && (!input.wifi.password || input.wifi.password.length > 128)) {
    throw new CafeInvalidInputError("Enter a guest Wi-Fi password of up to 128 characters.");
  }
  if (input.wifi.networkType === "OPEN" && input.wifi.passwordAction === "SET") {
    throw new CafeInvalidInputError("Open Wi-Fi networks do not use a password.");
  }
  const startById = input.offers.map((offer) => offer.id).filter((id): id is string => Boolean(id));
  if (new Set(startById).size !== startById.length) {
    throw new CafeInvalidInputError("Offers contain a repeated identifier.");
  }

  const [storedWifi] = await db.select({ password: cafeRestaurantWifiSettingsTable.password })
    .from(cafeRestaurantWifiSettingsTable)
    .where(eq(cafeRestaurantWifiSettingsTable.profileId, profileId))
    .limit(1);
  const wifiPassword =
    input.wifi.networkType === "OPEN" || input.wifi.passwordAction === "CLEAR"
      ? null
      : input.wifi.passwordAction === "SET"
        ? input.wifi.password!
        : storedWifi?.password ?? null;
  if (input.wifi.enabled && input.wifi.networkType === "SECURED" && !wifiPassword) {
    throw new CafeInvalidInputError("Add the guest Wi-Fi password before enabling a secured network.");
  }

  await db.transaction(async (tx) => {
    if (input.reviews.campaignId) {
      if (!access.profile.businessId) {
        throw new CafeInvalidInputError("Campaign links are only available for legacy Cafe profiles.");
      }
      const [campaign] = await tx.select({
        id: campaignsTable.id,
        businessId: campaignsTable.businessId,
        status: campaignsTable.status,
        archivedAt: campaignsTable.archivedAt,
        deletedAt: campaignsTable.deletedAt,
      }).from(campaignsTable).where(and(
        eq(campaignsTable.id, input.reviews.campaignId),
        eq(campaignsTable.businessId, access.profile.businessId),
      )).limit(1);
      if (!campaign || campaign.status !== "ACTIVE" || campaign.archivedAt || campaign.deletedAt) {
        throw new CafeInvalidInputError("Choose an active review campaign belonging to this Cafe.");
      }
    }
    if (input.reviews.enabled && !access.profile.googlePlaceId) {
      throw new CafeInvalidInputError("Add a Google Place ID before enabling Google Reviews.");
    }

    const existingKeywords = await tx.select({ id: cafeRestaurantReviewKeywordsTable.id })
      .from(cafeRestaurantReviewKeywordsTable)
      .where(eq(cafeRestaurantReviewKeywordsTable.profileId, profileId));
    validateCollectionIds(
      input.reviewKeywords.map((keyword) => keyword.id),
      new Set(existingKeywords.map((keyword) => keyword.id)),
      "Keywords",
    );
    const existingOffers = await tx.select({ id: cafeRestaurantOffersTable.id })
      .from(cafeRestaurantOffersTable)
      .where(eq(cafeRestaurantOffersTable.profileId, profileId));
    validateCollectionIds(
      input.offers.map((offer) => offer.id),
      new Set(existingOffers.map((offer) => offer.id)),
      "Offers",
    );

    for (const offer of input.offers) {
      const startsAt = validDate(offer.startsAt, "Offer start");
      const endsAt = validDate(offer.endsAt, "Offer end");
      if (offer.scheduleType === "SCHEDULED" && !startsAt) {
        throw new CafeInvalidInputError("Scheduled offers need a start time.");
      }
      if (offer.scheduleType === "SCHEDULED" && !endsAt) {
        throw new CafeInvalidInputError("Scheduled offers need an expiry time.");
      }
      if (offer.scheduleType === "IMMEDIATE" && startsAt) {
        throw new CafeInvalidInputError("Immediate offers cannot have a scheduled start.");
      }
      if (offer.scheduleType === "ONGOING" && (startsAt || endsAt)) {
        throw new CafeInvalidInputError("Ongoing offers cannot have start or expiry times.");
      }
      if (startsAt && endsAt && endsAt <= startsAt) {
        throw new CafeInvalidInputError("Offer expiry must be later than its start.");
      }
    }

    await tx.insert(cafeRestaurantWifiSettingsTable).values({
      profileId,
      enabled: input.wifi.enabled,
      ssid,
      networkType: input.wifi.networkType,
      password: wifiPassword,
      updatedAt: new Date(),
    }).onConflictDoUpdate({
      target: cafeRestaurantWifiSettingsTable.profileId,
      set: { enabled: input.wifi.enabled, ssid, networkType: input.wifi.networkType, password: wifiPassword, updatedAt: new Date() },
    });
    await tx.insert(cafeRestaurantGameSettingsTable).values({
      profileId,
      ticTacToeEnabled: input.games.ticTacToeEnabled,
      memoryMatchEnabled: input.games.memoryMatchEnabled,
      updatedAt: new Date(),
    }).onConflictDoUpdate({
      target: cafeRestaurantGameSettingsTable.profileId,
      set: { ticTacToeEnabled: input.games.ticTacToeEnabled, memoryMatchEnabled: input.games.memoryMatchEnabled, updatedAt: new Date() },
    });
    await tx.insert(cafeRestaurantReviewSettingsTable).values({
      profileId,
      enabled: input.reviews.enabled,
      campaignId: input.reviews.campaignId,
      updatedAt: new Date(),
    }).onConflictDoUpdate({
      target: cafeRestaurantReviewSettingsTable.profileId,
      set: { enabled: input.reviews.enabled, campaignId: input.reviews.campaignId, updatedAt: new Date() },
    });
    await tx.insert(cafeRestaurantOfferSettingsTable).values({
      profileId,
      enabled: input.offersEnabled,
      updatedAt: new Date(),
    }).onConflictDoUpdate({
      target: cafeRestaurantOfferSettingsTable.profileId,
      set: { enabled: input.offersEnabled, updatedAt: new Date() },
    });

    await tx.delete(cafeRestaurantReviewKeywordsTable)
      .where(eq(cafeRestaurantReviewKeywordsTable.profileId, profileId));
    if (input.reviewKeywords.length) {
      await tx.insert(cafeRestaurantReviewKeywordsTable).values(input.reviewKeywords.map((keyword, index) => ({
        id: keyword.id ?? undefined,
        profileId,
        category: keyword.category,
        label: keyword.label.trim(),
        sortOrder: keyword.sortOrder ?? index,
        updatedAt: new Date(),
      })));
    }

    await tx.delete(cafeRestaurantOffersTable).where(eq(cafeRestaurantOffersTable.profileId, profileId));
    if (input.offers.length) {
      await tx.insert(cafeRestaurantOffersTable).values(input.offers.map((offer, index) => ({
        id: offer.id ?? undefined,
        profileId,
        title: offer.title.trim(),
        summary: offer.summary.trim(),
        terms: offer.terms.trim(),
        status: offer.status,
        scheduleType: offer.scheduleType,
        startsAt: validDate(offer.startsAt, "Offer start"),
        endsAt: validDate(offer.endsAt, "Offer end"),
        sortOrder: offer.sortOrder ?? index,
        updatedAt: new Date(),
      })));
    }
  });
  return getCafeEngagementManagement(profileId, user);
}

export async function getPublicCafeEngagement(slug: string) {
  const { profile } = await publishedCafe(slug);
  const [wifiRows, gameRows, reviewRows, offerRows] = await Promise.all([
    db.select().from(cafeRestaurantWifiSettingsTable).where(eq(cafeRestaurantWifiSettingsTable.profileId, profile.id)).limit(1),
    db.select().from(cafeRestaurantGameSettingsTable).where(eq(cafeRestaurantGameSettingsTable.profileId, profile.id)).limit(1),
    db.select().from(cafeRestaurantReviewSettingsTable).where(eq(cafeRestaurantReviewSettingsTable.profileId, profile.id)).limit(1),
    db.select().from(cafeRestaurantOfferSettingsTable).where(eq(cafeRestaurantOfferSettingsTable.profileId, profile.id)).limit(1),
  ]);
  const wifi = wifiRows[0];
  const games = gameRows[0];
  const reviews = reviewRows[0];
  const offers = offerRows[0];
  const reviewAvailable = Boolean(
    reviews?.enabled &&
    publishedGooglePlaceId(profile) &&
    hasPublishedFeature(profile, "googleReviews"),
  );
  const offerAvailable = Boolean(offers?.enabled && hasPublishedFeature(profile, "offers"));
  const wifiAvailable = Boolean(wifi?.enabled && wifi.ssid && hasPublishedFeature(profile, "wifi"));
  return {
    cafeName: String(profile.publishedSnapshot?.displayName ?? profile.displayName),
    brandColor: typeof profile.publishedSnapshot?.brandColor === "string" ? profile.publishedSnapshot.brandColor : null,
    guestTheme: readGuestTheme(profile.publishedSnapshot?.guestTheme),
    wifiEnabled: wifiAvailable,
    games: {
      ticTacToe: Boolean(games?.ticTacToeEnabled && hasPublishedFeature(profile, "games")),
      memoryMatch: Boolean(games?.memoryMatchEnabled && hasPublishedFeature(profile, "games")),
    },
    reviewsEnabled: reviewAvailable,
    offersEnabled: offerAvailable,
  };
}

function publishedGooglePlaceId(
  profile: typeof cafeRestaurantProfilesTable.$inferSelect,
): string | null {
  if (profile.publishedGooglePlaceId) return profile.publishedGooglePlaceId;
  const contact = profile.publishedSnapshot?.businessContact;
  if (contact && typeof contact === "object" && !Array.isArray(contact)) {
    const id = (contact as Record<string, unknown>).googlePlaceId;
    return typeof id === "string" && id.trim() ? id : null;
  }
  return null;
}

export async function getPublicCafeWifiCredential(slug: string) {
  const { profile } = await publishedCafe(slug);
  if (!hasPublishedFeature(profile, "wifi")) throw new CafeNotFoundError();
  const [settings] = await db.select().from(cafeRestaurantWifiSettingsTable)
    .where(and(
      eq(cafeRestaurantWifiSettingsTable.profileId, profile.id),
      eq(cafeRestaurantWifiSettingsTable.enabled, true),
    )).limit(1);
  if (!settings || !settings.ssid) throw new CafeNotFoundError();
  return {
    brandColor: typeof profile.publishedSnapshot?.brandColor === "string" ? profile.publishedSnapshot.brandColor : null,
    guestTheme: readGuestTheme(profile.publishedSnapshot?.guestTheme),
    ssid: settings.ssid,
    networkType: settings.networkType,
    password: settings.networkType === "OPEN" ? null : settings.password,
  };
}

export class CafeReviewDraftUnavailableError extends Error {}

async function publicReviewContext(slug: string) {
  const { profile } = await publishedCafe(slug);
  if (!hasPublishedFeature(profile, "googleReviews")) throw new CafeNotFoundError();
  const [settings] = await db.select().from(cafeRestaurantReviewSettingsTable)
    .where(and(
      eq(cafeRestaurantReviewSettingsTable.profileId, profile.id),
      eq(cafeRestaurantReviewSettingsTable.enabled, true),
    )).limit(1);
  const placeId = publishedGooglePlaceId(profile);
  if (!settings?.enabled || !placeId) throw new CafeNotFoundError();
  let linkedCampaign: {
    business: typeof businessesTable.$inferSelect;
    campaign: typeof campaignsTable.$inferSelect;
  } | null = null;
  if (settings.campaignId && profile.businessId) {
    const [row] = await db
      .select({ business: businessesTable, campaign: campaignsTable })
      .from(campaignsTable)
      .innerJoin(businessesTable, eq(businessesTable.id, campaignsTable.businessId))
      .where(
        and(
          eq(campaignsTable.id, settings.campaignId),
          eq(campaignsTable.businessId, profile.businessId),
          eq(campaignsTable.status, "ACTIVE"),
          isNull(campaignsTable.archivedAt),
          isNull(campaignsTable.deletedAt),
          eq(businessesTable.status, "ACTIVE"),
          isNull(businessesTable.archivedAt),
          isNull(businessesTable.deletedAt),
        ),
      )
      .limit(1);
    if (row) linkedCampaign = row;
  }
  return { profile, placeId, googleReviewUrl: googleReviewUrl(placeId)!, linkedCampaign };
}

export async function getPublicCafeReviewSettings(slug: string) {
  const { profile, googleReviewUrl: url, linkedCampaign } = await publicReviewContext(slug);
  const keywords = await db.select().from(cafeRestaurantReviewKeywordsTable)
    .where(eq(cafeRestaurantReviewKeywordsTable.profileId, profile.id))
    .orderBy(asc(cafeRestaurantReviewKeywordsTable.category), asc(cafeRestaurantReviewKeywordsTable.sortOrder), asc(cafeRestaurantReviewKeywordsTable.createdAt));
  return {
    cafeName: String(profile.publishedSnapshot?.displayName ?? profile.displayName),
    brandColor: typeof profile.publishedSnapshot?.brandColor === "string" ? profile.publishedSnapshot.brandColor : null,
    guestTheme: readGuestTheme(profile.publishedSnapshot?.guestTheme),
    businessSlug: linkedCampaign?.business.slug ?? null,
    campaignSlug: linkedCampaign?.campaign.slug ?? null,
    aiDraftingAvailable: Boolean(profile.publicReviewUsageAccountId),
    googleReviewUrl: url,
    productServiceKeywords: keywords.filter((keyword) => keyword.category === "PRODUCT_SERVICE").map((keyword) => ({ id: keyword.id, category: keyword.category, label: keyword.label, sortOrder: keyword.sortOrder })),
    experienceKeywords: keywords.filter((keyword) => keyword.category === "EXPERIENCE").map((keyword) => ({ id: keyword.id, category: keyword.category, label: keyword.label, sortOrder: keyword.sortOrder })),
  };
}

export async function validatePublicCafeReviewSelection(
  slug: string,
  productServiceIds: string[],
  experienceIds: string[],
) {
  const { profile } = await publicReviewContext(slug);
  if (!profile.publicReviewUsageAccountId) {
    throw new CafeReviewDraftUnavailableError(
      "AI review drafting is not enabled for this Cafe. You can write your review directly on Google.",
    );
  }
  const selectedIds = [...productServiceIds, ...experienceIds];
  if (new Set(selectedIds).size !== selectedIds.length) {
    throw new CafeInvalidInputError("Choose each review keyword only once.");
  }
  const keywords = selectedIds.length
    ? await db.select().from(cafeRestaurantReviewKeywordsTable).where(and(
        eq(cafeRestaurantReviewKeywordsTable.profileId, profile.id),
      ))
    : [];
  const byId = new Map(keywords.map((keyword) => [keyword.id, keyword]));
  const selectedProduct = productServiceIds.map((id) => byId.get(id));
  const selectedExperience = experienceIds.map((id) => byId.get(id));
  if (selectedProduct.some((keyword) => !keyword || keyword.category !== "PRODUCT_SERVICE") ||
      selectedExperience.some((keyword) => !keyword || keyword.category !== "EXPERIENCE")) {
    throw new CafeInvalidInputError("Selected review keywords are no longer available.");
  }
  return {
    cafe: {
      profileId: profile.id,
      organizationId: profile.organizationId,
      usageAccountId: profile.publicReviewUsageAccountId,
      businessId: profile.businessId,
      name: String(profile.publishedSnapshot?.displayName ?? profile.displayName),
      defaultLanguage: typeof profile.publishedSnapshot?.defaultLanguage === "string"
        ? profile.publishedSnapshot.defaultLanguage
        : profile.defaultLanguage,
    },
    keywords: [...selectedProduct, ...selectedExperience].map((keyword) => keyword!.label),
  };
}

export async function getPublicCafeOffers(slug: string, now = new Date()) {
  const { profile } = await publishedCafe(slug);
  if (!hasPublishedFeature(profile, "offers")) throw new CafeNotFoundError();
  const [settings] = await db.select().from(cafeRestaurantOfferSettingsTable)
    .where(and(
      eq(cafeRestaurantOfferSettingsTable.profileId, profile.id),
      eq(cafeRestaurantOfferSettingsTable.enabled, true),
    )).limit(1);
  if (!settings) throw new CafeNotFoundError();
  const [menuSettings] = await db.select({ timeZone: cafeRestaurantMenuSettingsTable.timeZone })
    .from(cafeRestaurantMenuSettingsTable)
    .where(eq(cafeRestaurantMenuSettingsTable.profileId, profile.id))
    .limit(1);
  const offers = await db.select().from(cafeRestaurantOffersTable).where(and(
    eq(cafeRestaurantOffersTable.profileId, profile.id),
    eq(cafeRestaurantOffersTable.status, "PUBLISHED"),
  )).orderBy(asc(cafeRestaurantOffersTable.sortOrder), asc(cafeRestaurantOffersTable.createdAt));
  const visibleOffers = offers.filter((offer) =>
    (!offer.startsAt || offer.startsAt <= now) &&
    (!offer.endsAt || offer.endsAt > now),
  ).map((offer: Offer) => ({
    id: offer.id,
    title: offer.title,
    summary: offer.summary,
    terms: offer.terms,
    startsAt: offer.startsAt?.toISOString() ?? null,
    endsAt: offer.endsAt?.toISOString() ?? null,
  }));
  return {
    cafeName: String(profile.publishedSnapshot?.displayName ?? profile.displayName),
    brandColor: typeof profile.publishedSnapshot?.brandColor === "string" ? profile.publishedSnapshot.brandColor : null,
    guestTheme: readGuestTheme(profile.publishedSnapshot?.guestTheme),
    timeZone: menuSettings?.timeZone ?? "Asia/Kolkata",
    offers: visibleOffers,
  };
}
