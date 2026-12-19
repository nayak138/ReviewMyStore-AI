import { and, eq, gte, sql } from "drizzle-orm";
import {
  db,
  publicReviewUsageAccountsTable,
  publicReviewUsagePeriodsTable,
  publicReviewUsageReservationsTable,
  type PublicReviewUsageReservationStatus,
} from "@workspace/db";

type UsageTransaction = Parameters<Parameters<typeof db.transaction>[0]>[0];

export const PUBLIC_REVIEW_MONTHLY_LIMIT = 600;

export class PublicReviewUsageLimitError extends Error {
  readonly status = 429;
  readonly code = "BUSINESS_USAGE_LIMIT_REACHED";

  constructor(
    readonly limit: number,
    readonly used: number,
    readonly requested: number,
    readonly periodEnd: Date,
  ) {
    super(
      `AI review generation limit reached for this Cafe or Business. The allowance resets on ${periodEnd.toISOString()}.`,
    );
    this.name = "PublicReviewUsageLimitError";
  }
}

function monthlyPeriod(now: Date) {
  const start = new Date(now);
  start.setUTCDate(1);
  start.setUTCHours(0, 0, 0, 0);
  const end = new Date(start);
  end.setUTCMonth(end.getUTCMonth() + 1);
  return { start, end };
}

async function ensurePeriod(
  tx: UsageTransaction,
  input: { usageAccountId: string; organizationId: string; now: Date },
) {
  const [account] = await tx.select({ id: publicReviewUsageAccountsTable.id })
    .from(publicReviewUsageAccountsTable).where(and(
      eq(publicReviewUsageAccountsTable.id, input.usageAccountId),
      eq(publicReviewUsageAccountsTable.organizationId, input.organizationId),
    )).for("key share");
  if (!account) throw new Error("Review account unavailable in this organization.");
  const { start, end } = monthlyPeriod(input.now);
  await tx.insert(publicReviewUsagePeriodsTable).values({
    usageAccountId: input.usageAccountId,
    organizationId: input.organizationId,
    periodStart: start,
    periodEnd: end,
    limit: PUBLIC_REVIEW_MONTHLY_LIMIT,
  }).onConflictDoNothing({
    target: [
      publicReviewUsagePeriodsTable.usageAccountId,
      publicReviewUsagePeriodsTable.periodStart,
    ],
  });
  const [period] = await tx.select().from(publicReviewUsagePeriodsTable).where(
    and(
      eq(publicReviewUsagePeriodsTable.usageAccountId, input.usageAccountId),
      eq(publicReviewUsagePeriodsTable.organizationId, input.organizationId),
      eq(publicReviewUsagePeriodsTable.periodStart, start),
    ),
  ).for("update").limit(1);
  if (!period) throw new Error("Public review usage period could not be loaded.");
  return period;
}

export async function reservePublicReviewUsageInTransaction(
  tx: UsageTransaction,
  input: {
    id: string;
    usageAccountId: string;
    organizationId: string;
    now?: Date;
    allowMonthlyOverage: boolean;
  },
) {
  const period = await ensurePeriod(tx, {
    usageAccountId: input.usageAccountId,
    organizationId: input.organizationId,
    now: input.now ?? new Date(),
  });
  const [updated] = await tx.update(publicReviewUsagePeriodsTable).set({
    reserved: sql`${publicReviewUsagePeriodsTable.reserved} + 1`,
    updatedAt: new Date(),
  }).where(and(
    eq(publicReviewUsagePeriodsTable.id, period.id),
    input.allowMonthlyOverage
      ? undefined
      : sql`${publicReviewUsagePeriodsTable.used} + ${publicReviewUsagePeriodsTable.reserved} + 1 <= ${publicReviewUsagePeriodsTable.limit}`,
  )).returning();

  if (!updated) {
    throw new PublicReviewUsageLimitError(
      period.limit,
      period.used + period.reserved,
      1,
      period.periodEnd,
    );
  }
  const [reservation] = await tx.insert(publicReviewUsageReservationsTable).values({
    id: input.id,
    usageAccountId: input.usageAccountId,
    organizationId: input.organizationId,
    periodStart: period.periodStart,
    amount: 1,
    status: "PENDING",
  }).returning({ id: publicReviewUsageReservationsTable.id });
  if (!reservation) throw new Error("Could not reserve public review usage.");
  return reservation.id;
}

export async function settlePublicReviewUsageInTransaction(
  tx: UsageTransaction,
  reservationId: string,
  finalStatus: Exclude<PublicReviewUsageReservationStatus, "PENDING">,
) {
  const [reservation] = await tx.select().from(publicReviewUsageReservationsTable)
    .where(and(
      eq(publicReviewUsageReservationsTable.id, reservationId),
      eq(publicReviewUsageReservationsTable.status, "PENDING"),
    )).for("update").limit(1);
  if (!reservation) return false;

  const [period] = await tx.select().from(publicReviewUsagePeriodsTable).where(and(
    eq(publicReviewUsagePeriodsTable.usageAccountId, reservation.usageAccountId),
    eq(publicReviewUsagePeriodsTable.periodStart, reservation.periodStart),
    eq(publicReviewUsagePeriodsTable.organizationId, reservation.organizationId),
  )).for("update").limit(1);
  if (!period) throw new Error("Public review usage period for reservation no longer exists.");

  const [settledPeriod] = await tx.update(publicReviewUsagePeriodsTable).set({
    used: finalStatus === "SUCCEEDED"
      ? sql`${publicReviewUsagePeriodsTable.used} + ${reservation.amount}`
      : undefined,
    reserved: sql`${publicReviewUsagePeriodsTable.reserved} - ${reservation.amount}`,
    updatedAt: new Date(),
  }).where(and(
    eq(publicReviewUsagePeriodsTable.id, period.id),
    gte(publicReviewUsagePeriodsTable.reserved, reservation.amount),
  )).returning({ id: publicReviewUsagePeriodsTable.id });
  if (!settledPeriod) {
    throw new Error("Public review reservation exceeds its period's reserved amount.");
  }

  const [updated] = await tx.update(publicReviewUsageReservationsTable).set({
    status: finalStatus,
    updatedAt: new Date(),
  }).where(and(
    eq(publicReviewUsageReservationsTable.id, reservationId),
    eq(publicReviewUsageReservationsTable.status, "PENDING"),
  )).returning({ id: publicReviewUsageReservationsTable.id });
  return Boolean(updated);
}
