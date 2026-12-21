import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, before, test } from "node:test";
import express from "express";
import type { Server } from "node:http";
import { eq } from "drizzle-orm";
import {
  businessesTable,
  cafeRestaurantMembershipsTable,
  cafeRestaurantSurpriseMeReservationsTable,
  cafeRestaurantSurpriseMeUsagePeriodsTable,
  db,
  organizationsTable,
  pool,
  usersTable,
  type User,
} from "@workspace/db";
import { assertIsolatedTestDatabase } from "../testSupport/isolatedTestDatabase.js";
import { setCafeRestaurantSchemaReadinessProbeForTests } from "../services/cafeRestaurantSchemaReadiness";
import { setCafeMenuSchemaReadinessProbeForTests } from "../services/cafeMenuSchemaReadiness";
import { setCafeSurpriseMeSchemaReadinessProbeForTests } from "../services/cafeSurpriseMeSchemaReadiness";
import {
  setSurpriseMeAiClientForTests,
  SurpriseMeAiCallError,
  type SurpriseMeAiClient,
  type SurpriseMeAiRequest,
} from "../services/cafeSurpriseMeAi";
import { setSurpriseMeCacheAdapterForTests } from "../services/cafeSurpriseMeCache";
import {
  setSurpriseMePlatformScopeNamespaceForTests,
  surpriseMePlatformScopeKey,
} from "../services/cafeSurpriseMeUsage";

const runId = randomUUID().replaceAll("-", "").slice(0, 12);
// Isolate platform-wide spending from the genuine shared PLATFORM:{day} row.
const platformNamespace = `route-${runId}`;
const testPlatformScopeKeys = new Set<string>();
const ownerClerkId = `cafe-sm-owner-${runId}`;
const managerClerkId = `cafe-sm-manager-${runId}`;
const viewerClerkId = `cafe-sm-viewer-${runId}`;
const otherOwnerClerkId = `cafe-sm-other-${runId}`;

let organizationId = "";
let otherOrganizationId = "";
let profileId = "";
let profileSlug = "";
let startersCategoryId = "";
let mainsCategoryId = "";
let drinksCategoryId = "";
let paneerItemId = "";
let paneerVariantId = "";
let chickenItemId = "";
let chickenVariantId = "";
let dalItemId = "";
let dalVariantId = "";
let mocktailItemId = "";
let mocktailVariantId = "";
let server: Server;
let base = "";
let owner: User;
let manager: User;
let viewer: User;

const memoryCache = new Map<string, string>();
const requestCacheReads: Array<{ key: string; hit: boolean }> = [];
let aiCalls: SurpriseMeAiRequest[] = [];
let aiHandler: SurpriseMeAiClient["complete"] = async () => ({
  content: JSON.stringify({
    intent: {
      requiredTerms: [],
      excludedTerms: [],
      softPreferences: [],
      unsupportedExplicit: [],
      requestedCounts: [],
      onlyTerms: [],
    },
    items: [
      { candidateIndex: 0, quantity: 1 },
      { candidateIndex: 1, quantity: 1 },
    ],
  }),
  inputTokens: 400,
  outputTokens: 60,
  costNanoUsd: 380_000,
  latencyMs: 120,
  truncated: false,
});

async function readJson<T>(response: Response): Promise<T> {
  return (await response.json()) as T;
}

function authHeaders(clerkUserId: string, extra: Record<string, string> = {}) {
  return {
    "x-test-clerk-user": clerkUserId,
    "content-type": "application/json",
    ...extra,
  };
}

let targetVerified = false;
before(async () => {
  await assertIsolatedTestDatabase(pool);
  targetVerified = true;

  setCafeRestaurantSchemaReadinessProbeForTests(async () => true);
  setCafeMenuSchemaReadinessProbeForTests(async () => true);
  setCafeSurpriseMeSchemaReadinessProbeForTests(async () => true);
  setSurpriseMePlatformScopeNamespaceForTests(platformNamespace);
  setSurpriseMeCacheAdapterForTests({
    async get(key) {
      const value = memoryCache.get(key) ?? null;
      if (key.startsWith("cafe-surprise-me:request:")) requestCacheReads.push({ key, hit: value !== null });
      return value;
    },
    async set(key, value) {
      memoryCache.set(key, value);
    },
  });
  setSurpriseMeAiClientForTests({
    async complete(req) {
      testPlatformScopeKeys.add(surpriseMePlatformScopeKey(new Date().toISOString().slice(0, 10)));
      aiCalls.push(req);
      return aiHandler(req);
    },
  });

  const [organization] = await db
    .insert(organizationsTable)
    .values({
      name: `Surprise Me Org ${runId}`,
      slug: `surprise-me-org-${runId}`,
      status: "ACTIVE",
      cafeRestaurantsLimit: 10,
    })
    .returning();
  organizationId = organization.id;

  const [otherOrg] = await db
    .insert(organizationsTable)
    .values({
      name: `Other Org ${runId}`,
      slug: `other-org-${runId}`,
      status: "ACTIVE",
      cafeRestaurantsLimit: 10,
    })
    .returning();
  otherOrganizationId = otherOrg.id;

  [owner] = await db
    .insert(usersTable)
    .values({
      organizationId,
      clerkUserId: ownerClerkId,
      name: "Owner",
      email: `sm-owner-${runId}@example.com`,
      role: "OWNER",
      status: "ACTIVE",
    })
    .returning();
  [manager] = await db
    .insert(usersTable)
    .values({
      organizationId,
      clerkUserId: managerClerkId,
      name: "Manager",
      email: `sm-manager-${runId}@example.com`,
      role: "CAFE_TEAM_MEMBER",
      status: "ACTIVE",
    })
    .returning();
  [viewer] = await db
    .insert(usersTable)
    .values({
      organizationId,
      clerkUserId: viewerClerkId,
      name: "Viewer",
      email: `sm-viewer-${runId}@example.com`,
      role: "CAFE_TEAM_MEMBER",
      status: "ACTIVE",
    })
    .returning();
  await db.insert(usersTable).values({
    organizationId: otherOrganizationId,
    clerkUserId: otherOwnerClerkId,
    name: "Other Owner",
    email: `sm-other-${runId}@example.com`,
    role: "OWNER",
    status: "ACTIVE",
  });

  const [business] = await db
    .insert(businessesTable)
    .values({
      organizationId,
      name: `Spice Garden ${runId}`,
      category: "Restaurant",
      slug: `spice-garden-${runId}`,
      status: "ACTIVE",
    })
    .returning();

  const { default: cafeRouter } = await import("./cafeRestaurant");
  const { default: cafeMenuRouter } = await import("./cafeRestaurantMenu");
  const { default: surpriseRouter } = await import("./cafeRestaurantSurpriseMe");

  const app = express();
  app.set("trust proxy", 1);
  app.use(express.json());
  app.use((req, _res, next) => {
    const clerkUserId = req.header("x-test-clerk-user") ?? null;
    const authFn = () => ({ userId: clerkUserId, tokenType: "session_token" });
    Object.assign(authFn, { [Symbol.for("@clerk/express.auth")]: true });
    (req as unknown as { auth: typeof authFn }).auth = authFn;
    (req as unknown as { log: { error: () => void; warn: () => void } }).log = {
      error: () => {},
      warn: () => {},
    };
    next();
  });
  app.use("/api/v1", cafeRouter);
  app.use("/api/v1", cafeMenuRouter);
  app.use("/api/v1", surpriseRouter);

  server = app.listen(0);
  await new Promise<void>((resolve) => server.once("listening", resolve));
  const address = server.address();
  if (!address || typeof address === "string") throw new Error("No port.");
  base = `http://127.0.0.1:${address.port}/api/v1`;

  // Create and publish Cafe profile with menu & surpriseMe enabled
  const created = await fetch(`${base}/cafe-restaurant/profiles`, {
    method: "POST",
    headers: authHeaders(ownerClerkId),
    body: JSON.stringify({
      businessId: business.id,
      displayName: "Spice Garden",
      slug: `spice-garden-${runId}`,
      features: {
        menu: true,
        surpriseMe: true,
        wifi: false,
        games: false,
        googleReviews: false,
        offers: false,
      },
    }),
  });
  assert.equal(created.status, 201);
  const createdBody = await readJson<{ id: string; slug: string }>(created);
  profileId = createdBody.id;
  profileSlug = createdBody.slug;

  await db.insert(cafeRestaurantMembershipsTable).values([
    { organizationId, profileId, userId: manager.id, permission: "MANAGE" },
    { organizationId, profileId, userId: viewer.id, permission: "VIEW" },
  ]);

  const { updateCafeRestaurantProfile } = await import("../services/cafeRestaurantService.ts");
  await updateCafeRestaurantProfile(profileId, { brandColor: "#253c68", guestTheme: { secondary: "#e0e7f5", accent: "#d7a64a", background: "#f5f7fc" } }, owner);
  const pubProfile = await fetch(
    `${base}/cafe-restaurant/profiles/${profileId}/publish`,
    { method: "POST", headers: authHeaders(ownerClerkId) },
  );
  assert.equal(pubProfile.status, 200);

  // Create categories and dishes
  const makeCat = async (name: string) => {
    const res = await fetch(
      `${base}/cafe-restaurant/profiles/${profileId}/menu/categories`,
      {
        method: "POST",
        headers: authHeaders(ownerClerkId),
        body: JSON.stringify({ name }),
      },
    );
    assert.equal(res.status, 201);
    return (await readJson<{ id: string }>(res)).id;
  };
  startersCategoryId = await makeCat("Starters");
  mainsCategoryId = await makeCat("Main Course");
  drinksCategoryId = await makeCat("Beverages");

  const makeItem = async (
    categoryId: string,
    name: string,
    diet: "VEG" | "NON_VEG",
    pricePaise: number,
    courseRole: "STARTER" | "MAIN" | "BEVERAGE",
    serving?: { min: number; max: number; note?: string | null },
  ) => {
    const res = await fetch(
      `${base}/cafe-restaurant/profiles/${profileId}/menu/items`,
      {
        method: "POST",
        headers: authHeaders(ownerClerkId),
        body: JSON.stringify({
          categoryId,
          name,
          description: null,
          diet,
          dietConfirmed: true,
          courseRole,
          courseRoleConfirmed: true,
          allergens: [],
          portionLabel: null,
          badge: null,
          available: true,
          variants: [
            {
              label: "Regular",
              pricePaise,
              ...(serving
                ? {
                    servesPeopleMin: serving.min,
                    servesPeopleMax: serving.max,
                    servingNote: serving.note ?? null,
                    servingConfirmed: true,
                  }
                : {}),
            },
          ],
        }),
      },
    );
    assert.equal(res.status, 201);
    const body = await readJson<{
      id: string;
      variants: Array<{ id: string }>;
    }>(res);
    return { itemId: body.id, variantId: body.variants[0]!.id };
  };

  ({ itemId: paneerItemId, variantId: paneerVariantId } = await makeItem(
    startersCategoryId,
    "Tandoori Paneer Tikka",
    "VEG",
    24_000,
    "STARTER",
    { min: 2, max: 3, note: "Six pieces" },
  ));
  ({ itemId: chickenItemId, variantId: chickenVariantId } = await makeItem(
    mainsCategoryId,
    "Butter Chicken",
    "NON_VEG",
    34_000,
    "MAIN",
  ));
  ({ itemId: dalItemId, variantId: dalVariantId } = await makeItem(
    mainsCategoryId,
    "Dal Tadka",
    "VEG",
    22_000,
    "MAIN",
    { min: 2, max: 2 },
  ));
  ({ itemId: mocktailItemId, variantId: mocktailVariantId } = await makeItem(
    drinksCategoryId,
    "Mango Mocktail",
    "VEG",
    10_000,
    "BEVERAGE",
    { min: 1, max: 1 },
  ));

  const pubMenu = await fetch(
    `${base}/cafe-restaurant/profiles/${profileId}/menu/publish`,
    { method: "POST", headers: authHeaders(ownerClerkId) },
  );
  assert.equal(pubMenu.status, 200);
});

after(async () => {
  if (!targetVerified) return;
  setSurpriseMeAiClientForTests(undefined);
  setSurpriseMeCacheAdapterForTests(undefined);
  setCafeRestaurantSchemaReadinessProbeForTests(undefined);
  setCafeMenuSchemaReadinessProbeForTests(undefined);
  setCafeSurpriseMeSchemaReadinessProbeForTests(undefined);
  if (server) {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
  testPlatformScopeKeys.add(surpriseMePlatformScopeKey(new Date().toISOString().slice(0, 10)));
  setSurpriseMePlatformScopeNamespaceForTests(undefined);
  for (const scopeKey of testPlatformScopeKeys) {
    // Never delete the genuine shared allowance, even if setup failed or the test override was lost.
    if (!scopeKey.startsWith(`PLATFORM-TEST:${platformNamespace}:`)) continue;
    await db
      .delete(cafeRestaurantSurpriseMeUsagePeriodsTable)
      .where(eq(cafeRestaurantSurpriseMeUsagePeriodsTable.scopeKey, scopeKey));
  }
  if (profileId) {
    await db
      .delete(cafeRestaurantSurpriseMeReservationsTable)
      .where(eq(cafeRestaurantSurpriseMeReservationsTable.profileId, profileId));
    await db
      .delete(cafeRestaurantSurpriseMeUsagePeriodsTable)
      .where(eq(cafeRestaurantSurpriseMeUsagePeriodsTable.profileId, profileId));
  }
  if (organizationId) {
    await pool.query(
      "UPDATE redirect_links SET active = false, cafe_profile_id = NULL, campaign_id = NULL, retired_at = NOW() WHERE cafe_profile_id IN (SELECT id FROM cafe_restaurant_profiles WHERE organization_id = $1)",
      [organizationId],
    );
    await db
      .delete(organizationsTable)
      .where(eq(organizationsTable.id, organizationId));
  }
  if (otherOrganizationId) {
    await pool.query(
      "UPDATE redirect_links SET active = false, cafe_profile_id = NULL, campaign_id = NULL, retired_at = NOW() WHERE cafe_profile_id IN (SELECT id FROM cafe_restaurant_profiles WHERE organization_id = $1)",
      [otherOrganizationId],
    );
    await db
      .delete(organizationsTable)
      .where(eq(organizationsTable.id, otherOrganizationId));
  }
});

test("RBAC: public Surprise Me is 404 until enabled; MANAGE can save verified metadata; VIEW is read-only and redacted; other org is forbidden", async () => {
  const beforePublic = await fetch(
    `${base}/public/cafes/${profileSlug}/surprise-me/settings`,
  );
  assert.equal(beforePublic.status, 404);

  const otherRead = await fetch(
    `${base}/cafe-restaurant/profiles/${profileId}/surprise-me`,
    { headers: authHeaders(otherOwnerClerkId) },
  );
  assert.ok([403, 404].includes(otherRead.status));

  // Reject contradictory allergen absence
  const badSave = await fetch(
    `${base}/cafe-restaurant/profiles/${profileId}/surprise-me`,
    {
      method: "PUT",
      headers: authHeaders(managerClerkId),
      body: JSON.stringify({
        enabled: true,
        customPreferencesEnabled: true,
        quickRequests: ["No rice", "Two mocktails"],
        minPartySize: 1,
        maxPartySize: 10,
        minBudgetPaise: 10_000,
        maxBudgetPaise: 500_000,
        allowedDiets: ["VEG", "NON_VEG", "BOTH"],
        mealStyles: ["FULL_MEAL", "SNACKS", "BEVERAGES", "ANYTHING"],
        excludedCategoryIds: [],
        excludedItemIds: [],
        prioritizeChefSpecials: true,
        preferCategoryDiversity: true,
        taxInclusiveConfirmed: false,
        categoryMetadata: [],
        itemMetadata: [
          {
            itemId: paneerItemId,
            variantId: paneerVariantId,
            servesPeople: 2,
            servingNote: "Shared starter",
            ingredientListComplete: true,
            verifiedIngredients: ["paneer", "butter", "spices"],
            verifiedAllergenAbsence: ["milk"],
          },
        ],
      }),
    },
  );
  assert.equal(badSave.status, 400);

  // Valid MANAGE save with verified ingredients and cuisine/course metadata
  const save = await fetch(
    `${base}/cafe-restaurant/profiles/${profileId}/surprise-me`,
    {
      method: "PUT",
      headers: authHeaders(managerClerkId),
      body: JSON.stringify({
        enabled: true,
        customPreferencesEnabled: true,
        quickRequests: [" No rice ", "no RICE", "Two mocktails"],
        minPartySize: 1,
        maxPartySize: 10,
        minBudgetPaise: 10_000,
        maxBudgetPaise: 500_000,
        allowedDiets: ["VEG", "NON_VEG", "BOTH"],
        mealStyles: ["FULL_MEAL", "SNACKS", "BEVERAGES", "ANYTHING"],
        excludedCategoryIds: [],
        excludedItemIds: [],
        prioritizeChefSpecials: true,
        preferCategoryDiversity: true,
        taxInclusiveConfirmed: true,
        categoryMetadata: [
          {
            categoryId: startersCategoryId,
            cuisineTags: ["North Indian", "Tandoori"],
            course: "STARTER",
          },
          {
            categoryId: mainsCategoryId,
            cuisineTags: ["North Indian"],
            course: "MAIN",
          },
          {
            categoryId: drinksCategoryId,
            cuisineTags: [],
            course: "BEVERAGE",
          },
        ],
        itemMetadata: [
          {
            itemId: paneerItemId,
            variantId: paneerVariantId,
            ingredientListComplete: true,
            verifiedIngredients: ["paneer", "yogurt", "spices"],
            verifiedAllergenAbsence: ["peanut"],
          },
          {
            itemId: dalItemId,
            variantId: dalVariantId,
            ingredientListComplete: true,
            verifiedIngredients: ["lentils", "tomato", "spices"],
            verifiedAllergenAbsence: ["peanut", "milk"],
          },
          {
            itemId: mocktailItemId,
            variantId: mocktailVariantId,
            ingredientListComplete: true,
            verifiedIngredients: ["mango", "lime", "water"],
            verifiedAllergenAbsence: ["peanut", "milk"],
          },
        ],
      }),
    },
  );
  assert.equal(save.status, 200);
  const saved = await readJson<{
    canManage: boolean;
    settings: { enabled: boolean; quickRequests: string[] };
    items: Array<{ itemId: string; verifiedIngredients: string[] }>;
  }>(save);
  assert.equal(saved.canManage, true);
  assert.equal(saved.settings.enabled, true);
  assert.deepEqual(saved.settings.quickRequests, ["No rice", "Two mocktails"]);
  assert.ok(
    saved.items.find((i) => i.itemId === paneerItemId)?.verifiedIngredients
      .length === 3,
  );

  const { quickRequests: omitted, ...legacySettings } = saved.settings;
  const legacySave = await fetch(`${base}/cafe-restaurant/profiles/${profileId}/surprise-me`, {
    method: "PUT",
    headers: authHeaders(managerClerkId),
    body: JSON.stringify(legacySettings),
  });
  assert.equal(legacySave.status, 200);
  assert.deepEqual((await readJson<typeof saved>(legacySave)).settings.quickRequests, omitted);

  // VIEW can read settings but verifiedIngredients are redacted and PUT is 403
  const viewRead = await fetch(
    `${base}/cafe-restaurant/profiles/${profileId}/surprise-me`,
    { headers: authHeaders(viewerClerkId) },
  );
  assert.equal(viewRead.status, 200);
  const viewBody = await readJson<{
    canManage: boolean;
    usage: unknown;
    items: Array<{ verifiedIngredients: string[] }>;
  }>(viewRead);
  assert.equal(viewBody.canManage, false);
  assert.equal(viewBody.usage, null);
  assert.ok(viewBody.items.every((i) => i.verifiedIngredients.length === 0));

  const viewWrite = await fetch(
    `${base}/cafe-restaurant/profiles/${profileId}/surprise-me`,
    {
      method: "PUT",
      headers: authHeaders(viewerClerkId),
      body: JSON.stringify({
        enabled: false,
        customPreferencesEnabled: true,
        quickRequests: ["No rice", "Two mocktails"],
        minPartySize: 1,
        maxPartySize: 10,
        minBudgetPaise: 10_000,
        maxBudgetPaise: 500_000,
        allowedDiets: ["VEG"],
        mealStyles: ["ANYTHING"],
        excludedCategoryIds: [],
        excludedItemIds: [],
        prioritizeChefSpecials: true,
        preferCategoryDiversity: true,
        taxInclusiveConfirmed: false,
        categoryMetadata: [],
        itemMetadata: [],
      }),
    },
  );
  assert.equal(viewWrite.status, 403);

  // Public settings are now available
  const afterPublic = await fetch(
    `${base}/public/cafes/${profileSlug}/surprise-me/settings`,
  );
  assert.equal(afterPublic.status, 200);
  const theme = { secondary: "#e0e7f5", accent: "#d7a64a", background: "#f5f7fc" };
  const publicSettings = await readJson<{ brandColor: string; guestTheme: typeof theme; quickRequests: string[] }>(afterPublic);
  assert.equal(publicSettings.brandColor, "#253c68");
  assert.deepEqual(publicSettings.guestTheme, theme);
  assert.deepEqual(publicSettings.quickRequests, ["No rice", "Two mocktails"]);
  const { updateCafeRestaurantProfile } = await import("../services/cafeRestaurantService.ts");
  await updateCafeRestaurantProfile(profileId, { brandColor: "#80365f", guestTheme: { ...theme, accent: "#bf6c90" } }, owner);
  const afterDraft = await readJson<{ brandColor: string; guestTheme: typeof theme }>(await fetch(`${base}/public/cafes/${profileSlug}/surprise-me/settings`));
  assert.equal(afterDraft.brandColor, "#253c68");
  assert.deepEqual(afterDraft.guestTheme, theme);
});

test("public recommendation enforces cache isolation, deterministic fallback, try-another diversity, and staff revalidation staleness", async () => {
  memoryCache.clear();
  requestCacheReads.length = 0;
  aiCalls = [];
  aiHandler = async () => {
    throw new SurpriseMeAiCallError(
      "RECOVERABLE",
      "AI_TIMEOUT",
      false,
      "Simulated timeout",
    );
  };

  const sessionCookie = `surprise_me_session=${randomUUID()}`;
  const reqBody = {
    partySize: 2,
    diet: "VEG",
    budgetMode: "TOTAL",
    budgetPaise: 100_000,
    mealStyle: "FULL_MEAL",
    allergenExclusions: ["peanut"],
    customRequest: "No mushrooms; include two mocktails",
    previousRecommendationToken: null,
  };

  const first = await fetch(
    `${base}/public/cafes/${profileSlug}/surprise-me/recommendations`,
    {
      method: "POST",
      headers: { "content-type": "application/json", cookie: sessionCookie },
      body: JSON.stringify(reqBody),
    },
  );
  assert.equal(first.status, 200);
  const firstBody = await readJson<{
    status: string;
    isFallback: boolean;
    recommendationToken: string | null;
    items: Array<{ itemId: string; quantity: number; lineTotalPaise: number }>;
    subtotalPaise: number;
  }>(first);
  assert.equal(firstBody.status, "RECOMMENDED");
  assert.equal(firstBody.isFallback, true);
  assert.ok(firstBody.recommendationToken);
  assert.ok(
    firstBody.items.some(
      (i) => i.itemId === mocktailItemId && i.quantity === 2,
    ),
    "deterministic fallback must honor explicit requested beverage count",
  );
  assert.ok(firstBody.subtotalPaise <= 100_000);
  const callsAfterFirst = aiCalls.length;
  assert.ok(callsAfterFirst <= 2, "at most 2 AI calls per recommendation");
  assert.equal(requestCacheReads.length, 1);
  const firstCacheKey = requestCacheReads[0]!.key;
  assert.equal(requestCacheReads[0]!.hit, false);
  assert.ok(memoryCache.has(firstCacheKey), "successful recommendation must be cached");

  // Repeat identical request hits cache with 0 additional AI calls
  const cached = await fetch(
    `${base}/public/cafes/${profileSlug}/surprise-me/recommendations`,
    {
      method: "POST",
      headers: { "content-type": "application/json", cookie: sessionCookie },
      body: JSON.stringify(reqBody),
    },
  );
  assert.equal(cached.status, 200);
  assert.equal(aiCalls.length, callsAfterFirst, "identical request must hit cache");
  assert.deepEqual(requestCacheReads.slice(1), [{ key: firstCacheKey, hit: true }]);
  const cachedBody = await readJson<typeof firstBody>(cached);
  assert.equal(cachedBody.status, "RECOMMENDED");
  assert.deepEqual(cachedBody.items, firstBody.items);
  assert.equal(cachedBody.subtotalPaise, firstBody.subtotalPaise);

  // A distinct request must miss the original cache even when the quota or
  // deterministic path avoids another provider call.
  const changedRequest = { ...reqBody, customRequest: "No rice; include one mocktail" };
  const differentCustom = await fetch(
    `${base}/public/cafes/${profileSlug}/surprise-me/recommendations`,
    {
      method: "POST",
      headers: { "content-type": "application/json", cookie: sessionCookie },
      body: JSON.stringify(changedRequest),
    },
  );
  assert.equal(differentCustom.status, 200);
  assert.equal(requestCacheReads.length, 3);
  const changedRead = requestCacheReads[2]!;
  assert.notEqual(changedRead.key, firstCacheKey, "changed custom request must use a distinct cache key");
  assert.equal(changedRead.hit, false, "new request must miss the cache");
  assert.ok(aiCalls.length - callsAfterFirst <= 2, "provider calls must remain bounded");
  const changedBody = await readJson<typeof firstBody>(differentCustom);
  if (changedBody.status === "RECOMMENDED") {
    assert.ok(changedBody.recommendationToken);
    assert.ok(memoryCache.has(changedRead.key));
    assert.equal(changedBody.items.filter(item => item.itemId === mocktailItemId).reduce((sum, item) => sum + item.quantity, 0), 1, "changed request must honor its own beverage count");
    assert.ok(changedBody.subtotalPaise <= reqBody.budgetPaise);
  } else {
    assert.equal(changedBody.status, "ADJUSTMENT_REQUIRED");
    assert.equal(changedBody.items.length, 0);
    assert.equal(changedBody.recommendationToken, null);
  }

  // A token from the first request is not reusable with different preferences.
  const mismatchedToken = await fetch(
    `${base}/public/cafes/${profileSlug}/surprise-me/revalidate`,
    {
      method: "POST",
      headers: { "content-type": "application/json", cookie: sessionCookie },
      body: JSON.stringify({ recommendationToken: firstBody.recommendationToken, request: changedRequest }),
    },
  );
  assert.equal(mismatchedToken.status, 200);
  const mismatchedBody = await readJson<{status: string; items: unknown[]}>(mismatchedToken);
  assert.equal(mismatchedBody.status, "STALE");
  assert.equal(mismatchedBody.items.length, 0);

  // Staff revalidation succeeds while menu & settings are unchanged
  const revalOk = await fetch(
    `${base}/public/cafes/${profileSlug}/surprise-me/revalidate`,
    {
      method: "POST",
      headers: { "content-type": "application/json", cookie: sessionCookie },
      body: JSON.stringify({
        recommendationToken: firstBody.recommendationToken,
        request: reqBody,
      }),
    },
  );
  assert.equal(revalOk.status, 200);
  const revalOkBody = await readJson<{ status: string }>(revalOk);
  assert.equal(revalOkBody.status, "RECOMMENDED");

  // Republishing the menu makes the earlier token STALE on revalidation
  const republish = await fetch(
    `${base}/cafe-restaurant/profiles/${profileId}/menu/publish`,
    { method: "POST", headers: authHeaders(ownerClerkId) },
  );
  assert.equal(republish.status, 200);

  const revalStale = await fetch(
    `${base}/public/cafes/${profileSlug}/surprise-me/revalidate`,
    {
      method: "POST",
      headers: { "content-type": "application/json", cookie: sessionCookie },
      body: JSON.stringify({
        recommendationToken: firstBody.recommendationToken,
        request: reqBody,
      }),
    },
  );
  assert.equal(revalStale.status, 200);
  const revalStaleBody = await readJson<{ status: string; items: unknown[] }>(
    revalStale,
  );
  assert.equal(revalStaleBody.status, "STALE");
  assert.equal(revalStaleBody.items.length, 0);
});

test("anonymous session rate limit blocks the 6th request within 10 minutes", async () => {
  const freshCookie = `surprise_me_session=${randomUUID()}`;
  const reqBody = {
    partySize: 2,
    diet: "VEG",
    budgetMode: "TOTAL",
    budgetPaise: 100_000,
    mealStyle: "ANYTHING",
    allergenExclusions: [],
    customRequest: "",
    previousRecommendationToken: null,
  };
  const statuses: number[] = [];
  for (let i = 0; i < 6; i += 1) {
    const res = await fetch(
      `${base}/public/cafes/${profileSlug}/surprise-me/recommendations`,
      {
        method: "POST",
        headers: { "content-type": "application/json", cookie: freshCookie },
        body: JSON.stringify(reqBody),
      },
    );
    statuses.push(res.status);
  }
  assert.deepEqual(statuses.slice(0, 5), [200, 200, 200, 200, 200]);
  assert.equal(statuses[5], 429);
});

test("mixed-party validation, conservative serving disclosure, infeasible budget, and cross-session Try Another isolation", async () => {
  memoryCache.clear();
  requestCacheReads.length = 0;
  aiCalls = [];
  aiHandler = async () => {
    throw new SurpriseMeAiCallError(
      "RECOVERABLE",
      "AI_TIMEOUT",
      false,
      "Simulated timeout",
    );
  };

  const sessionA = `surprise_me_session=${randomUUID()}`;
  const sessionB = `surprise_me_session=${randomUUID()}`;

  // Mixed diet requires explicit vegGuestCount + nonVegGuestCount summing to partySize
  const missingCounts = await fetch(
    `${base}/public/cafes/${profileSlug}/surprise-me/recommendations`,
    {
      method: "POST",
      headers: { "content-type": "application/json", cookie: sessionA },
      body: JSON.stringify({
        partySize: 4,
        diet: "BOTH",
        budgetMode: "TOTAL",
        budgetPaise: 200_000,
        mealStyle: "FULL_MEAL",
        allergenExclusions: [],
        customRequest: "",
        previousRecommendationToken: null,
      }),
    },
  );
  assert.equal(missingCounts.status, 400);

  // Non-mixed diet rejects guest-group counts
  const extraCounts = await fetch(
    `${base}/public/cafes/${profileSlug}/surprise-me/recommendations`,
    {
      method: "POST",
      headers: { "content-type": "application/json", cookie: sessionA },
      body: JSON.stringify({
        partySize: 2,
        diet: "VEG",
        vegGuestCount: 2,
        nonVegGuestCount: null,
        budgetMode: "TOTAL",
        budgetPaise: 100_000,
        mealStyle: "FULL_MEAL",
        allergenExclusions: [],
        customRequest: "",
        previousRecommendationToken: null,
      }),
    },
  );
  assert.equal(extraCounts.status, 400);

  // Valid mixed-party FULL_MEAL request (2 veg + 2 non-veg = 4 guests, per-person budget)
  const mixedReq = {
    partySize: 4,
    diet: "BOTH",
    vegGuestCount: 2,
    nonVegGuestCount: 2,
    budgetMode: "PER_PERSON",
    budgetPaise: 50_000,
    mealStyle: "FULL_MEAL",
    allergenExclusions: [],
    customRequest: "",
    previousRecommendationToken: null,
  };
  const mixedRes = await fetch(
    `${base}/public/cafes/${profileSlug}/surprise-me/recommendations`,
    {
      method: "POST",
      headers: { "content-type": "application/json", cookie: sessionA },
      body: JSON.stringify(mixedReq),
    },
  );
  assert.equal(mixedRes.status, 200);
  const mixedBody = await readJson<{
    status: string;
    recommendationToken: string | null;
    isCompleteMeal: boolean;
    portionCoverageConfirmed: boolean;
    tableBudgetPaise: number;
    subtotalPaise: number;
    items: Array<{ itemId: string; quantity: number; guestGroup: string }>;
  }>(mixedRes);
  assert.equal(mixedBody.status, "RECOMMENDED");
  assert.ok(mixedBody.recommendationToken);
  assert.equal(mixedBody.tableBudgetPaise, 200_000);
  assert.ok(mixedBody.subtotalPaise <= 200_000);
  assert.ok(
    mixedBody.items.some((i) => i.itemId === dalItemId && i.guestGroup === "VEG" && i.quantity === 1),
    "veg main must be sized to vegGuestCount=2",
  );
  assert.ok(
    mixedBody.items.some((i) => i.itemId === chickenItemId && i.guestGroup === "NON_VEG"),
    "non-veg main must be assigned to NON_VEG guestGroup",
  );
  // Butter Chicken has no verified serving range, so portion coverage cannot be claimed confirmed
  assert.equal(mixedBody.portionCoverageConfirmed, false);
  assert.equal(mixedBody.isCompleteMeal, false);

  // Cross-session token reuse is rejected
  const crossSession = await fetch(
    `${base}/public/cafes/${profileSlug}/surprise-me/revalidate`,
    {
      method: "POST",
      headers: { "content-type": "application/json", cookie: sessionB },
      body: JSON.stringify({
        recommendationToken: mixedBody.recommendationToken,
        request: mixedReq,
      }),
    },
  );
  assert.equal(crossSession.status, 400);

  // Infeasible budget returns honest ADJUSTMENT_REQUIRED without claiming complete meal
  const infeasibleRes = await fetch(
    `${base}/public/cafes/${profileSlug}/surprise-me/recommendations`,
    {
      method: "POST",
      headers: { "content-type": "application/json", cookie: sessionB },
      body: JSON.stringify({
        ...mixedReq,
        budgetMode: "TOTAL",
        budgetPaise: 15_000,
      }),
    },
  );
  assert.equal(infeasibleRes.status, 200);
  const infeasibleBody = await readJson<{
    status: string;
    items: unknown[];
    isCompleteMeal: boolean;
    portionCoverageConfirmed: boolean;
  }>(infeasibleRes);
  assert.equal(infeasibleBody.status, "ADJUSTMENT_REQUIRED");
  assert.equal(infeasibleBody.items.length, 0);
  assert.equal(infeasibleBody.isCompleteMeal, false);
  assert.equal(infeasibleBody.portionCoverageConfirmed, false);

  // Try Another on a constrained menu does not cycle and reports NO_DIFFERENT_SPREAD when exhausted
  const sessionC = `surprise_me_session=${randomUUID()}`;
  const firstMixed = await fetch(
    `${base}/public/cafes/${profileSlug}/surprise-me/recommendations`,
    {
      method: "POST",
      headers: { "content-type": "application/json", cookie: sessionC },
      body: JSON.stringify(mixedReq),
    },
  );
  const firstMixedBody = await readJson<typeof mixedBody>(firstMixed);
  assert.equal(firstMixedBody.status, "RECOMMENDED");

  const secondMixed = await fetch(
    `${base}/public/cafes/${profileSlug}/surprise-me/recommendations`,
    {
      method: "POST",
      headers: { "content-type": "application/json", cookie: sessionC },
      body: JSON.stringify({
        ...mixedReq,
        previousRecommendationToken: firstMixedBody.recommendationToken,
      }),
    },
  );
  const secondMixedBody = await readJson<typeof mixedBody>(secondMixed);
  assert.ok(
    secondMixedBody.status === "RECOMMENDED" ||
      secondMixedBody.status === "NO_DIFFERENT_SPREAD",
  );
  if (secondMixedBody.status === "RECOMMENDED") {
    const firstIds = firstMixedBody.items.map((i) => `${i.itemId}:${i.quantity}`).sort();
    const secondIds = secondMixedBody.items.map((i) => `${i.itemId}:${i.quantity}`).sort();
    assert.notDeepEqual(secondIds, firstIds, "Try Another must not repeat the previous spread");
  }
});

test("public Surprise Me returns 404 when all published menu items are excluded", async () => {
  const excludeAll = await fetch(
    `${base}/cafe-restaurant/profiles/${profileId}/surprise-me`,
    {
      method: "PUT",
      headers: authHeaders(ownerClerkId),
      body: JSON.stringify({
        enabled: true,
        customPreferencesEnabled: true,
        quickRequests: ["No rice", "Two mocktails"],
        minPartySize: 1,
        maxPartySize: 10,
        minBudgetPaise: 10_000,
        maxBudgetPaise: 500_000,
        allowedDiets: ["VEG"],
        mealStyles: ["ANYTHING"],
        excludedCategoryIds: [
          startersCategoryId,
          mainsCategoryId,
          drinksCategoryId,
        ],
        excludedItemIds: [],
        prioritizeChefSpecials: true,
        preferCategoryDiversity: true,
        taxInclusiveConfirmed: false,
        categoryMetadata: [],
        itemMetadata: [],
      }),
    },
  );
  assert.equal(excludeAll.status, 200);

  const pubSettings = await fetch(
    `${base}/public/cafes/${profileSlug}/surprise-me/settings`,
  );
  assert.equal(pubSettings.status, 404);
});
