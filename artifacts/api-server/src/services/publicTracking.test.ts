import { after, test } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { and, count, eq } from "drizzle-orm";
import {
  businessesTable,
  campaignsTable,
  db,
  organizationsTable,
  pool,
  publicTrafficDiagnosticsTable,
  qrScanDedupeFingerprintsTable,
  redirectLinksTable,
  scanEventsTable,
} from "@workspace/db";
import {
  logScanEvent,
  QR_SCAN_DEDUPE_WINDOW_MS,
  type RequestMeta,
} from "./scanEventService";

after(async () => {
  await pool.end();
});

test("QR analytics deduplicate by link for ten minutes and isolate automated traffic", async () => {
  const runId = randomUUID().replaceAll("-", "").slice(0, 12);
  let organizationId: string | undefined;

  try {
    const [organization] = await db
      .insert(organizationsTable)
      .values({
        name: `Public Tracking Test ${runId}`,
        slug: `public-tracking-${runId}`,
        status: "ACTIVE",
      })
      .returning();
    organizationId = organization.id;
    const orgId = organization.id;
    const [business] = await db
      .insert(businessesTable)
      .values({
        organizationId,
        name: "Public Tracking Test Business",
        category: "Retail",
        slug: `public-tracking-business-${runId}`,
        status: "ACTIVE",
      })
      .returning();
    const [campaign] = await db
      .insert(campaignsTable)
      .values({
        businessId: business.id,
        name: "Public Tracking Test Campaign",
        slug: `public-tracking-campaign-${runId}`,
        status: "ACTIVE",
      })
      .returning();
    const [link] = await db
      .insert(redirectLinksTable)
      .values({
        code: `dedupe${runId}`,
        sourceType: "QR",
        campaignId: campaign.id,
      })
      .returning();

    const ip = "203.0.113.47";
    const firstAt = new Date();
    const logQrScan = (now: Date, meta: RequestMeta = {
      userAgent: "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 Chrome/130.0 Safari/537.36",
      clientIp: ip,
      referrer: "https://example.invalid/somewhere",
      country: null,
      region: null,
      city: null,
      isPrefetch: false,
    }) =>
      logScanEvent({
        eventType: "QR_SCAN",
        organizationId: orgId,
        businessId: business.id,
        businessName: business.name,
        campaignId: campaign.id,
        campaignName: campaign.name,
        redirectLinkId: link.id,
        redirectSuccess: true,
        meta,
        now,
      });

    await logQrScan(firstAt);
    await logQrScan(new Date(firstAt.getTime() + QR_SCAN_DEDUPE_WINDOW_MS - 1_000));
    await logQrScan(new Date(firstAt.getTime() + QR_SCAN_DEDUPE_WINDOW_MS + 1_000));

    const [humanScanCount] = await db
      .select({ value: count() })
      .from(scanEventsTable)
      .where(
        and(
          eq(scanEventsTable.campaignId, campaign.id),
          eq(scanEventsTable.eventType, "QR_SCAN"),
        ),
      );
    assert.equal(humanScanCount.value, 2);

    const rolloverStart = new Date(
      Date.UTC(
        firstAt.getUTCFullYear(),
        firstAt.getUTCMonth(),
        firstAt.getUTCDate() + 1,
        23,
        57,
      ),
    );
    const rolloverMeta = {
      userAgent: "Mozilla/5.0 Chrome/130.0",
      clientIp: "203.0.113.48",
      referrer: null,
      country: null,
      region: null,
      city: null,
      isPrefetch: false,
    };
    await logQrScan(rolloverStart, rolloverMeta);
    await logQrScan(
      new Date(rolloverStart.getTime() + 5 * 60 * 1000),
      rolloverMeta,
    );

    await logQrScan(new Date(), {
      userAgent: "Slackbot-LinkExpanding 1.0",
      clientIp: "198.51.100.194",
      referrer: "https://private.example.invalid/secret-path",
      country: null,
      region: null,
      city: null,
      isPrefetch: false,
    });
    await logQrScan(new Date(), {
      userAgent: "Mozilla/5.0 Chrome/130.0",
      clientIp: "198.51.100.195",
      referrer: "https://private.example.invalid/prefetch-path",
      country: null,
      region: null,
      city: null,
      isPrefetch: true,
    });

    const [finalScanCount] = await db
      .select({ value: count() })
      .from(scanEventsTable)
      .where(
        and(
          eq(scanEventsTable.campaignId, campaign.id),
          eq(scanEventsTable.eventType, "QR_SCAN"),
        ),
      );
    assert.equal(finalScanCount.value, 3);

    const diagnostics = await db
      .select()
      .from(publicTrafficDiagnosticsTable)
      .where(eq(publicTrafficDiagnosticsTable.redirectLinkId, link.id));
    assert.equal(diagnostics.length, 2);
    assert.deepEqual(
      new Set(diagnostics.map((entry) => entry.reason)),
      new Set(["AUTOMATED_USER_AGENT", "PREFETCH_OR_LINK_PREVIEW"]),
    );
    const diagnosticText = JSON.stringify(diagnostics);
    assert.equal(diagnosticText.includes(ip), false);
    assert.equal(diagnosticText.includes("Slackbot-LinkExpanding"), false);
    assert.equal(diagnosticText.includes("private.example.invalid"), false);

    const fingerprintRows = await db
      .select()
      .from(scanEventsTable)
      .where(
        and(
          eq(scanEventsTable.campaignId, campaign.id),
          eq(scanEventsTable.eventType, "QR_SCAN"),
        ),
      );
    assert.equal(JSON.stringify(fingerprintRows).includes(ip), false);
    assert.equal(JSON.stringify(fingerprintRows).includes(link.code), false);
    const fingerprints = await db
      .select({ fingerprint: qrScanDedupeFingerprintsTable.fingerprint })
      .from(qrScanDedupeFingerprintsTable);
    assert.ok(fingerprints.length > 0);
    assert.ok(
      fingerprints.every((entry) => /^[a-f0-9]{64}$/.test(entry.fingerprint)),
    );
  } finally {
    if (organizationId) {
      await db
        .delete(organizationsTable)
        .where(eq(organizationsTable.id, organizationId));
    }
  }
});