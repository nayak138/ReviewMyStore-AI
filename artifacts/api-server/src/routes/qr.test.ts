import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, before, test } from "node:test";
import express, {
  type NextFunction,
  type Request,
  type Response,
} from "express";
import type { Server } from "node:http";
import { eq } from "drizzle-orm";
import {
  businessesTable,
  campaignsTable,
  db,
  organizationsTable,
  pool,
  redirectLinksTable,
  usersTable,
} from "@workspace/db";
import { generateQrAsset, type QrFormat } from "../services/qrService";

const CANONICAL_ORIGIN = "https://5-star.ai";
const runId = randomUUID().replaceAll("-", "").slice(0, 10);
const clerkOwnerId = `user_qr_origin_${runId}`;
const code = `qr${runId}`;
const originalPublicAppOrigin = process.env.PUBLIC_APP_ORIGIN;

let server: Server;
let base: string;
let organizationId: string;
let campaignId: string;

before(async () => {
  process.env.PUBLIC_APP_ORIGIN = CANONICAL_ORIGIN;

  const [organization] = await db
    .insert(organizationsTable)
    .values({ name: `QR Origin ${runId}`, slug: `qr-origin-${runId}` })
    .returning();
  organizationId = organization.id;

  await db.insert(usersTable).values({
    organizationId,
    clerkUserId: clerkOwnerId,
    name: "QR Origin Test Owner",
    email: `qr-origin-${runId}@example.com`,
    role: "OWNER",
    status: "ACTIVE",
  });

  const [business] = await db
    .insert(businessesTable)
    .values({
      organizationId,
      name: "QR Origin Test Store",
      category: "Retail",
      slug: `qr-origin-store-${runId}`,
      status: "ACTIVE",
    })
    .returning();
  const [campaign] = await db
    .insert(campaignsTable)
    .values({
      businessId: business.id,
      name: "QR Origin Test Campaign",
      slug: `qr-origin-campaign-${runId}`,
      status: "ACTIVE",
    })
    .returning();
  campaignId = campaign.id;

  await db.insert(redirectLinksTable).values({
    code,
    sourceType: "QR",
    campaignId,
    active: true,
  });

  const { default: router } = await import("./qr.ts");
  const app = express();
  const clerkAuthBrand = Symbol.for("@clerk/express.auth");
  app.use((req, _res, next) => {
    const testUser = req.headers["x-test-clerk-user"];
    const authFn = () => ({
      userId: typeof testUser === "string" && testUser ? testUser : null,
      tokenType: "session_token",
    });
    (req as unknown as Record<string, unknown>).auth = Object.assign(authFn, {
      [clerkAuthBrand]: true,
    });
    (req as unknown as Record<string, unknown>).log = {
      info() {},
      warn() {},
      error() {},
    };
    next();
  });
  app.use(express.json());
  app.use("/", router);
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  app.use((err: unknown, _req: Request, res: Response, _next: NextFunction) => {
    res.status(500).json({ success: false, code: "INTERNAL_ERROR" });
  });
  await new Promise<void>((resolve) => {
    server = app.listen(0, () => resolve());
  });
  const addr = server.address();
  if (typeof addr === "object" && addr) base = `http://127.0.0.1:${addr.port}`;
});

after(async () => {
  server?.close();
  if (organizationId) {
    await db
      .delete(organizationsTable)
      .where(eq(organizationsTable.id, organizationId));
  }
  if (originalPublicAppOrigin === undefined) {
    delete process.env.PUBLIC_APP_ORIGIN;
  } else {
    process.env.PUBLIC_APP_ORIGIN = originalPublicAppOrigin;
  }
  await pool.end();
});

function normalizePdfMetadata(body: Buffer): Buffer {
  return Buffer.from(
    body
      .toString("latin1")
      .replace(/\(D:\d{14}(?:Z|[+-]\d{2}'\d{2}')?\)/g, "(D:normalized)")
      .replace(/\/ID\s*\[<[^>]+>\s*<[^>]+>\]/g, "/ID [<normalized> <normalized>]"),
    "latin1",
  );
}

test("QR downloads use the canonical HTTPS origin despite spoofed request headers", async () => {
  const url = `${CANONICAL_ORIGIN}/r/${code}`;
  const expectedInput = {
    url,
    businessName: "QR Origin Test Store",
    campaignName: "QR Origin Test Campaign",
  };

  for (const format of ["png", "svg", "pdf"] as const satisfies readonly QrFormat[]) {
    const response = await fetch(
      `${base}/campaigns/${campaignId}/qr/download/${format}`,
      {
        headers: {
          "x-test-clerk-user": clerkOwnerId,
          host: "spoofed-host.example:8080",
          "x-forwarded-host": "attacker.example",
          "x-forwarded-proto": "http",
        },
      },
    );
    assert.equal(response.status, 200, `${format} download should succeed`);
    const body = Buffer.from(await response.arrayBuffer());
    const expected = await generateQrAsset(format, expectedInput);

    assert.equal(response.headers.get("content-type"), expected.contentType);
    assert.equal(
      response.headers.get("content-disposition"),
      `attachment; filename="qr-origin-test-campaign-qr.${format}"`,
    );
    assert.deepEqual(
      format === "pdf" ? normalizePdfMetadata(body) : body,
      format === "pdf" ? normalizePdfMetadata(expected.body) : expected.body,
      `${format} must contain a QR generated from ${url}`,
    );
  }
});