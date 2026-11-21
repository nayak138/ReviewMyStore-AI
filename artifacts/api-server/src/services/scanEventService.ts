import type { Request } from "express";
import {
  createHash,
  createHmac,
  randomBytes,
} from "node:crypto";
import { and, eq, gt, inArray, isNull, lte, lt, sql } from "drizzle-orm";
import { UAParser } from "ua-parser-js";
import {
  db,
  googleRedirectTrackingTokensTable,
  publicTrafficDiagnosticsTable,
  qrScanDedupeFingerprintsTable,
  scanEventsTable,
  type ScanEvent,
} from "@workspace/db";
import { logger } from "../lib/logger";

export const GOOGLE_REDIRECT_TOKEN_LIFETIME_MS = 30 * 60 * 1000;
export const QR_SCAN_DEDUPE_WINDOW_MS = 10 * 60 * 1000;
const TOKEN_ACTION = "GOOGLE_REDIRECT";
const TOKEN_CLEANUP_BATCH_SIZE = 100;
const FINGERPRINT_CLEANUP_BATCH_SIZE = 200;

export interface RequestMeta {
  userAgent: string | null;
  clientIp?: string | null;
  referrer: string | null;
  country: string | null;
  region: string | null;
  city: string | null;
  /** Derived from standard prefetch/link-preview headers; never stored verbatim. */
  isPrefetch?: boolean;
}

function headerValue(req: Request, name: string): string | null {
  const raw = req.headers[name];
  if (!raw) return null;
  const value = Array.isArray(raw) ? raw[0] : raw;
  return value?.trim() ? value.trim() : null;
}

function bounded(value: string | null, maxLength: number): string | null {
  return value ? value.slice(0, maxLength) : null;
}

function indicatesPrefetch(req: Request): boolean {
  const hints = [
    headerValue(req, "purpose"),
    headerValue(req, "sec-purpose"),
    headerValue(req, "x-moz"),
    headerValue(req, "x-purpose"),
  ];
  return hints.some((hint) =>
    Boolean(hint && /(^|[,\s;])(prefetch|prerender|preview)(?=$|[,\s;])/i.test(hint)),
  );
}

/** Best-effort geo from common reverse-proxy/CDN headers. Null in local dev
 * (no proxy adds them) — analytics rows simply have unknown location. */
export function requestMeta(req: Request, referrer?: string | null): RequestMeta {
  return {
    // User agents are only parsed for untrusted telemetry and bot classification.
    userAgent: bounded(headerValue(req, "user-agent"), 512),
    clientIp: req.ip ?? req.socket.remoteAddress ?? null,
    referrer: bounded(referrer ?? headerValue(req, "referer"), 500),
    country: bounded(
      headerValue(req, "x-replit-user-country") ??
      headerValue(req, "cf-ipcountry") ??
      headerValue(req, "x-vercel-ip-country") ??
      headerValue(req, "x-country-code"),
      80,
    ),
    region: bounded(
      headerValue(req, "x-replit-user-region") ??
      headerValue(req, "cf-region") ??
      headerValue(req, "x-vercel-ip-country-region"),
      120,
    ),
    city: bounded(
      headerValue(req, "x-replit-user-city") ??
      headerValue(req, "cf-ipcity") ??
      headerValue(req, "x-vercel-ip-city"),
      120,
    ),
    isPrefetch: indicatesPrefetch(req),
  };
}

export interface LogScanEventInput {
  eventType: ScanEvent["eventType"];
  organizationId: string;
  businessId: string | null;
  businessName: string | null;
  campaignId: string | null;
  campaignName: string | null;
  redirectLinkId?: string | null;
  redirectSuccess: boolean;
  meta: RequestMeta;
  /** Injectable clock for deterministic deduplication tests. */
  now?: Date;
}

const AUTOMATED_USER_AGENT =
  /bot|crawler|spider|headless|curl|wget|python-requests|scrapy|facebookexternalhit|facebot|slackbot|discordbot|telegrambot|linkedinbot|twitterbot|preview|uptime|monitor/i;

export function isLikelyAutomatedUserAgent(userAgent: string | null): boolean {
  return Boolean(userAgent && AUTOMATED_USER_AGENT.test(userAgent));
}

export function publicTrafficDiagnosticReason(
  meta: Pick<RequestMeta, "userAgent" | "isPrefetch">,
): "AUTOMATED_USER_AGENT" | "PREFETCH_OR_LINK_PREVIEW" | null {
  if (isLikelyAutomatedUserAgent(meta.userAgent)) {
    return "AUTOMATED_USER_AGENT";
  }
  if (meta.isPrefetch) return "PREFETCH_OR_LINK_PREVIEW";
  return null;
}

export interface PublicTrafficDiagnosticInput {
  redirectLinkId?: string | null;
  eventType: "QR_SCAN" | "GOOGLE_REDIRECT";
  reason: "AUTOMATED_USER_AGENT" | "PREFETCH_OR_LINK_PREVIEW";
}

function diagnosticValues(input: PublicTrafficDiagnosticInput) {
  return {
    redirectLinkId: input.redirectLinkId ?? null,
    eventType: input.eventType,
    reason: input.reason,
  };
}

function scanEventValues(input: LogScanEventInput) {
  const parsed = input.meta.userAgent ? UAParser(input.meta.userAgent) : null;
  return {
    eventType: input.eventType,
    organizationId: input.organizationId,
    businessId: input.businessId,
    businessName: input.businessName,
    campaignId: input.campaignId,
    campaignName: input.campaignName,
    redirectLinkId: input.redirectLinkId ?? null,
    // ua-parser reports no device.type for desktop browsers.
    deviceType: parsed?.device.type ?? (parsed ? "desktop" : null),
    browser: parsed?.browser.name ?? null,
    os: parsed?.os.name ?? null,
    country: input.meta.country,
    region: input.meta.region,
    city: input.meta.city,
    referrer: input.meta.referrer,
    redirectSuccess: input.redirectSuccess,
  };
}

function qrScanFingerprintForDay(
  redirectLinkId: string,
  clientIp: string,
  day: string,
): string {
  const secret = process.env.SESSION_SECRET?.trim();
  if (!secret) {
    throw new Error("SESSION_SECRET is required for privacy-safe QR deduplication.");
  }

  // Rotate the HMAC key daily. The user IP is used only as transient input and
  // is never written to an event, diagnostic, or fingerprint table.
  const rotatingKey = createHmac("sha256", secret)
    .update(`qr-scan-dedupe-v1:${day}`)
    .digest();
  return createHmac("sha256", rotatingKey)
    .update(`${redirectLinkId}\u001f${clientIp}`)
    .digest("hex");
}

function qrScanFingerprintCandidates(
  redirectLinkId: string,
  clientIp: string,
  now: Date,
): { current: string; candidates: string[]; lockKey: string } {
  const secret = process.env.SESSION_SECRET?.trim();
  if (!secret) {
    throw new Error("SESSION_SECRET is required for privacy-safe QR deduplication.");
  }
  const today = now.toISOString().slice(0, 10);
  const previousDay = new Date(now.getTime() - 24 * 60 * 60 * 1000)
    .toISOString()
    .slice(0, 10);
  const current = qrScanFingerprintForDay(redirectLinkId, clientIp, today);
  const previous = qrScanFingerprintForDay(
    redirectLinkId,
    clientIp,
    previousDay,
  );
  // The keyed lock fingerprint is transient and stable across daily rotation,
  // allowing concurrent scans at midnight to share the same short DB lock.
  const lockKey = createHmac("sha256", secret)
    .update(`qr-scan-dedupe-lock-v1:${redirectLinkId}\u001f${clientIp}`)
    .digest("hex");
  return { current, candidates: [current, previous], lockKey };
}

async function pruneExpiredQrFingerprints(
  tx: {
    execute: (query: ReturnType<typeof sql>) => Promise<unknown>;
  },
  now: Date,
): Promise<void> {
  await tx.execute(sql`
    WITH expired AS (
      SELECT ${qrScanDedupeFingerprintsTable.fingerprint}
      FROM ${qrScanDedupeFingerprintsTable}
      WHERE ${qrScanDedupeFingerprintsTable.expiresAt} <= ${now}
      ORDER BY ${qrScanDedupeFingerprintsTable.expiresAt}
      LIMIT ${FINGERPRINT_CLEANUP_BATCH_SIZE}
      FOR UPDATE SKIP LOCKED
    )
    DELETE FROM ${qrScanDedupeFingerprintsTable}
    USING expired
    WHERE ${qrScanDedupeFingerprintsTable.fingerprint} = expired.fingerprint
  `);
}

async function logQrScanEvent(input: LogScanEventInput): Promise<void> {
  const now = input.now ?? new Date();
  const fingerprintData =
    input.redirectLinkId && input.meta.clientIp
      ? qrScanFingerprintCandidates(
          input.redirectLinkId,
          input.meta.clientIp,
          now,
        )
      : null;

  await db.transaction(async (tx) => {
    if (fingerprintData) {
      await tx.execute(sql`
        SELECT pg_advisory_xact_lock(hashtext(${fingerprintData.lockKey}), 0)
      `);
      const [recentFingerprint] = await tx
        .select({ fingerprint: qrScanDedupeFingerprintsTable.fingerprint })
        .from(qrScanDedupeFingerprintsTable)
        .where(
          and(
            inArray(
              qrScanDedupeFingerprintsTable.fingerprint,
              fingerprintData.candidates,
            ),
            gt(qrScanDedupeFingerprintsTable.expiresAt, now),
          ),
        )
        .limit(1);
      if (recentFingerprint) return;

      const [claim] = await tx
        .insert(qrScanDedupeFingerprintsTable)
        .values({
          fingerprint: fingerprintData.current,
          expiresAt: new Date(now.getTime() + QR_SCAN_DEDUPE_WINDOW_MS),
        })
        .onConflictDoUpdate({
          target: qrScanDedupeFingerprintsTable.fingerprint,
          set: {
            expiresAt: new Date(now.getTime() + QR_SCAN_DEDUPE_WINDOW_MS),
          },
          setWhere: lte(qrScanDedupeFingerprintsTable.expiresAt, now),
        })
        .returning({ fingerprint: qrScanDedupeFingerprintsTable.fingerprint });

      // No returned row means another scan claimed this link/IP during the
      // active 10-minute window.
      if (!claim) return;
    }

    await tx.insert(scanEventsTable).values(scanEventValues(input));
    await pruneExpiredQrFingerprints(tx, now);
  });
}

export async function logScanEvent(input: LogScanEventInput): Promise<void> {
  // Keep this narrower than general public-endpoint bot mitigation: only QR
  // scan and Google click-through analytics are in scope.
  const diagnosticReason =
    input.eventType === "QR_SCAN" || input.eventType === "GOOGLE_REDIRECT"
      ? publicTrafficDiagnosticReason(input.meta)
      : null;
  if (diagnosticReason) {
    // Deliberately persist only event category, reason, redirect-link scope,
    // and timestamp. Never include IP, user-agent, referrer, or token.
    await db.insert(publicTrafficDiagnosticsTable).values(diagnosticValues({
      redirectLinkId: input.redirectLinkId,
      eventType:
        input.eventType === "GOOGLE_REDIRECT"
          ? "GOOGLE_REDIRECT"
          : "QR_SCAN",
      reason: diagnosticReason,
    }));
    return;
  }

  if (input.eventType === "QR_SCAN") {
    await logQrScanEvent(input);
    return;
  }

  const shouldDedupe = input.eventType !== "REVIEW_GENERATED" && input.meta.clientIp;
  const minuteBucket = Math.floor(Date.now() / 60_000);
  const dedupeKey = shouldDedupe
    ? createHash("sha256")
        .update(
          [
            input.eventType,
            input.organizationId,
            input.businessId ?? "",
            input.campaignId ?? "",
            input.redirectLinkId ?? "",
            input.meta.clientIp,
            input.meta.userAgent ?? "",
            minuteBucket,
          ].join("\u001f"),
        )
        .digest("hex")
    : null;

  await db.insert(scanEventsTable).values({
    ...scanEventValues(input),
    dedupeKey,
  }).onConflictDoNothing();
}

/** Issue an opaque, QR-scoped, single-use Google tracking token. */
export async function issueGoogleRedirectTrackingToken(input: {
  redirectLinkId: string;
  campaignId: string;
  now?: Date;
}): Promise<string> {
  const now = input.now ?? new Date();
  const token = randomBytes(32).toString("base64url");
  await db.insert(googleRedirectTrackingTokensTable).values({
    tokenHash: createHash("sha256").update(token).digest("hex"),
    redirectLinkId: input.redirectLinkId,
    campaignId: input.campaignId,
    action: TOKEN_ACTION,
    expiresAt: new Date(now.getTime() + GOOGLE_REDIRECT_TOKEN_LIFETIME_MS),
  });

  try {
    await db.execute(sql`
      WITH expired AS (
        SELECT ${googleRedirectTrackingTokensTable.tokenHash}
        FROM ${googleRedirectTrackingTokensTable}
        WHERE ${googleRedirectTrackingTokensTable.expiresAt} <= ${now}
        ORDER BY ${googleRedirectTrackingTokensTable.expiresAt}
        LIMIT ${TOKEN_CLEANUP_BATCH_SIZE}
        FOR UPDATE SKIP LOCKED
      )
      DELETE FROM ${googleRedirectTrackingTokensTable}
      USING expired
      WHERE ${googleRedirectTrackingTokensTable.tokenHash} = expired.token_hash
    `);
  } catch (error) {
    // Cleanup is opportunistic; token issuance itself has already succeeded.
    logger.warn({ err: error }, "Could not prune expired public tracking tokens");
  }

  return token;
}

/**
 * Consume a token and, in the same database transaction, either write one
 * customer event or a privacy-safe automated-traffic diagnostic.
 */
export async function consumeGoogleRedirectTrackingToken(input: {
  token: string | null;
  campaignId: string;
  organizationId: string;
  businessId: string;
  businessName: string;
  campaignName: string;
  meta: RequestMeta;
  now?: Date;
}): Promise<boolean> {
  if (
    !input.token ||
    input.token.length > 128 ||
    !/^[A-Za-z0-9_-]{40,128}$/.test(input.token)
  ) {
    return false;
  }

  const now = input.now ?? new Date();
  const tokenHash = createHash("sha256").update(input.token).digest("hex");
  const diagnosticReason = publicTrafficDiagnosticReason(input.meta);

  return db.transaction(async (tx) => {
    const [tokenRow] = await tx
      .update(googleRedirectTrackingTokensTable)
      .set({ consumedAt: now })
      .where(
        and(
          eq(googleRedirectTrackingTokensTable.tokenHash, tokenHash),
          eq(googleRedirectTrackingTokensTable.campaignId, input.campaignId),
          eq(googleRedirectTrackingTokensTable.action, TOKEN_ACTION),
          gt(googleRedirectTrackingTokensTable.expiresAt, now),
          isNull(googleRedirectTrackingTokensTable.consumedAt),
        ),
      )
      .returning({
        redirectLinkId: googleRedirectTrackingTokensTable.redirectLinkId,
      });

    if (!tokenRow) return false;

    if (diagnosticReason) {
      await tx.insert(publicTrafficDiagnosticsTable).values(diagnosticValues({
        redirectLinkId: tokenRow.redirectLinkId,
        eventType: "GOOGLE_REDIRECT",
        reason: diagnosticReason,
      }));
      return true;
    }

    await tx.insert(scanEventsTable).values({
      eventType: "GOOGLE_REDIRECT",
      organizationId: input.organizationId,
      businessId: input.businessId,
      businessName: input.businessName,
      campaignId: input.campaignId,
      campaignName: input.campaignName,
      redirectLinkId: tokenRow.redirectLinkId,
      deviceType: null,
      browser: null,
      os: null,
      country: input.meta.country,
      region: input.meta.region,
      city: input.meta.city,
      // Referrer is not needed for click-through analytics.
      referrer: null,
      redirectSuccess: true,
      dedupeKey: null,
    });
    return true;
  });
}
