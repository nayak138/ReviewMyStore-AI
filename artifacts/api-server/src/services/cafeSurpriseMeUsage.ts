import { randomUUID } from "node:crypto";
import { and, count, eq, gt, sql } from "drizzle-orm";
import {
  cafeRestaurantSurpriseMeReservationsTable,
  cafeRestaurantSurpriseMeUsagePeriodsTable,
  db,
} from "@workspace/db";
import { SURPRISE_ME_AI_LIMITS, SURPRISE_ME_MODELS } from "./cafeSurpriseMeAi";

const DAY_REQUEST_LIMIT = 200;
const TENANT_DAILY_NANO_USD = 1_000_000_000;
const PLATFORM_DAILY_NANO_USD = 10_000_000_000;
type UsageExecutor = Pick<typeof db, "insert" | "select">;

export class CafeSurpriseMeQuotaError extends Error {
  readonly status = 429;
  readonly code = "SURPRISE_ME_DAILY_LIMIT";

  constructor(message = "This Cafe has reached today's Surprise Me limit.") {
    super(message);
    this.name = "CafeSurpriseMeQuotaError";
  }
}

export type SurpriseMeReservation = {
  id: string;
  profileId: string;
  periodDay: string;
  reservedNanoUsd: number;
};

function utcDay(date = new Date()): string {
  return date.toISOString().slice(0, 10);
}

function tenantKey(profileId: string, periodDay: string): string {
  return `TENANT:${profileId}:${periodDay}`;
}

let platformScopeNamespaceForTests: string | undefined;

/**
 * Test-only isolation: routes platform-wide spending to a dedicated row so
 * automated tests never reserve against the genuine shared daily allowance.
 * Production code never calls this; `undefined` restores the real key.
 */
export function setSurpriseMePlatformScopeNamespaceForTests(
  namespace: string | undefined,
): void {
  if (process.env.NODE_ENV !== "test") {
    throw new Error("Surprise Me platform scope overrides are only available in test processes.");
  }
  if (namespace !== undefined && !/^[A-Za-z0-9-]{8,64}$/.test(namespace)) {
    throw new Error("Invalid Surprise Me test platform namespace.");
  }
  platformScopeNamespaceForTests = namespace;
}

export function surpriseMePlatformScopeKey(periodDay: string): string {
  return platformScopeNamespaceForTests
    ? `PLATFORM-TEST:${platformScopeNamespaceForTests}:${periodDay}`
    : `PLATFORM:${periodDay}`;
}

function platformKey(periodDay: string): string {
  return surpriseMePlatformScopeKey(periodDay);
}

async function ensureScopeRow(
  executor: UsageExecutor,
  {
    scopeKey,
    scope,
    profileId,
    periodDay,
  }: {
    scopeKey: string;
    scope: "TENANT" | "PLATFORM";
    profileId: string | null;
    periodDay: string;
  },
) {
  await executor
    .insert(cafeRestaurantSurpriseMeUsagePeriodsTable)
    .values({ scopeKey, scope, profileId, periodDay })
    .onConflictDoNothing({
      target: cafeRestaurantSurpriseMeUsagePeriodsTable.scopeKey,
    });
  const [row] = await executor
    .select()
    .from(cafeRestaurantSurpriseMeUsagePeriodsTable)
    .where(eq(cafeRestaurantSurpriseMeUsagePeriodsTable.scopeKey, scopeKey))
    .for("update");
  if (!row) throw new Error("Could not lock the Surprise Me usage period.");
  return row;
}

export async function reserveSurpriseMeRequest(
  profileId: string,
  initialNanoUsd: number,
): Promise<SurpriseMeReservation> {
  if (
    !Number.isSafeInteger(initialNanoUsd) ||
    initialNanoUsd < 0 ||
    initialNanoUsd > SURPRISE_ME_AI_LIMITS.requestNanoUsd
  ) {
    throw new Error("Invalid Surprise Me budget reservation.");
  }
  const periodDay = utcDay();
  const reservationId = randomUUID();
  const tenantScopeKey = tenantKey(profileId, periodDay);
  const platformScopeKey = platformKey(periodDay);
  const now = new Date();

  return db.transaction(async (tx) => {
    const tenant = await ensureScopeRow(tx, {
      scopeKey: tenantScopeKey,
      scope: "TENANT",
      profileId,
      periodDay,
    });
    const platform = await ensureScopeRow(tx, {
      scopeKey: platformScopeKey,
      scope: "PLATFORM",
      profileId: null,
      periodDay,
    });
    if (tenant.recommendationCount >= DAY_REQUEST_LIMIT) {
      throw new CafeSurpriseMeQuotaError();
    }
    if (
      tenant.usedNanoUsd + tenant.reservedNanoUsd + initialNanoUsd >
      TENANT_DAILY_NANO_USD
    ) {
      throw new CafeSurpriseMeQuotaError(
        "This Cafe has reached today's AI spending limit.",
      );
    }
    if (
      platform.usedNanoUsd + platform.reservedNanoUsd + initialNanoUsd >
      PLATFORM_DAILY_NANO_USD
    ) {
      throw new CafeSurpriseMeQuotaError(
        "The Surprise Me service has reached today's AI spending limit.",
      );
    }
    await tx
      .update(cafeRestaurantSurpriseMeUsagePeriodsTable)
      .set({
        recommendationCount: sql`${cafeRestaurantSurpriseMeUsagePeriodsTable.recommendationCount} + 1`,
        reservedNanoUsd: sql`${cafeRestaurantSurpriseMeUsagePeriodsTable.reservedNanoUsd} + ${initialNanoUsd}`,
        updatedAt: now,
      })
      .where(
        eq(
          cafeRestaurantSurpriseMeUsagePeriodsTable.scopeKey,
          tenantScopeKey,
        ),
      );
    await tx
      .update(cafeRestaurantSurpriseMeUsagePeriodsTable)
      .set({
        reservedNanoUsd: sql`${cafeRestaurantSurpriseMeUsagePeriodsTable.reservedNanoUsd} + ${initialNanoUsd}`,
        updatedAt: now,
      })
      .where(
        eq(
          cafeRestaurantSurpriseMeUsagePeriodsTable.scopeKey,
          platformScopeKey,
        ),
      );
    await tx.insert(cafeRestaurantSurpriseMeReservationsTable).values({
      id: reservationId,
      profileId,
      periodDay,
      tenantScopeKey,
      platformScopeKey,
      status: "PENDING",
      reservedNanoUsd: initialNanoUsd,
      expiresAt: new Date(now.getTime() + 15 * 60_000),
    });
    return {
      id: reservationId,
      profileId,
      periodDay,
      reservedNanoUsd: initialNanoUsd,
    };
  });
}

export async function increaseSurpriseMeReservation(
  reservation: SurpriseMeReservation,
  additionalNanoUsd: number,
): Promise<SurpriseMeReservation> {
  if (!Number.isSafeInteger(additionalNanoUsd) || additionalNanoUsd < 0) {
    throw new Error("Invalid Surprise Me reservation increase.");
  }
  return db.transaction(async (tx) => {
    const [current] = await tx
      .select()
      .from(cafeRestaurantSurpriseMeReservationsTable)
      .where(
        and(
          eq(cafeRestaurantSurpriseMeReservationsTable.id, reservation.id),
          eq(cafeRestaurantSurpriseMeReservationsTable.profileId, reservation.profileId),
          eq(cafeRestaurantSurpriseMeReservationsTable.status, "PENDING"),
        ),
      )
      .for("update");
    if (!current) throw new Error("Surprise Me reservation is not pending.");
    const nextAmount = current.reservedNanoUsd + additionalNanoUsd;
    if (nextAmount > SURPRISE_ME_AI_LIMITS.requestNanoUsd) {
      throw new CafeSurpriseMeQuotaError(
        "This recommendation reached its per-request AI spending limit.",
      );
    }
    const tenant = await ensureScopeRow(tx, {
      scopeKey: current.tenantScopeKey,
      scope: "TENANT",
      profileId: current.profileId,
      periodDay: current.periodDay,
    });
    const platform = await ensureScopeRow(tx, {
      scopeKey: current.platformScopeKey,
      scope: "PLATFORM",
      profileId: null,
      periodDay: current.periodDay,
    });
    if (
      tenant.usedNanoUsd + tenant.reservedNanoUsd + additionalNanoUsd >
        TENANT_DAILY_NANO_USD ||
      platform.usedNanoUsd + platform.reservedNanoUsd + additionalNanoUsd >
        PLATFORM_DAILY_NANO_USD
    ) {
      throw new CafeSurpriseMeQuotaError(
        "Today's Surprise Me AI spending limit has been reached.",
      );
    }
    await tx
      .update(cafeRestaurantSurpriseMeUsagePeriodsTable)
      .set({
        reservedNanoUsd: sql`${cafeRestaurantSurpriseMeUsagePeriodsTable.reservedNanoUsd} + ${additionalNanoUsd}`,
        updatedAt: new Date(),
      })
      .where(eq(cafeRestaurantSurpriseMeUsagePeriodsTable.scopeKey, current.tenantScopeKey));
    await tx
      .update(cafeRestaurantSurpriseMeUsagePeriodsTable)
      .set({
        reservedNanoUsd: sql`${cafeRestaurantSurpriseMeUsagePeriodsTable.reservedNanoUsd} + ${additionalNanoUsd}`,
        updatedAt: new Date(),
      })
      .where(eq(cafeRestaurantSurpriseMeUsagePeriodsTable.scopeKey, current.platformScopeKey));
    await tx
      .update(cafeRestaurantSurpriseMeReservationsTable)
      .set({
        reservedNanoUsd: nextAmount,
        updatedAt: new Date(),
      })
      .where(eq(cafeRestaurantSurpriseMeReservationsTable.id, current.id));
    return { ...reservation, reservedNanoUsd: nextAmount };
  });
}

export async function settleSurpriseMeReservation(
  reservationId: string,
  {
    actualNanoUsd,
    modelsUsed,
    inputTokens,
    outputTokens,
    latencyMs,
    failureCode = null,
    uncertain = false,
  }: {
    actualNanoUsd: number;
    modelsUsed: string[];
    inputTokens: number;
    outputTokens: number;
    latencyMs: number | null;
    failureCode?: string | null;
    uncertain?: boolean;
  },
): Promise<void> {
  if (!Number.isSafeInteger(actualNanoUsd) || actualNanoUsd < 0) {
    throw new Error("Invalid Surprise Me usage settlement.");
  }
  await db.transaction(async (tx) => {
    const [reservation] = await tx
      .select()
      .from(cafeRestaurantSurpriseMeReservationsTable)
      .where(eq(cafeRestaurantSurpriseMeReservationsTable.id, reservationId))
      .for("update");
    if (!reservation || reservation.status !== "PENDING") return;
    const tenant = await ensureScopeRow(tx, {
      scopeKey: reservation.tenantScopeKey,
      scope: "TENANT",
      profileId: reservation.profileId,
      periodDay: reservation.periodDay,
    });
    const platform = await ensureScopeRow(tx, {
      scopeKey: reservation.platformScopeKey,
      scope: "PLATFORM",
      profileId: null,
      periodDay: reservation.periodDay,
    });
    const charged = Math.max(actualNanoUsd, 0);
    const retainedReservation = uncertain
      ? Math.max(0, reservation.reservedNanoUsd - charged)
      : 0;
    const releasedReservation = reservation.reservedNanoUsd - retainedReservation;
    const isOverRequestCap = charged > SURPRISE_ME_AI_LIMITS.requestNanoUsd;
    const status = uncertain
      ? "UNCERTAIN"
      : failureCode || isOverRequestCap
        ? "FAILED"
        : "SUCCEEDED";
    const nextFailure = isOverRequestCap
      ? "AI_COST_EXCEEDED_REQUEST_CAP"
      : failureCode;
    const expiresAt = uncertain
      ? new Date(Date.now() + 24 * 60 * 60_000)
      : reservation.expiresAt;

    await tx
      .update(cafeRestaurantSurpriseMeUsagePeriodsTable)
      .set({
        reservedNanoUsd: sql`${cafeRestaurantSurpriseMeUsagePeriodsTable.reservedNanoUsd} - ${releasedReservation}`,
        usedNanoUsd: sql`${cafeRestaurantSurpriseMeUsagePeriodsTable.usedNanoUsd} + ${charged}`,
        updatedAt: new Date(),
      })
      .where(eq(cafeRestaurantSurpriseMeUsagePeriodsTable.scopeKey, reservation.tenantScopeKey));
    await tx
      .update(cafeRestaurantSurpriseMeUsagePeriodsTable)
      .set({
        reservedNanoUsd: sql`${cafeRestaurantSurpriseMeUsagePeriodsTable.reservedNanoUsd} - ${releasedReservation}`,
        usedNanoUsd: sql`${cafeRestaurantSurpriseMeUsagePeriodsTable.usedNanoUsd} + ${charged}`,
        updatedAt: new Date(),
      })
      .where(eq(cafeRestaurantSurpriseMeUsagePeriodsTable.scopeKey, reservation.platformScopeKey));
    await tx
      .update(cafeRestaurantSurpriseMeReservationsTable)
      .set({
        status,
        actualNanoUsd: charged,
        modelsUsed: [...new Set(modelsUsed)].slice(0, 2),
        inputTokens: Math.min(2_000_000, Math.max(0, inputTokens)),
        outputTokens: Math.min(2_000_000, Math.max(0, outputTokens)),
        latencyMs:
          latencyMs === null
            ? null
            : Math.min(60_000, Math.max(0, Math.round(latencyMs))),
        failureCode: nextFailure,
        expiresAt,
        updatedAt: new Date(),
      })
      .where(eq(cafeRestaurantSurpriseMeReservationsTable.id, reservation.id));
  });
}

export async function getCafeSurpriseMeUsageSummary(
  profileId: string,
): Promise<{
  requestsToday: number;
  fallbackCountToday: number;
  remainingRequestsToday: number;
}> {
  const periodDay = utcDay();
  const scopeKey = tenantKey(profileId, periodDay);
  const [period] = await db
    .select()
    .from(cafeRestaurantSurpriseMeUsagePeriodsTable)
    .where(eq(cafeRestaurantSurpriseMeUsagePeriodsTable.scopeKey, scopeKey))
    .limit(1);
  const fallbackRows = await db
    .select({ value: count() })
    .from(cafeRestaurantSurpriseMeReservationsTable)
    .where(
      and(
        eq(cafeRestaurantSurpriseMeReservationsTable.profileId, profileId),
        eq(cafeRestaurantSurpriseMeReservationsTable.periodDay, periodDay),
        gt(
          sql<number>`array_position(${cafeRestaurantSurpriseMeReservationsTable.modelsUsed}, ${SURPRISE_ME_MODELS.fallback.id})`,
          0,
        ),
      ),
    );
  const requestsToday = period?.recommendationCount ?? 0;
  return {
    requestsToday,
    fallbackCountToday: fallbackRows[0]?.value ?? 0,
    remainingRequestsToday: Math.max(
      0,
      DAY_REQUEST_LIMIT - requestsToday,
    ),
  };
}
