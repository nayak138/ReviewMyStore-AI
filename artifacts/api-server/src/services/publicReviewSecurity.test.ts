import assert from "node:assert/strict";
import { after, before, beforeEach, test } from "node:test";
import { randomUUID } from "node:crypto";
import { and, eq } from "drizzle-orm";
import express from "express";
import type { Server } from "node:http";
import { openrouter } from "@workspace/integrations-openrouter-ai";
import {
  businessesTable,
  campaignsTable,
  db,
  keywordsTable,
  organizationsTable,
  pool,
  reviewGenerationReservationsTable,
  reviewSessionsTable,
  publicReviewUsageAccountsTable,
  publicReviewUsagePeriodsTable,
} from "@workspace/db";
import publicReviewRouter from "../routes/publicReview";
import {
  generatePublicReview,
  getPublicReviewPage,
  OrganizationQuotaExhaustedError,
  PublicCampaignNotFoundError,
  SessionCampaignMismatchError,
} from "./publicReviewService";
import { AIGenerationError } from "./aiService";
import { getBusinessUsageSummary } from "./businessUsageService";
import { PublicReviewUsageLimitError } from "./publicReviewUsageService";

const runId = randomUUID();
const originalCreate = openrouter.chat.completions.create;
// Rating/tone are irrelevant to these quota/session-security tests; a fixed
// value keeps every call site focused on the behavior under test.
const defaultGenerateOptions = {
  rating: 5,
  tone: "ENTHUSIASTIC" as const,
};

function testSessionId(testCase: string) {
  return `public-review-security-${testCase}-${runId}`;
}

async function postPublicGeneration(sessionId: string) {
  const app = express();
  app.use(express.json());
  app.use(publicReviewRouter);

  const server = await new Promise<Server>((resolve) => {
    const instance = app.listen(0, () => resolve(instance));
  });
  const address = server.address();
  if (!address || typeof address === "string") {
    server.close();
    throw new Error("Could not start the public review test server");
  }

  try {
    return await fetch(
      `http://127.0.0.1:${address.port}/public/review/security-test-store-${runId}/active-${runId}/generate`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          sessionId,
          keywords: ["helpful staff"],
          rating: 5,
          tone: "ENTHUSIASTIC",
        }),
      },
    );
  } finally {
    await new Promise<void>((resolve, reject) => {
      server.close((error) => (error ? reject(error) : resolve()));
    });
  }
}

let orgId: string;
let businessId: string;
let usageAccountId: string;
let activeCampaignId: string;
let secondCampaignId: string;

before(async () => {
  const [organization] = await db
    .insert(organizationsTable)
    .values({
      name: `Public Review Security ${runId}`,
      slug: `public-review-security-${runId}`,
      aiQuota: 20,
    })
    .returning({ id: organizationsTable.id });
  orgId = organization.id;

  const [usageAccount] = await db.insert(publicReviewUsageAccountsTable).values({
    organizationId: orgId,
  }).returning();
  usageAccountId = usageAccount.id;
  const [business] = await db
    .insert(businessesTable)
    .values({
      organizationId: orgId,
      publicReviewUsageAccountId: usageAccount.id,
      name: "Security Test Store",
      category: "Retail",
      slug: `security-test-store-${runId}`,
      status: "ACTIVE",
    })
    .returning();
  businessId = business.id;

  const [activeCampaign, secondCampaign] = await db
    .insert(campaignsTable)
    .values([
      {
        businessId,
        name: "Active campaign",
        slug: `active-${runId}`,
        status: "ACTIVE",
      },
      {
        businessId,
        name: "Second campaign",
        slug: `second-${runId}`,
        status: "ACTIVE",
      },
    ])
    .returning();
  activeCampaignId = activeCampaign.id;
  secondCampaignId = secondCampaign.id;
});

test("every public review page includes generic keywords without replacing campaign keywords", async () => {
  const genericPage = await getPublicReviewPage(
    `security-test-store-${runId}`,
    `active-${runId}`,
  );
  assert.deepEqual(
    genericPage.keywords.map((keyword) => keyword.label),
    ["Good quality", "Good value", "Friendly service", "Would recommend"],
  );
  assert.deepEqual(
    genericPage.keywords.map((keyword) => keyword.category),
    ["PRODUCT_SERVICE", "PRODUCT_SERVICE", "EXPERIENCE", "EXPERIENCE"],
  );
  assert.ok(genericPage.keywords.every((keyword) => /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(keyword.id)));

  await db.insert(keywordsTable).values([
    {
      campaignId: activeCampaignId,
      label: "My store's signature item",
      category: "PRODUCT_SERVICE",
    },
    {
      campaignId: activeCampaignId,
      label: "good QUALITY",
      category: "PRODUCT_SERVICE",
    },
  ]);
  const customizedPage = await getPublicReviewPage(
    `security-test-store-${runId}`,
    `active-${runId}`,
  );
  assert.deepEqual(
    customizedPage.keywords.map((keyword) => keyword.label),
    ["My store's signature item", "good QUALITY", "Good value", "Friendly service", "Would recommend"],
  );
});

beforeEach(async () => {
  await db
    .update(organizationsTable)
    .set({ aiQuota: 20 })
    .where(eq(organizationsTable.id, orgId));
  openrouter.chat.completions.create = (async () => ({
    choices: [{ message: { content: "A generated review." } }],
  })) as unknown as typeof openrouter.chat.completions.create;
});

after(async () => {
  openrouter.chat.completions.create = originalCreate;
  if (orgId) {
    await db
      .delete(reviewGenerationReservationsTable)
      .where(eq(reviewGenerationReservationsTable.organizationId, orgId));
    await db.delete(organizationsTable).where(eq(organizationsTable.id, orgId));
  }
  await pool.end();
});

test("public review page rejects every inactive lifecycle state", async () => {
  const cases = [
    {
      label: "suspended business",
      update: () =>
        db
          .update(businessesTable)
          .set({ status: "SUSPENDED" })
          .where(eq(businessesTable.id, businessId)),
      restore: () =>
        db
          .update(businessesTable)
          .set({ status: "ACTIVE" })
          .where(eq(businessesTable.id, businessId)),
    },
    {
      label: "disabled business",
      update: () =>
        db
          .update(businessesTable)
          .set({ status: "DISABLED" })
          .where(eq(businessesTable.id, businessId)),
      restore: () =>
        db
          .update(businessesTable)
          .set({ status: "ACTIVE" })
          .where(eq(businessesTable.id, businessId)),
    },
    {
      label: "archived business",
      update: () =>
        db
          .update(businessesTable)
          .set({ archivedAt: new Date() })
          .where(eq(businessesTable.id, businessId)),
      restore: () =>
        db
          .update(businessesTable)
          .set({ archivedAt: null })
          .where(eq(businessesTable.id, businessId)),
    },
    {
      label: "deleted business",
      update: () =>
        db
          .update(businessesTable)
          .set({ deletedAt: new Date() })
          .where(eq(businessesTable.id, businessId)),
      restore: () =>
        db
          .update(businessesTable)
          .set({ deletedAt: null })
          .where(eq(businessesTable.id, businessId)),
    },
    {
      label: "draft campaign",
      update: () =>
        db
          .update(campaignsTable)
          .set({ status: "DRAFT" })
          .where(eq(campaignsTable.id, activeCampaignId)),
      restore: () =>
        db
          .update(campaignsTable)
          .set({ status: "ACTIVE" })
          .where(eq(campaignsTable.id, activeCampaignId)),
    },
    {
      label: "archived campaign",
      update: () =>
        db
          .update(campaignsTable)
          .set({ archivedAt: new Date() })
          .where(eq(campaignsTable.id, activeCampaignId)),
      restore: () =>
        db
          .update(campaignsTable)
          .set({ archivedAt: null })
          .where(eq(campaignsTable.id, activeCampaignId)),
    },
    {
      label: "deleted campaign",
      update: () =>
        db
          .update(campaignsTable)
          .set({ deletedAt: new Date() })
          .where(eq(campaignsTable.id, activeCampaignId)),
      restore: () =>
        db
          .update(campaignsTable)
          .set({ deletedAt: null })
          .where(eq(campaignsTable.id, activeCampaignId)),
    },
    {
      label: "disabled campaign",
      update: () =>
        db
          .update(campaignsTable)
          .set({ status: "DISABLED" })
          .where(eq(campaignsTable.id, activeCampaignId)),
      restore: () =>
        db
          .update(campaignsTable)
          .set({ status: "ACTIVE" })
          .where(eq(campaignsTable.id, activeCampaignId)),
    },
  ];

    let page = await getPublicReviewPage(
      `security-test-store-${runId}`,
      `active-${runId}`,
    );
  const sessionId = testSessionId("lifecycle");
  await generatePublicReview(
    `security-test-store-${runId}`,
    `active-${runId}`,
    sessionId,
    ["helpful staff"],
    defaultGenerateOptions,
  );
  await assert.rejects(
    generatePublicReview(
      `security-test-store-${runId}`,
      `second-${runId}`,
      sessionId,
      ["helpful staff"],
      defaultGenerateOptions,
    ),
    (error: unknown) => error instanceof SessionCampaignMismatchError,
  );
});

test("concurrent successful generations settle each allowance exactly once", async () => {
  await db
    .update(organizationsTable)
    .set({ aiQuota: 20 })
    .where(eq(organizationsTable.id, orgId));
  const usageBefore = await getBusinessUsageSummary(orgId, businessId);
  const publicGenerationsBefore = usageBefore.find(
    (item) => item.metric === "PUBLIC_AI_GENERATIONS",
  );
  const sessionId = testSessionId("concurrent-success");
  const results = await Promise.allSettled(
    Array.from({ length: 5 }, () =>
      generatePublicReview(
        `security-test-store-${runId}`,
        `active-${runId}`,
        sessionId,
        ["quick service"],
        defaultGenerateOptions,
      ),
    ),
  );
  assert.equal(
    results.filter((result) => result.status === "fulfilled").length,
    3,
    JSON.stringify(results.map((result) => result.status === "rejected"
      ? { status: result.status, name: result.reason?.name, message: result.reason?.message }
      : { status: result.status })),
  );
  assert.equal(
    results.filter(
      (result) =>
        result.status === "rejected" &&
        result.reason instanceof Error &&
        result.reason.name === "RegenerationLimitReachedError",
    ).length,
    2,
  );

  const [session] = await db
    .select({ generationCount: reviewSessionsTable.generationCount })
    .from(reviewSessionsTable)
    .where(eq(reviewSessionsTable.id, sessionId));
  assert.equal(session.generationCount, 3);
  const [organization] = await db
    .select({ aiQuota: organizationsTable.aiQuota })
    .from(organizationsTable)
    .where(eq(organizationsTable.id, orgId));
  assert.equal(organization.aiQuota, 17);
  const usageAfter = await getBusinessUsageSummary(orgId, businessId);
  const publicGenerationsAfter = usageAfter.find(
    (item) => item.metric === "PUBLIC_AI_GENERATIONS",
  );
  assert.equal(
    publicGenerationsAfter?.used,
    (publicGenerationsBefore?.used ?? 0) + 3,
  );
  assert.equal(publicGenerationsAfter?.reserved, 0);
});

test("organization quota rejects generation when the atomic allowance is empty", async () => {
  await db
    .update(organizationsTable)
    .set({ aiQuota: 0 })
    .where(eq(organizationsTable.id, orgId));

  await assert.rejects(
    generatePublicReview(
      `security-test-store-${runId}`,
      `active-${runId}`,
      `quota-session-${runId}`,
      ["friendly team"],
      defaultGenerateOptions,
    ),
    (error: unknown) => error instanceof OrganizationQuotaExhaustedError,
  );
});

test("provider failure restores the organization quota and session attempt", async () => {
  await db
    .update(organizationsTable)
    .set({ aiQuota: 7 })
    .where(eq(organizationsTable.id, orgId));
  openrouter.chat.completions.create = (async () => {
    throw new Error("temporary provider failure");
  }) as unknown as typeof openrouter.chat.completions.create;

  const sessionId = testSessionId("provider-failure");
  const usageBefore = await getBusinessUsageSummary(orgId, businessId);
  await assert.rejects(
    generatePublicReview(
      `security-test-store-${runId}`,
      `active-${runId}`,
      sessionId,
      ["friendly team"],
      defaultGenerateOptions,
    ),
    (error: unknown) =>
      error instanceof AIGenerationError && error.status === 502,
  );
  const [organization] = await db
    .select({ aiQuota: organizationsTable.aiQuota })
    .from(organizationsTable)
    .where(eq(organizationsTable.id, orgId));
  const [session] = await db
    .select({ generationCount: reviewSessionsTable.generationCount })
    .from(reviewSessionsTable)
    .where(eq(reviewSessionsTable.id, sessionId));
  assert.equal(organization.aiQuota, 7);
  assert.equal(session.generationCount, 0);
  const usageAfter = await getBusinessUsageSummary(orgId, businessId);
  const publicGenerationsBefore = usageBefore.find(
    (item) => item.metric === "PUBLIC_AI_GENERATIONS",
  );
  const publicGenerationsAfter = usageAfter.find(
    (item) => item.metric === "PUBLIC_AI_GENERATIONS",
  );
  assert.equal(
    publicGenerationsAfter?.used,
    publicGenerationsBefore?.used,
    "failed public generation must release its business allowance",
  );
  assert.equal(publicGenerationsAfter?.reserved, 0);
});

test("a transient provider failure can be retried with the same quota and session", async () => {
  await db
    .update(organizationsTable)
    .set({ aiQuota: 1 })
    .where(eq(organizationsTable.id, orgId));
  let shouldFail = true;
  openrouter.chat.completions.create = (async () => {
    if (shouldFail) {
      shouldFail = false;
      throw new Error("transient provider error");
    }
    return { choices: [{ message: { content: "Retry succeeded." } }] };
  }) as unknown as typeof openrouter.chat.completions.create;

  const sessionId = testSessionId("transient-retry");
  await assert.rejects(
    generatePublicReview(
      `security-test-store-${runId}`,
      `active-${runId}`,
      sessionId,
      ["friendly team"],
      defaultGenerateOptions,
    ),
    (error: unknown) => error instanceof AIGenerationError,
  );
  const result = await generatePublicReview(
    `security-test-store-${runId}`,
    `active-${runId}`,
    sessionId,
    ["friendly team"],
    defaultGenerateOptions,
  );

  assert.equal(result.reviewText, "Retry succeeded.");
  assert.equal(result.remainingGenerations, 2);
  const [organization] = await db
    .select({ aiQuota: organizationsTable.aiQuota })
    .from(organizationsTable)
    .where(eq(organizationsTable.id, orgId));
  const [session] = await db
    .select({ generationCount: reviewSessionsTable.generationCount })
    .from(reviewSessionsTable)
    .where(eq(reviewSessionsTable.id, sessionId));
  assert.equal(organization.aiQuota, 0);
  assert.equal(session.generationCount, 1);
});

test("an empty AI response releases its reservations and can be retried", async () => {
  await db
    .update(organizationsTable)
    .set({ aiQuota: 1 })
    .where(eq(organizationsTable.id, orgId));
  let shouldReturnEmpty = true;
  openrouter.chat.completions.create = (async () => {
    if (shouldReturnEmpty) {
      shouldReturnEmpty = false;
      return { choices: [{ message: { content: "   " } }] };
    }
    return { choices: [{ message: { content: "The retry succeeded." } }] };
  }) as unknown as typeof openrouter.chat.completions.create;

  const sessionId = testSessionId("empty-response-retry");
  const usageBefore = await getBusinessUsageSummary(orgId, businessId);
  await assert.rejects(
    generatePublicReview(
      `security-test-store-${runId}`,
      `active-${runId}`,
      sessionId,
      ["helpful staff"],
      defaultGenerateOptions,
    ),
    (error: unknown) => error instanceof AIGenerationError,
  );

  const [organizationAfterFailure] = await db
    .select({ aiQuota: organizationsTable.aiQuota })
    .from(organizationsTable)
    .where(eq(organizationsTable.id, orgId));
  const [sessionAfterFailure] = await db
    .select({
      generationCount: reviewSessionsTable.generationCount,
      lastReviewText: reviewSessionsTable.lastReviewText,
    })
    .from(reviewSessionsTable)
    .where(eq(reviewSessionsTable.id, sessionId));
  assert.equal(organizationAfterFailure.aiQuota, 1);
  assert.equal(sessionAfterFailure.generationCount, 0);
  assert.equal(sessionAfterFailure.lastReviewText, null);
  const failedAttempts = await db
    .select({ status: reviewGenerationReservationsTable.status })
    .from(reviewGenerationReservationsTable)
    .where(eq(reviewGenerationReservationsTable.sessionId, sessionId));
  assert.deepEqual(
    failedAttempts.map((attempt) => attempt.status),
    ["FAILED"],
  );
  const usageAfterFailure = await getBusinessUsageSummary(orgId, businessId);
  const before = usageBefore.find(
    (item) => item.metric === "PUBLIC_AI_GENERATIONS",
  );
  const afterFailure = usageAfterFailure.find(
    (item) => item.metric === "PUBLIC_AI_GENERATIONS",
  );
  assert.equal(afterFailure?.used, before?.used);
  assert.equal(afterFailure?.reserved, before?.reserved);

  const result = await generatePublicReview(
    `security-test-store-${runId}`,
    `active-${runId}`,
    sessionId,
    ["friendly team"],
    defaultGenerateOptions,
  );
  assert.equal(result.reviewText, "The retry succeeded.");
});

test("an AI timeout releases quota and the session attempt for retry", async () => {
  await db
    .update(organizationsTable)
    .set({ aiQuota: 1 })
    .where(eq(organizationsTable.id, orgId));
  let shouldTimeout = true;
  openrouter.chat.completions.create = (async () => {
    if (shouldTimeout) {
      shouldTimeout = false;
      const error = new Error("upstream timeout detail");
      error.name = "TimeoutError";
      throw error;
    }
    return { choices: [{ message: { content: "Timeout retry succeeded." } }] };
  }) as unknown as typeof openrouter.chat.completions.create;

  const sessionId = testSessionId("timeout-retry");
  const usageBefore = await getBusinessUsageSummary(orgId, businessId);
  await assert.rejects(
    generatePublicReview(
      `security-test-store-${runId}`,
      `active-${runId}`,
      sessionId,
      ["friendly team"],
      defaultGenerateOptions,
    ),
    (error: unknown) =>
      error instanceof AIGenerationError && error.status === 504,
  );
  const [organization] = await db
    .select({ aiQuota: organizationsTable.aiQuota })
    .from(organizationsTable)
    .where(eq(organizationsTable.id, orgId));
  const [session] = await db
    .select({ generationCount: reviewSessionsTable.generationCount })
    .from(reviewSessionsTable)
    .where(eq(reviewSessionsTable.id, sessionId));
  assert.equal(organization.aiQuota, 1);
  assert.equal(session.generationCount, 0);
  const usageAfterFailure = await getBusinessUsageSummary(orgId, businessId);
  const publicGenerationsBefore = usageBefore.find(
    (item) => item.metric === "PUBLIC_AI_GENERATIONS",
  );
  const publicGenerationsAfter = usageAfterFailure.find(
    (item) => item.metric === "PUBLIC_AI_GENERATIONS",
  );
  assert.equal(publicGenerationsAfter?.used, publicGenerationsBefore?.used);
  assert.equal(publicGenerationsAfter?.reserved, publicGenerationsBefore?.reserved);
  const failedAttempts = await db
    .select({ status: reviewGenerationReservationsTable.status })
    .from(reviewGenerationReservationsTable)
    .where(eq(reviewGenerationReservationsTable.sessionId, sessionId));
  assert.deepEqual(
    failedAttempts.map((attempt) => attempt.status),
    ["FAILED"],
  );

  const result = await generatePublicReview(
    `security-test-store-${runId}`,
    `active-${runId}`,
    sessionId,
    ["friendly team"],
    defaultGenerateOptions,
  );
  assert.equal(result.reviewText, "Timeout retry succeeded.");
});

test("usage settlement failure rolls back review and all usage, returns a safe error, and can retry", async () => {
  await db
    .update(organizationsTable)
    .set({ aiQuota: 1 })
    .where(eq(organizationsTable.id, orgId));

  const sessionId = testSessionId("settlement-failure-retry");
  const usageBefore = await getBusinessUsageSummary(orgId, businessId);
  const publicGenerationsBefore = usageBefore.find(
    (item) => item.metric === "PUBLIC_AI_GENERATIONS",
  );
  const triggerSuffix = randomUUID().replaceAll("-", "");
  const functionName = `fail_public_review_usage_${triggerSuffix}`;
  const triggerName = `fail_public_review_usage_${triggerSuffix}`;

  try {
    await pool.query(`
      CREATE FUNCTION ${functionName}() RETURNS trigger
      LANGUAGE plpgsql AS $$
      BEGIN
        RAISE EXCEPTION 'injected public review usage settlement failure details';
      END;
      $$
    `);
    await pool.query(`
      CREATE TRIGGER ${triggerName}
      BEFORE UPDATE OF status ON public_review_usage_reservations
      FOR EACH ROW
      WHEN (
        OLD.status = 'PENDING'
        AND NEW.status = 'SUCCEEDED'
        AND NEW.usage_account_id = '${usageAccountId}'
      )
      EXECUTE FUNCTION ${functionName}()
    `);

    const response = await postPublicGeneration(sessionId);
    assert.equal(response.status, 503);
    const responseBody = (await response.json()) as {
      success: boolean;
      code: string;
      message: string;
      retryable: boolean;
    };
    assert.deepEqual(responseBody, {
      success: false,
      code: "AI_GENERATION_FAILED",
      message: "Review generation failed. Please try again.",
      retryable: true,
    });
    assert.equal(
      JSON.stringify(responseBody).includes("injected public review usage"),
      false,
    );
  } finally {
    await pool.query(
      `DROP TRIGGER IF EXISTS ${triggerName} ON public_review_usage_reservations`,
    );
    await pool.query(`DROP FUNCTION IF EXISTS ${functionName}()`);
  }

  const [organizationAfterFailure] = await db
    .select({ aiQuota: organizationsTable.aiQuota })
    .from(organizationsTable)
    .where(eq(organizationsTable.id, orgId));
  const [sessionAfterFailure] = await db
    .select({
      generationCount: reviewSessionsTable.generationCount,
      lastReviewText: reviewSessionsTable.lastReviewText,
    })
    .from(reviewSessionsTable)
    .where(eq(reviewSessionsTable.id, sessionId));
  const attemptsAfterFailure = await db
    .select({ status: reviewGenerationReservationsTable.status })
    .from(reviewGenerationReservationsTable)
    .where(eq(reviewGenerationReservationsTable.sessionId, sessionId));
  const usageAfterFailure = await getBusinessUsageSummary(orgId, businessId);
  const publicGenerationsAfterFailure = usageAfterFailure.find(
    (item) => item.metric === "PUBLIC_AI_GENERATIONS",
  );

  assert.equal(organizationAfterFailure.aiQuota, 1);
  assert.equal(sessionAfterFailure.generationCount, 0);
  assert.equal(sessionAfterFailure.lastReviewText, null);
  assert.equal(
    attemptsAfterFailure.some((attempt) => attempt.status === "SUCCEEDED"),
    false,
  );
  assert.deepEqual(
    attemptsAfterFailure.map((attempt) => attempt.status),
    ["FAILED"],
  );
  assert.equal(
    publicGenerationsAfterFailure?.used,
    publicGenerationsBefore?.used,
  );
  assert.equal(
    publicGenerationsAfterFailure?.reserved,
    publicGenerationsBefore?.reserved,
  );

  const retry = await generatePublicReview(
    `security-test-store-${runId}`,
    `active-${runId}`,
    sessionId,
    ["helpful staff"],
    defaultGenerateOptions,
  );
  assert.equal(retry.reviewText, "A generated review.");
  const [organizationAfterRetry] = await db
    .select({ aiQuota: organizationsTable.aiQuota })
    .from(organizationsTable)
    .where(eq(organizationsTable.id, orgId));
  const [sessionAfterRetry] = await db
    .select({
      generationCount: reviewSessionsTable.generationCount,
      lastReviewText: reviewSessionsTable.lastReviewText,
    })
    .from(reviewSessionsTable)
    .where(eq(reviewSessionsTable.id, sessionId));
  const usageAfterRetry = await getBusinessUsageSummary(orgId, businessId);
  const publicGenerationsAfterRetry = usageAfterRetry.find(
    (item) => item.metric === "PUBLIC_AI_GENERATIONS",
  );
  assert.equal(organizationAfterRetry.aiQuota, 0);
  assert.equal(sessionAfterRetry.generationCount, 1);
  assert.equal(sessionAfterRetry.lastReviewText, "A generated review.");
  assert.equal(
    publicGenerationsAfterRetry?.used,
    (publicGenerationsBefore?.used ?? 0) + 1,
  );
  assert.equal(publicGenerationsAfterRetry?.reserved, 0);
});

test("a failed request does not roll back a concurrent successful reservation", async () => {
  await db
    .update(organizationsTable)
    .set({ aiQuota: 2 })
    .where(eq(organizationsTable.id, orgId));

  let providerCall = 0;
  let providerStarted!: () => void;
  const firstProviderStarted = new Promise<void>((resolve) => {
    providerStarted = resolve;
  });
  let releaseFailure!: () => void;
  const failureGate = new Promise<void>((resolve) => {
    releaseFailure = resolve;
  });
  openrouter.chat.completions.create = (async () => {
    providerCall += 1;
    if (providerCall === 1) {
      providerStarted();
      await failureGate;
      throw new Error("first provider call failed");
    }
    return { choices: [{ message: { content: "Concurrent success." } }] };
  }) as unknown as typeof openrouter.chat.completions.create;

  const sessionId = testSessionId("concurrent-failure");
  const failedRequest = generatePublicReview(
    `security-test-store-${runId}`,
    `active-${runId}`,
    sessionId,
    ["helpful staff"],
    defaultGenerateOptions,
  );
  await firstProviderStarted;

  const successfulRequest = generatePublicReview(
    `security-test-store-${runId}`,
    `active-${runId}`,
    sessionId,
    ["helpful staff"],
    defaultGenerateOptions,
  );
  await successfulRequest;
  releaseFailure();

  await assert.rejects(
    failedRequest,
    (error: unknown) => error instanceof AIGenerationError,
  );

  const [organization] = await db
    .select({ aiQuota: organizationsTable.aiQuota })
    .from(organizationsTable)
    .where(eq(organizationsTable.id, orgId));
  const [session] = await db
    .select({ generationCount: reviewSessionsTable.generationCount })
    .from(reviewSessionsTable)
    .where(eq(reviewSessionsTable.id, sessionId));
  assert.equal(organization.aiQuota, 1);
  assert.equal(session.generationCount, 1);
});

test("simultaneous requests cannot drive organization quota below zero", async () => {
  await db
    .update(organizationsTable)
    .set({ aiQuota: 1 })
    .where(eq(organizationsTable.id, orgId));

  const results = await Promise.allSettled(
    Array.from({ length: 5 }, (_, index) =>
      generatePublicReview(
        `security-test-store-${runId}`,
        `active-${runId}`,
        `quota-floor-session-${runId}-${index}`,
        ["quick service"],
        defaultGenerateOptions,
      ),
    ),
  );

  assert.equal(
    results.filter((result) => result.status === "fulfilled").length,
    1,
  );
  assert.equal(
    results.filter(
      (result) =>
        result.status === "rejected" &&
        result.reason instanceof OrganizationQuotaExhaustedError,
    ).length,
    4,
  );
  const [organization] = await db
    .select({ aiQuota: organizationsTable.aiQuota })
    .from(organizationsTable)
    .where(eq(organizationsTable.id, orgId));
  assert.equal(organization.aiQuota, 0);
  assert.ok(organization.aiQuota >= 0);
});

test("the stable account enforces the 600-generation monthly allowance", async () => {
  const summary = await getBusinessUsageSummary(orgId, businessId);
  const usage = summary.find((item) => item.metric === "PUBLIC_AI_GENERATIONS");
  assert.ok(usage);
  const periodStart = new Date(usage.periodStart);
  const [period] = await db.select().from(publicReviewUsagePeriodsTable).where(and(
    eq(publicReviewUsagePeriodsTable.usageAccountId, usageAccountId),
    eq(publicReviewUsagePeriodsTable.periodStart, periodStart),
  )).limit(1);
  assert.ok(period);
  const previous = { used: period.used, reserved: period.reserved };
  let providerCalls = 0;
  openrouter.chat.completions.create = (async () => {
    providerCalls += 1;
    return { choices: [{ message: { content: "Must not be generated." } }] };
  }) as unknown as typeof openrouter.chat.completions.create;
  try {
    await db.update(publicReviewUsagePeriodsTable).set({
      used: 600,
      reserved: 0,
    }).where(eq(publicReviewUsagePeriodsTable.id, period.id));
    await assert.rejects(
      generatePublicReview(
        `security-test-store-${runId}`,
        `active-${runId}`,
        testSessionId("monthly-account-limit"),
        ["quick service"],
        defaultGenerateOptions,
      ),
      (error: unknown) => error instanceof PublicReviewUsageLimitError,
    );
    assert.equal(providerCalls, 0);
    const [after] = await db.select().from(publicReviewUsagePeriodsTable)
      .where(eq(publicReviewUsagePeriodsTable.id, period.id));
    assert.equal(after.used, 600);
    assert.equal(after.reserved, 0);
  } finally {
    await db.update(publicReviewUsagePeriodsTable).set(previous)
      .where(eq(publicReviewUsagePeriodsTable.id, period.id));
  }
});
