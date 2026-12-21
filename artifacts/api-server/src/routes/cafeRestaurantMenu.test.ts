import { assertIsolatedTestDatabase } from "../testSupport/isolatedTestDatabase.js";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, before, test } from "node:test";
import express from "express";
import type { Server } from "node:http";
import { eq } from "drizzle-orm";
import sharp from "sharp";
import {
  businessesTable,
  cafeRestaurantMembershipsTable,
  cafeRestaurantProfilesTable,
  cafeRestaurantMenuRevisionAssetsTable,
  db,
  objectUploadsTable,
  organizationsTable,
  pool,
  usersTable,
  type User,
} from "@workspace/db";
import { ObjectNotFoundError, ObjectStorageService } from "../lib/objectStorage";
import { setCafeRestaurantSchemaReadinessProbeForTests } from "../services/cafeRestaurantSchemaReadiness";
import { setCafeMenuSchemaReadinessProbeForTests } from "../services/cafeMenuSchemaReadiness";

const runId = randomUUID().replaceAll("-", "").slice(0, 12);
const ownerClerkId = `cafe-menu-owner-${runId}`;
const viewerClerkId = `cafe-menu-viewer-${runId}`;
const managerClerkId = `cafe-menu-manager-${runId}`;
const otherOwnerClerkId = `cafe-menu-other-${runId}`;

let organizationId = "";
let otherOrganizationId = "";
let profileId = "";
let secondProfileId = "";
let profileSlug = "";
let server: Server;
let base = "";
let owner: User;
let viewer: User;
let manager: User;

type TestMenuVariant = {
  id: string;
  label: string;
  pricePaise: number;
};
type TestMenuItem = {
  id: string;
  categoryId: string;
  description: string | null;
  imageUrl: string | null;
  variants: TestMenuVariant[];
};
type TestMenuCategory = {
  id: string;
  items: TestMenuItem[];
};
type TestChefSpecial = {
  id: string;
  timeZone: string;
  items: Array<{ itemId: string; specialPricePaise: number | null }>;
};
type TestMenu = {
  brandColor?: string | null;
  guestTheme?: { secondary: string; accent: string; background: string; coverPosition?: number } | null;
  timeZone: string;
  categories: TestMenuCategory[];
  publication: { revision: number } | null;
  chefSpecials: TestChefSpecial[];
};

async function readJson<T>(response: Response): Promise<T> {
  return (await response.json()) as T;
}

let verifiedTarget = false;
before(async () => {
  await assertIsolatedTestDatabase(pool);
  verifiedTarget = true;

  const [organization] = await db
    .insert(organizationsTable)
    .values({
      name: `Cafe Menu Test ${runId}`,
      slug: `cafe-menu-test-${runId}`,
      status: "ACTIVE",
      cafeRestaurantsLimit: 10,
    })
    .returning();
  organizationId = organization.id;
  [owner] = await db
    .insert(usersTable)
    .values({
      organizationId,
      clerkUserId: ownerClerkId,
      name: "Cafe Menu Owner",
      email: `cafe-menu-owner-${runId}@example.com`,
      role: "OWNER",
      status: "ACTIVE",
    })
    .returning();
  [viewer] = await db
    .insert(usersTable)
    .values({
      organizationId,
      clerkUserId: viewerClerkId,
      name: "Cafe Menu Viewer",
      email: `cafe-menu-viewer-${runId}@example.com`,
      role: "CAFE_TEAM_MEMBER",
      status: "ACTIVE",
    })
    .returning();
  [manager] = await db
    .insert(usersTable)
    .values({
      organizationId,
      clerkUserId: managerClerkId,
      name: "Cafe Menu Manager",
      email: `cafe-menu-manager-${runId}@example.com`,
      role: "CAFE_TEAM_MEMBER",
      status: "ACTIVE",
    })
    .returning();

  const businesses = await Promise.all(
    ["First", "Second"].map((label) =>
      db
        .insert(businessesTable)
        .values({
          organizationId,
          name: `${label} Menu Test ${runId}`,
          category: "Food and Beverage",
          slug: `${label.toLowerCase()}-menu-test-${runId}`,
          status: "ACTIVE",
        })
        .returning(),
    ),
  );
  const [{ createCafeRestaurantProfile }, { default: authRouter }, { default: cafeRouter }, { default: menuRouter }] =
    await Promise.all([
      import("../services/cafeRestaurantService.ts"),
      import("./auth.ts"),
      import("./cafeRestaurant.ts"),
      import("./cafeRestaurantMenu.ts"),
    ]);
  const firstProfile = await createCafeRestaurantProfile(
    { businessId: businesses[0][0].id },
    owner,
  );
  profileId = firstProfile.id;
  profileSlug = firstProfile.slug;
  secondProfileId = (
    await createCafeRestaurantProfile({ businessId: businesses[1][0].id }, owner)
  ).id;
  await db.insert(cafeRestaurantMembershipsTable).values([
    {
      organizationId,
      profileId,
      userId: viewer.id,
      permission: "VIEW",
    },
    {
      organizationId,
      profileId,
      userId: manager.id,
      permission: "MANAGE",
    },
  ]);

  const [otherOrganization] = await db
    .insert(organizationsTable)
    .values({
      name: `Other Cafe Menu Test ${runId}`,
      slug: `other-cafe-menu-test-${runId}`,
      status: "ACTIVE",
      cafeRestaurantsLimit: 10,
    })
    .returning();
  otherOrganizationId = otherOrganization.id;
  await db.insert(usersTable).values({
    organizationId: otherOrganizationId,
    clerkUserId: otherOwnerClerkId,
    name: "Other Cafe Menu Owner",
    email: `other-cafe-menu-${runId}@example.com`,
    role: "OWNER",
    status: "ACTIVE",
  });

  const app = express();
  app.use(express.json());
  app.use((req, _res, next) => {
    const clerkUserId = req.header("x-test-clerk-user") ?? null;
    const authFn = () => ({ userId: clerkUserId, tokenType: "session_token" });
    Object.assign(authFn, {
      [Symbol.for("@clerk/express.auth")]: true,
    });
    (req as unknown as { auth: typeof authFn }).auth = authFn;
    (req as unknown as { log: { error: () => void; warn: () => void } }).log = {
      error: () => {},
      warn: () => {},
    };
    next();
  });
  app.use("/v1", authRouter);
  app.use("/v1", cafeRouter);
  app.use("/v1", menuRouter);
  await new Promise<void>((resolve, reject) => {
    server = app.listen(0, () => resolve());
    server.once("error", reject);
  });
  const address = server.address();
  if (!address || typeof address === "string") {
    throw new Error("Could not determine Cafe menu test server address.");
  }
  base = `http://127.0.0.1:${address.port}`;
});

after(async () => {
  if (!verifiedTarget) return;
  server?.close();
  setCafeRestaurantSchemaReadinessProbeForTests(undefined);
  setCafeMenuSchemaReadinessProbeForTests(undefined);
  if (organizationId) {
    await pool.query(
      "UPDATE redirect_links SET active = false, cafe_profile_id = NULL, campaign_id = NULL, retired_at = NOW() WHERE cafe_profile_id IN (SELECT id FROM cafe_restaurant_profiles WHERE organization_id = $1)",
      [organizationId],
    );
    await db.delete(organizationsTable).where(eq(organizationsTable.id, organizationId));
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
  await pool.end();
});

function request(
  path: string,
  options: {
    user?: string;
    method?: string;
    body?: unknown;
  } = {},
) {
  return fetch(`${base}${path}`, {
    method: options.method ?? "GET",
    headers: {
      "Content-Type": "application/json",
      ...(options.user ? { "x-test-clerk-user": options.user } : {}),
    },
    ...(options.body === undefined
      ? {}
      : { body: JSON.stringify(options.body) }),
  });
}

const menuPath = () => `/v1/cafe-restaurant/profiles/${profileId}/menu`;

test("Cafe menu CRUD, permissions, one-time specials, and publication are tenant-safe", async () => {
  const initial = await request(menuPath(), { user: ownerClerkId });
  assert.equal(initial.status, 200);
  const initialMenu = await readJson<TestMenu>(initial);
  assert.equal(initialMenu.timeZone, "Asia/Kolkata");
  assert.equal(initialMenu.categories.length, 0);
  assert.equal(initialMenu.publication, null);

  const settings = await request(`${menuPath()}/settings`, {
    user: ownerClerkId,
    method: "PUT",
    body: { timeZone: "Asia/Kolkata" },
  });
  assert.equal(settings.status, 200);
  assert.equal((await readJson<{ timeZone: string }>(settings)).timeZone, "Asia/Kolkata");
  const invalidTimeZone = await request(`${menuPath()}/settings`, {
    user: ownerClerkId,
    method: "PUT",
    body: { timeZone: "Not/A_Timezone" },
  });
  assert.equal(invalidTimeZone.status, 400);

  const viewerRead = await request(menuPath(), { user: viewerClerkId });
  assert.equal(viewerRead.status, 200);
  const viewerWrite = await request(`${menuPath()}/categories`, {
    user: viewerClerkId,
    method: "POST",
    body: { name: "Forbidden" },
  });
  assert.equal(viewerWrite.status, 403);

  const categoryResponse = await request(`${menuPath()}/categories`, {
    user: managerClerkId,
    method: "POST",
    body: { name: "Mains" },
  });
  assert.equal(categoryResponse.status, 201);
  const category = await readJson<TestMenuCategory>(categoryResponse);
  const drinksResponse = await request(`${menuPath()}/categories`, {
    user: ownerClerkId,
    method: "POST",
    body: { name: "Drinks" },
  });
  assert.equal(drinksResponse.status, 201);
  const drinks = await readJson<TestMenuCategory>(drinksResponse);

  const itemBody = {
    categoryId: category.id,
    name: "Paneer Thali",
    description: "A house thali with seasonal vegetables.",
    diet: "VEG",
    allergens: ["Dairy"],
    portionLabel: "Full",
    badge: "House favourite",
    available: true,
    variants: [
      { label: "Regular", pricePaise: 24900 },
      { label: "Large", pricePaise: 32900 },
    ],
  };
  const itemResponse = await request(`${menuPath()}/items`, {
    user: ownerClerkId,
    method: "POST",
    body: itemBody,
  });
  assert.equal(itemResponse.status, 201);
  const item = await readJson<TestMenuItem>(itemResponse);
  assert.equal(item.imageUrl, null);
  assert.equal(item.variants.length, 2);

  const unsafeCategoryDelete = await request(
    `${menuPath()}/categories/${category.id}`,
    { user: ownerClerkId, method: "DELETE" },
  );
  assert.equal(unsafeCategoryDelete.status, 409);

  const movedItem = await request(`${menuPath()}/items/${item.id}`, {
    user: ownerClerkId,
    method: "PATCH",
    body: { ...itemBody, categoryId: drinks.id },
  });
  assert.equal(movedItem.status, 200);
  assert.equal((await readJson<TestMenuItem>(movedItem)).categoryId, drinks.id);

  const badOrder = await request(`${menuPath()}/order`, {
    user: ownerClerkId,
    method: "PUT",
    body: {
      categoryIds: [category.id],
      categories: [{ categoryId: category.id, itemIds: [item.id] }],
    },
  });
  assert.equal(badOrder.status, 400);
  const savedOrder = await request(`${menuPath()}/order`, {
    user: ownerClerkId,
    method: "PUT",
    body: {
      categoryIds: [drinks.id, category.id],
      categories: [
        { categoryId: drinks.id, itemIds: [item.id] },
        { categoryId: category.id, itemIds: [] },
      ],
    },
  });
  assert.equal(savedOrder.status, 200);
  const orderedMenu = await readJson<TestMenu>(savedOrder);
  assert.equal(orderedMenu.categories[0].id, drinks.id);
  assert.equal(orderedMenu.categories[0].items[0].id, item.id);

  const otherTenantRead = await request(menuPath(), {
    user: otherOwnerClerkId,
  });
  assert.equal(otherTenantRead.status, 404);
  const otherTenantWrite = await request(`${menuPath()}/items/${item.id}`, {
    user: otherOwnerClerkId,
    method: "DELETE",
  });
  assert.equal(otherTenantWrite.status, 404);

  const crossProfileItem = await request(
    `/v1/cafe-restaurant/profiles/${secondProfileId}/menu/items`,
    {
      user: ownerClerkId,
      method: "POST",
      body: { ...itemBody, categoryId: category.id },
    },
  );
  assert.equal(crossProfileItem.status, 404);

  const invalidUpload = await request(
    `${menuPath()}/items/${item.id}/image/upload-url`,
    {
      user: ownerClerkId,
      method: "POST",
      body: {
        name: "original.jpg",
        size: 5000,
        contentType: "image/jpeg",
      },
    },
  );
  assert.equal(invalidUpload.status, 400);
  const oversizedUpload = await request(
    `${menuPath()}/items/${item.id}/image/upload-url`,
    {
      user: ownerClerkId,
      method: "POST",
      body: {
        name: "oversized.webp",
        size: 20001,
        contentType: "image/webp",
      },
    },
  );
  assert.equal(oversizedUpload.status, 400);

  const publishedTheme = { secondary: "#e0e7f5", accent: "#d7a64a", background: "#f5f7fc", coverPosition: 50 };
  const { updateCafeRestaurantProfile } = await import("../services/cafeRestaurantService.ts");
  await updateCafeRestaurantProfile(profileId, { brandColor: "#253c68", guestTheme: publishedTheme }, owner);
  const profilePublish = await request(
    `/v1/cafe-restaurant/profiles/${profileId}/publish`,
    { user: ownerClerkId, method: "POST", body: {} },
  );
  assert.equal(profilePublish.status, 200);
  const menuPublish = await request(`${menuPath()}/publish`, {
    user: managerClerkId,
    method: "POST",
    body: {},
  });
  assert.equal(menuPublish.status, 200);
  const publishedDraft = await readJson<TestMenu>(menuPublish);
  assert.ok(publishedDraft.publication);
  assert.equal(publishedDraft.publication.revision, 1);

  const publicPath = `/v1/public/cafes/${encodeURIComponent(profileSlug)}/menu`;
  const publicMenuResponse = await request(publicPath);
  assert.equal(publicMenuResponse.status, 200);
  const publicMenu = await readJson<TestMenu>(publicMenuResponse);
  assert.equal(publicMenu.categories[0].items[0].description, itemBody.description);
  assert.equal(publicMenu.categories[0].items[0].imageUrl, null);
  assert.equal(publicMenu.chefSpecials.length, 0);
  assert.equal(publicMenu.brandColor, "#253c68");
  assert.deepEqual(publicMenu.guestTheme, publishedTheme);
  await updateCafeRestaurantProfile(profileId, { brandColor: "#80365f", guestTheme: { ...publishedTheme, accent: "#bf6c90" } }, owner);
  const draftThemeHidden = await readJson<TestMenu>(await request(publicPath));
  assert.equal(draftThemeHidden.brandColor, "#253c68");
  assert.deepEqual(draftThemeHidden.guestTheme, publishedTheme);

  const draftEdit = await request(`${menuPath()}/items/${item.id}`, {
    user: ownerClerkId,
    method: "PATCH",
    body: { ...itemBody, categoryId: drinks.id, description: "Draft only." },
  });
  assert.equal(draftEdit.status, 200);
  const publicBeforeRepublish = await request(publicPath);
  assert.equal(
    (await readJson<TestMenu>(publicBeforeRepublish)).categories[0].items[0].description,
    itemBody.description,
  );

  const now = Date.now();
  const specialResponse = await request(`${menuPath()}/chef-specials`, {
    user: ownerClerkId,
    method: "POST",
    body: {
      description: "Available during this one-time service window.",
      startsAt: new Date(now - 30 * 60_000).toISOString(),
      endsAt: new Date(now + 30 * 60_000).toISOString(),
      enabled: true,
      items: [{ itemId: item.id, specialPricePaise: 21900 }],
    },
  });
  assert.equal(specialResponse.status, 201);
  assert.equal((await readJson<TestChefSpecial>(specialResponse)).timeZone, "Asia/Kolkata");

  const publicBeforeSpecialPublish = await request(publicPath);
  assert.equal((await readJson<TestMenu>(publicBeforeSpecialPublish)).chefSpecials.length, 0);
  const secondPublish = await request(`${menuPath()}/publish`, {
    user: ownerClerkId,
    method: "POST",
    body: {},
  });
  assert.equal(secondPublish.status, 200);
  const livePublicMenu = await request(publicPath);
  const livePublicData = await readJson<TestMenu>(livePublicMenu);
  assert.ok(livePublicData.publication);
  assert.equal(livePublicData.publication.revision, 2);
  assert.equal(livePublicData.categories[0].items[0].description, "Draft only.");
  assert.equal(livePublicData.chefSpecials.length, 1);
  assert.equal(livePublicData.chefSpecials[0].items[0].specialPricePaise, 21900);

  const currentOnlyImage = await request(
    `${publicPath}/items/${item.id}/image`,
  );
  assert.equal(currentOnlyImage.status, 404);

  const duplicateResponse = await request(
    `${menuPath()}/items/${item.id}/duplicate`,
    { user: ownerClerkId, method: "POST" },
  );
  assert.equal(duplicateResponse.status, 201);
  const duplicate = await readJson<TestMenuItem>(duplicateResponse);
  assert.equal(duplicate.variants.length, 2);
  const noImageRemoval = await request(
    `${menuPath()}/items/${duplicate.id}/image`,
    { user: ownerClerkId, method: "DELETE" },
  );
  assert.equal(noImageRemoval.status, 200);
  const deleteDuplicate = await request(
    `${menuPath()}/items/${duplicate.id}`,
    { user: ownerClerkId, method: "DELETE" },
  );
  assert.equal(deleteDuplicate.status, 200);

  const deleteItem = await request(`${menuPath()}/items/${item.id}`, {
    user: ownerClerkId,
    method: "DELETE",
  });
  assert.equal(deleteItem.status, 200);
  const deletedCategory = await request(
    `${menuPath()}/categories/${drinks.id}`,
    { user: ownerClerkId, method: "DELETE" },
  );
  assert.equal(deletedCategory.status, 200);
});

async function makeWebpBuffer(color: { r: number; g: number; b: number }, size = 64, quality = 75) {
  return sharp({
    create: { width: size, height: size, channels: 3, background: color },
  })
    .webp({ quality })
    .toBuffer();
}

test("teammate permissions stay isolated per restaurant and expired specials do not appear publicly", async () => {
  const managerOtherRead = await request(
    `/v1/cafe-restaurant/profiles/${secondProfileId}/menu`,
    { user: managerClerkId },
  );
  assert.equal(managerOtherRead.status, 404);
  const managerOtherWrite = await request(
    `/v1/cafe-restaurant/profiles/${secondProfileId}/menu/categories`,
    { user: managerClerkId, method: "POST", body: { name: "Blocked" } },
  );
  assert.equal(managerOtherWrite.status, 404);
  const viewerOtherRead = await request(
    `/v1/cafe-restaurant/profiles/${secondProfileId}/menu`,
    { user: viewerClerkId },
  );
  assert.equal(viewerOtherRead.status, 404);
  const viewerPublish = await request(`${menuPath()}/publish`, {
    user: viewerClerkId,
    method: "POST",
    body: {},
  });
  assert.equal(viewerPublish.status, 403);

  const catRes = await request(`${menuPath()}/categories`, {
    user: ownerClerkId,
    method: "POST",
    body: { name: "Specials Test" },
  });
  assert.equal(catRes.status, 201);
  const cat = await readJson<TestMenuCategory>(catRes);
  const dishRes = await request(`${menuPath()}/items`, {
    user: ownerClerkId,
    method: "POST",
    body: {
      categoryId: cat.id,
      name: "Evening Soup",
      description: "Warm seasonal soup.",
      diet: "VEG",
      allergens: [],
      portionLabel: null,
      badge: null,
      available: true,
      variants: [{ label: "Bowl", pricePaise: 18000 }],
    },
  });
  assert.equal(dishRes.status, 201);
  const dish = await readJson<TestMenuItem>(dishRes);

  const now = Date.now();
  const expiredSpecial = await request(`${menuPath()}/chef-specials`, {
    user: ownerClerkId,
    method: "POST",
    body: {
      description: "Expired lunch special",
      startsAt: new Date(now - 3 * 60 * 60_000).toISOString(),
      endsAt: new Date(now - 60 * 60_000).toISOString(),
      enabled: true,
      items: [{ itemId: dish.id, specialPricePaise: 14900 }],
    },
  });
  assert.equal(expiredSpecial.status, 201);
  const futureSpecial = await request(`${menuPath()}/chef-specials`, {
    user: ownerClerkId,
    method: "POST",
    body: {
      description: "Future dinner special",
      startsAt: new Date(now + 60 * 60_000).toISOString(),
      endsAt: new Date(now + 3 * 60 * 60_000).toISOString(),
      enabled: true,
      items: [{ itemId: dish.id, specialPricePaise: 15900 }],
    },
  });
  assert.equal(futureSpecial.status, 201);
  const pausedSpecial = await request(`${menuPath()}/chef-specials`, {
    user: ownerClerkId,
    method: "POST",
    body: {
      description: "Paused active window special",
      startsAt: new Date(now - 30 * 60_000).toISOString(),
      endsAt: new Date(now + 30 * 60_000).toISOString(),
      enabled: false,
      items: [{ itemId: dish.id, specialPricePaise: 13900 }],
    },
  });
  assert.equal(pausedSpecial.status, 201);

  const pubRes = await request(`${menuPath()}/publish`, {
    user: ownerClerkId,
    method: "POST",
    body: {},
  });
  assert.equal(pubRes.status, 200);
  const publicMenu = await readJson<TestMenu>(
    await request(`/v1/public/cafes/${encodeURIComponent(profileSlug)}/menu`),
  );
  assert.equal(publicMenu.chefSpecials.length, 0);

  await request(`${menuPath()}/items/${dish.id}`, {
    user: ownerClerkId,
    method: "DELETE",
  });
  await request(`${menuPath()}/categories/${cat.id}`, {
    user: ownerClerkId,
    method: "DELETE",
  });
});

test("photo replacement, deletion, orphan cleanup, and server-side >20KB finalize rejection", async () => {
  const objectStorage = new ObjectStorageService();
  const catRes = await request(`${menuPath()}/categories`, {
    user: ownerClerkId,
    method: "POST",
    body: { name: "Photo Lifecycle" },
  });
  assert.equal(catRes.status, 201);
  const cat = await readJson<TestMenuCategory>(catRes);
  const dishRes = await request(`${menuPath()}/items`, {
    user: ownerClerkId,
    method: "POST",
    body: {
      categoryId: cat.id,
      name: "Photo Dish",
      description: "Dish with lifecycle photos.",
      diet: "VEG",
      allergens: [],
      portionLabel: null,
      badge: null,
      available: true,
      variants: [{ label: "Regular", pricePaise: 25000 }],
    },
  });
  assert.equal(dishRes.status, 201);
  const dish = await readJson<TestMenuItem>(dishRes);

  async function uploadAndFinalize(buffer: Buffer, claimedSize = buffer.length) {
    const reqRes = await request(`${menuPath()}/items/${dish.id}/image/upload-url`, {
      user: ownerClerkId,
      method: "POST",
      body: { name: "dish.webp", size: claimedSize, contentType: "image/webp" },
    });
    assert.equal(reqRes.status, 200);
    const { uploadURL, objectPath } = await readJson<{ uploadURL: string; objectPath: string }>(reqRes);
    const putRes = await fetch(uploadURL, {
      method: "PUT",
      headers: { "Content-Type": "image/webp" },
      body: new Uint8Array(buffer),
    });
    assert.equal(putRes.ok, true);
    const finRes = await request(`${menuPath()}/items/${dish.id}/image/finalize`, {
      user: ownerClerkId,
      method: "POST",
      body: { objectPath },
    });
    return { finRes, objectPath };
  }

  // 1) Server-side finalize rejects an actually oversized (>20,000 B) WebP even if upload-url claimed <=20,000 B
  const noisePixels = Buffer.alloc(320 * 320 * 3);
  for (let i = 0; i < noisePixels.length; i += 1) {
    noisePixels[i] = (i * 73 + Math.floor(i / 5) * 29) % 256;
  }
  const oversizedWebp = await sharp(noisePixels, { raw: { width: 320, height: 320, channels: 3 } })
    .webp({ quality: 95 })
    .toBuffer();
  assert.ok(oversizedWebp.length > 20_000, `Expected >20KB WebP, got ${oversizedWebp.length}`);
  const oversizedAttempt = await uploadAndFinalize(oversizedWebp, 10_000);
  assert.equal(oversizedAttempt.finRes.status, 400);
  await assert.rejects(
    objectStorage.getObjectEntityFile(oversizedAttempt.objectPath),
    ObjectNotFoundError,
  );

  // 2) Upload photo #1 and publish revision — photo #1 becomes referenced by published revision
  const photo1 = await makeWebpBuffer({ r: 210, g: 120, b: 60 });
  const firstUpload = await uploadAndFinalize(photo1);
  assert.equal(firstUpload.finRes.status, 200);
  const pub1 = await request(`${menuPath()}/publish`, {
    user: ownerClerkId,
    method: "POST",
    body: {},
  });
  assert.equal(pub1.status, 200);
  const publicImg = await request(
    `/v1/public/cafes/${encodeURIComponent(profileSlug)}/menu/items/${dish.id}/image`,
  );
  assert.equal(publicImg.status, 200);
  assert.equal(publicImg.headers.get("content-type"), "image/webp");

  const imageUrl = new URL(publicImg.url);
  const etag = publicImg.headers.get("etag")!;
  imageUrl.searchParams.set("v", etag.slice(1, 13));
  const revalidate = () => fetch(imageUrl, { headers: { "If-None-Match": etag } });
  assert.equal((await revalidate()).status, 304);
  for (const state of [{ disabledAt: new Date() }, { disabledAt: null, status: "DRAFT" as const }]) {
    await db.update(cafeRestaurantProfilesTable).set(state).where(eq(cafeRestaurantProfilesTable.id, profileId));
    const denied = await revalidate();
    assert.equal(denied.status, 404);
    assert.equal(denied.headers.get("cache-control"), "no-store");
  }
  await db.update(cafeRestaurantProfilesTable).set({ status: "PUBLISHED" }).where(eq(cafeRestaurantProfilesTable.id, profileId));
  assert.equal((await revalidate()).status, 304);

  // 3) Replace with draft-only photo #2 — photo #1 must stay preserved because published revision references it
  const photo2 = await makeWebpBuffer({ r: 60, g: 160, b: 120 });
  const secondUpload = await uploadAndFinalize(photo2);
  assert.equal(secondUpload.finRes.status, 200);
  const revAssetRows = await db
    .select({ id: cafeRestaurantMenuRevisionAssetsTable.id })
    .from(cafeRestaurantMenuRevisionAssetsTable)
    .where(eq(cafeRestaurantMenuRevisionAssetsTable.objectPath, firstUpload.objectPath));
  assert.ok(revAssetRows.length >= 1);
  assert.ok(await objectStorage.getObjectEntityFile(firstUpload.objectPath));

  // 4) Replace with draft-only photo #3 — unreferenced photo #2 must be cleaned up (orphan cleanup)
  const photo3 = await makeWebpBuffer({ r: 90, g: 110, b: 190 });
  const thirdUpload = await uploadAndFinalize(photo3);
  assert.equal(thirdUpload.finRes.status, 200);
  await assert.rejects(
    objectStorage.getObjectEntityFile(secondUpload.objectPath),
    ObjectNotFoundError,
  );
  const photo2UploadRows = await db
    .select({ id: objectUploadsTable.id })
    .from(objectUploadsTable)
    .where(eq(objectUploadsTable.objectPath, secondUpload.objectPath));
  assert.equal(photo2UploadRows.length, 0);

  // 5) Delete photo — unreferenced draft photo #3 must be cleaned up and imageUrl becomes null
  const removeRes = await request(`${menuPath()}/items/${dish.id}/image`, {
    user: ownerClerkId,
    method: "DELETE",
  });
  assert.equal(removeRes.status, 200);
  await assert.rejects(
    objectStorage.getObjectEntityFile(thirdUpload.objectPath),
    ObjectNotFoundError,
  );
  const draftAfterRemove = await readJson<TestMenu>(
    await request(menuPath(), { user: ownerClerkId }),
  );
  const updatedDish = draftAfterRemove.categories
    .flatMap((c) => c.items)
    .find((i) => i.id === dish.id);
  assert.equal(updatedDish?.imageUrl, null);
  assert.equal((await revalidate()).status, 304);
  assert.equal((await request(`${menuPath()}/publish`, { user: ownerClerkId, method: "POST", body: {} })).status, 200);
  assert.equal((await revalidate()).status, 404);

  await request(`${menuPath()}/items/${dish.id}`, {
    user: ownerClerkId,
    method: "DELETE",
  });
  await request(`${menuPath()}/categories/${cat.id}`, {
    user: ownerClerkId,
    method: "DELETE",
  });
});

test("verified serving ranges, diet/course confirmation, fingerprint invalidation, duplicate clearing, and legacy backfill", async () => {
  const {
    cafeRestaurantMenuItemsTable,
    cafeRestaurantMenuVariantsTable,
    cafeRestaurantSurpriseMeItemMetadataTable,
  } = await import("@workspace/db");
  const { backfillCafeServingFacts } = await import(
    "../services/cafeServingBackfill.ts"
  );
  const { itemSourceFingerprint } = await import(
    "../services/cafeSurpriseMeLogic.ts"
  );

  const catRes = await request(`${menuPath()}/categories`, {
    user: ownerClerkId,
    method: "POST",
    body: { name: "Sharing Plates" },
  });
  assert.equal(catRes.status, 201);
  const cat = await readJson<{ id: string; name: string }>(catRes);

  // 1) Invalid serving ranges are rejected
  for (const badRange of [
    { servesPeopleMin: 2, servesPeopleMax: null, servingConfirmed: true },
    { servesPeopleMin: null, servesPeopleMax: 4, servingConfirmed: true },
    { servesPeopleMin: 5, servesPeopleMax: 2, servingConfirmed: true },
    { servesPeopleMin: 0, servesPeopleMax: 2, servingConfirmed: true },
    { servesPeopleMin: 1, servesPeopleMax: 51, servingConfirmed: true },
  ]) {
    const bad = await request(`${menuPath()}/items`, {
      user: ownerClerkId,
      method: "POST",
      body: {
        categoryId: cat.id,
        name: "Invalid Range Dish",
        description: null,
        diet: "VEG",
        dietConfirmed: true,
        courseRole: "STARTER",
        allergens: [],
        portionLabel: null,
        ...badRange,
        badge: null,
        available: true,
        variants: [{ label: "Regular", pricePaise: 15_000 }],
      },
    });
    assert.equal(bad.status, 400);
  }

  // 2) Explicit manager-supplied values are accepted without separate confirmation flags.
  const createRes = await request(`${menuPath()}/items`, {
    user: ownerClerkId,
    method: "POST",
    body: {
      categoryId: cat.id,
      name: "Mezze Platter",
      description: "Hummus, pita, falafel.",
      diet: "VEG",
      dietConfirmed: false,
      courseRole: "STARTER",
      courseRoleConfirmed: false,
      allergens: ["sesame"],
      portionLabel: "Large platter",
      servesPeopleMin: 2,
      servesPeopleMax: 4,
      servingNote: "Six pita triangles",
      servingConfirmed: false,
      badge: null,
      available: true,
      variants: [
        {
          label: "Half",
          pricePaise: 24_000,
          servesPeopleMin: 1,
          servesPeopleMax: 2,
          servingNote: "Three pita triangles",
          servingConfirmed: false,
        },
        {
          label: "Full",
          pricePaise: 42_000,
        },
      ],
    },
  });
  assert.equal(createRes.status, 201);
  const created = await readJson<{
    id: string;
    diet: string | null;
    dietConfirmed: boolean;
    courseRole: string | null;
    servesPeopleMin: number | null;
    servesPeopleMax: number | null;
    servingNote: string | null;
    variants: Array<{
      id: string;
      label: string;
      servesPeopleMin: number | null;
      servesPeopleMax: number | null;
      servingNote: string | null;
    }>;
  }>(createRes);
  assert.equal(created.diet, "VEG");
  assert.equal(created.dietConfirmed, true);
  assert.equal(created.courseRole, "STARTER");
  assert.equal(created.servesPeopleMin, 2);
  assert.equal(created.servesPeopleMax, 4);
  assert.equal(created.servingNote, "Six pita triangles");
  assert.equal(created.variants[0]?.servesPeopleMin, 1);
  assert.equal(created.variants[0]?.servesPeopleMax, 2);
  assert.equal(created.variants[1]?.servesPeopleMin, null);

  // 3) Unconfirmed diet (e.g. AI-imported row) is hidden from published public menu
  const unconfirmedRes = await request(`${menuPath()}/items`, {
    user: ownerClerkId,
    method: "POST",
    body: {
      categoryId: cat.id,
      name: "Imported Soup",
      description: null,
      diet: "VEG",
      dietConfirmed: false,
      allergens: [],
      portionLabel: null,
      badge: null,
      available: true,
      variants: [{ label: "Bowl", pricePaise: 12_000 }],
    },
  });
  assert.equal(unconfirmedRes.status, 201);
  const unconfirmed = await readJson<{ id: string }>(unconfirmedRes);
  await db
    .update(cafeRestaurantMenuItemsTable)
    .set({ diet: "VEG", dietVerifiedAt: null, dietVerifiedByUserId: null })
    .where(eq(cafeRestaurantMenuItemsTable.id, unconfirmed.id));

  // 4) Duplicate dish clears confirmation so confirmed facts are not silently copied
  const dupRes = await request(`${menuPath()}/items/${created.id}/duplicate`, {
    user: ownerClerkId,
    method: "POST",
    body: {},
  });
  assert.equal(dupRes.status, 201);
  const duplicated = await readJson<{
    id: string;
    dietConfirmed: boolean;
    courseRole: string | null;
    servesPeopleMin: number | null;
    servesPeopleMax: number | null;
    variants: Array<{ servesPeopleMin: number | null; servesPeopleMax: number | null }>;
  }>(dupRes);
  assert.equal(duplicated.dietConfirmed, false);
  assert.equal(duplicated.courseRole, null);
  assert.equal(duplicated.servesPeopleMin, null);
  assert.equal(duplicated.servesPeopleMax, null);
  assert.ok(duplicated.variants.every((v) => v.servesPeopleMin === null && v.servesPeopleMax === null));

  // Publish and verify public menu exposes confirmed facts and hides unconfirmed ones
  const pubRes = await request(`${menuPath()}/publish`, {
    user: ownerClerkId,
    method: "POST",
    body: {},
  });
  assert.equal(pubRes.status, 200);
  const publicMenu = await readJson<{
    categories: Array<{
      id: string;
      items: Array<{
        id: string;
        diet: string | null;
        dietConfirmed: boolean;
        courseRole: string | null;
        servesPeopleMin: number | null;
        servesPeopleMax: number | null;
        servingNote: string | null;
        portionLabel: string | null;
      }>;
    }>;
  }>(await request(`/v1/public/cafes/${encodeURIComponent(profileSlug)}/menu`));
  const publicItems = publicMenu.categories.flatMap((c) => c.items);
  const pubMezze = publicItems.find((i) => i.id === created.id);
  const pubImported = publicItems.find((i) => i.id === unconfirmed.id);
  const pubDup = publicItems.find((i) => i.id === duplicated.id);
  assert.equal(pubMezze?.servesPeopleMin, 2);
  assert.equal(pubMezze?.servesPeopleMax, 4);
  assert.equal(pubMezze?.portionLabel, "Large platter");
  assert.equal(pubMezze?.courseRole, "STARTER");
  assert.equal(pubImported?.diet, null);
  assert.equal(pubImported?.dietConfirmed, false);
  assert.equal(pubDup?.diet, null);
  assert.equal(pubDup?.courseRole, null);
  assert.equal(pubDup?.servesPeopleMin, null);

  // 5) Renaming the category invalidates source fingerprints so stale serving facts are hidden
  const renameRes = await request(`${menuPath()}/categories/${cat.id}`, {
    user: ownerClerkId,
    method: "PATCH",
    body: { name: "Renamed Sharing Plates" },
  });
  assert.equal(renameRes.status, 200);
  const draftAfterRename = await readJson<{
    categories: Array<{
      id: string;
      items: Array<{
        id: string;
        servesPeopleMin: number | null;
        servesPeopleMax: number | null;
        servingConfirmed: boolean;
        variants: Array<{ servesPeopleMin: number | null; servingConfirmed: boolean }>;
      }>;
    }>;
  }>(await request(menuPath(), { user: ownerClerkId }));
  const staleMezze = draftAfterRename.categories
    .flatMap((c) => c.items)
    .find((i) => i.id === created.id);
  assert.equal(staleMezze?.servesPeopleMin, 2);
  assert.equal(staleMezze?.servesPeopleMax, 4);
  assert.equal(staleMezze?.servingConfirmed, false);
  assert.equal(staleMezze?.variants[0].servesPeopleMin, 1);
  assert.ok(staleMezze?.variants.every((v) => !v.servingConfirmed));

  // 6) Legacy backfill migrates only fingerprint-current, staff-verified rows and is idempotent
  const legacyDishRes = await request(`${menuPath()}/items`, {
    user: ownerClerkId,
    method: "POST",
    body: {
      categoryId: cat.id,
      name: "Legacy Biryani",
      description: "Aromatic rice.",
      diet: "VEG",
      dietConfirmed: true,
      courseRole: "MAIN",
      allergens: [],
      portionLabel: "Handi",
      badge: null,
      available: true,
      variants: [{ label: "Full", pricePaise: 32_000 }],
    },
  });
  assert.equal(legacyDishRes.status, 201);
  const legacyDish = await readJson<{
    id: string;
    variants: Array<{ id: string; label: string; pricePaise: number }>;
  }>(legacyDishRes);
  const legacyVariant = legacyDish.variants[0]!;
  const currentFp = itemSourceFingerprint(
    {
      id: legacyDish.id,
      name: "Legacy Biryani",
      description: "Aromatic rice.",
      diet: "VEG",
      allergens: [],
      portionLabel: "Handi",
      available: true,
      variants: [legacyVariant],
    },
    { id: cat.id, name: "Renamed Sharing Plates" },
    legacyVariant,
  );
  const verifiedAt = new Date("2026-11-01T10:00:00Z");
  await db.insert(cafeRestaurantSurpriseMeItemMetadataTable).values([
    {
      profileId,
      itemId: legacyDish.id,
      variantId: legacyVariant.id,
      sourceFingerprint: currentFp,
      servesPeople: 3,
      servingNote: "Served with raita",
      ingredientListComplete: false,
      verifiedIngredients: [],
      verifiedAllergenAbsence: [],
      verifiedByUserId: owner.id,
      verifiedAt,
    },
    {
      profileId,
      itemId: unconfirmed.id,
      variantId: null,
      sourceFingerprint: "stale-fingerprint",
      servesPeople: 2,
      servingNote: "Should not migrate",
      ingredientListComplete: false,
      verifiedIngredients: [],
      verifiedAllergenAbsence: [],
      verifiedByUserId: owner.id,
      verifiedAt,
    },
  ]);

  const firstBackfill = await backfillCafeServingFacts();
  assert.equal(firstBackfill.migrated, 1);
  assert.equal(firstBackfill.stale, 1);

  const [migratedVariant] = await db
    .select()
    .from(cafeRestaurantMenuVariantsTable)
    .where(eq(cafeRestaurantMenuVariantsTable.id, legacyVariant.id));
  assert.equal(migratedVariant?.servesPeopleMin, 3);
  assert.equal(migratedVariant?.servesPeopleMax, 3);
  assert.equal(migratedVariant?.servingNote, "Served with raita");
  assert.equal(migratedVariant?.servingVerifiedByUserId, owner.id);
  assert.equal(migratedVariant?.servingVerifiedAt?.toISOString(), verifiedAt.toISOString());

  const [unmigratedItem] = await db
    .select()
    .from(cafeRestaurantMenuItemsTable)
    .where(eq(cafeRestaurantMenuItemsTable.id, unconfirmed.id));
  assert.equal(unmigratedItem?.servesPeopleMin, null);
  assert.equal(unmigratedItem?.servingVerifiedAt, null);

  const secondBackfill = await backfillCafeServingFacts();
  assert.equal(secondBackfill.migrated, 0);
  assert.equal(secondBackfill.alreadyPresent, 1);

  for (const id of [created.id, unconfirmed.id, duplicated.id, legacyDish.id]) {
    await request(`${menuPath()}/items/${id}`, { user: ownerClerkId, method: "DELETE" });
  }
  await request(`${menuPath()}/categories/${cat.id}`, { user: ownerClerkId, method: "DELETE" });
});
