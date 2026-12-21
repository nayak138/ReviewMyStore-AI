import assert from "node:assert/strict";
import test from "node:test";
import sharp from "sharp";
import type { Request, Response } from "express";
import type { File } from "@google-cloud/storage";
import {
  appendImageVersion,
  clearPublicImageCacheForTesting,
  ensurePersistentCafeHeroDerivatives,
  ifNoneMatchMatches,
  opaqueImageVersion,
  readPublicCafeAssetBytes,
  sendPublicImagePayload,
} from "./cafePublicImageDelivery";

function makeMockRes() {
  const headers = new Map<string, string>();
  let statusCode = 200;
  let body: Buffer | undefined;
  const res = {
    status(code: number) {
      statusCode = code;
      return res;
    },
    setHeader(name: string, value: string) {
      headers.set(name.toLowerCase(), value);
      return res;
    },
    vary(field: string) {
      const prev = headers.get("vary");
      headers.set("vary", prev ? `${prev}, ${field}` : field);
      return res;
    },
    end(chunk?: Buffer) {
      body = chunk;
      return res;
    },
  } as unknown as Response;
  return { res, headers, getStatus: () => statusCode, getBody: () => body };
}

test("opaqueImageVersion is deterministic, opaque, and changes on replacement", () => {
  const pathA = "/objects/uploads/11111111-2222-3333-4444-555555555555";
  const pathB = "/objects/uploads/aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee";
  const vA1 = opaqueImageVersion(pathA);
  const vA2 = opaqueImageVersion(pathA);
  const vB = opaqueImageVersion(pathB);
  assert.equal(vA1, vA2);
  assert.notEqual(vA1, vB);
  assert.equal(vA1.length, 12);
  const url = appendImageVersion("/api/v1/public/cafes/demo/assets/cover", pathA);
  assert.ok(url.endsWith(`?v=${vA1}`));
  assert.ok(!url.includes("11111111"));
  assert.ok(!url.includes("/objects/"));
});

test("ifNoneMatchMatches handles strong, weak, wildcard, and comma-separated ETags", () => {
  assert.equal(ifNoneMatchMatches('"abc-webp"', '"abc-webp"'), true);
  assert.equal(ifNoneMatchMatches('W/"abc-webp"', '"abc-webp"'), true);
  assert.equal(ifNoneMatchMatches('"other", "abc-webp"', '"abc-webp"'), true);
  assert.equal(ifNoneMatchMatches("*", '"abc-webp"'), true);
  assert.equal(ifNoneMatchMatches('"different"', '"abc-webp"'), false);
  assert.equal(ifNoneMatchMatches(undefined, '"abc-webp"'), false);
});

test("readPublicCafeAssetBytes optimizes large PNG hero to WebP, preserves original for non-WebP, and deduplicates loads", async () => {
  clearPublicImageCacheForTesting();
  // Create a 1536x1024 PNG larger than 100 KB
  const raw = Buffer.alloc(1536 * 1024 * 3);
  let seed = 1234567;
  for (let i = 0; i < raw.length; i += 3) {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    raw[i] = seed & 0xff;
    raw[i + 1] = (seed >>> 8) & 0xff;
    raw[i + 2] = (seed >>> 16) & 0xff;
  }
  const pngBuffer = await sharp(raw, { raw: { width: 1536, height: 1024, channels: 3 } })
    .png({ compressionLevel: 1 })
    .toBuffer();
  assert.ok(pngBuffer.length > 100_000);

  let loadCalls = 0;
  const loader = async () => {
    loadCalls += 1;
    await new Promise((r) => setTimeout(r, 20));
    return { buffer: pngBuffer, contentType: "image/png" };
  };

  const objectPath = "/objects/uploads/hero-test-1";
  const [webp1, webp2] = await Promise.all([
    readPublicCafeAssetBytes({
      objectPath,
      assetType: "cover",
      acceptsWebp: true,
      requestedWidth: 800,
      loadAuthorizedOriginal: loader,
    }),
    readPublicCafeAssetBytes({
      objectPath,
      assetType: "cover",
      acceptsWebp: true,
      requestedWidth: 800,
      loadAuthorizedOriginal: loader,
    }),
  ]);
  assert.equal(loadCalls, 1, "single-flight + cache must load original once");
  assert.equal(webp1.contentType, "image/webp");
  assert.equal(webp1.etag, webp2.etag);
  assert.ok(webp1.buffer.length < pngBuffer.length);
  const meta = await sharp(webp1.buffer).metadata();
  assert.equal(meta.width, 800);
  assert.equal(meta.height, 533);

  const orig = await readPublicCafeAssetBytes({
    objectPath,
    assetType: "cover",
    acceptsWebp: false,
    requestedWidth: null,
    loadAuthorizedOriginal: loader,
  });
  assert.equal(loadCalls, 1, "cached original should be reused without reloading GCS");
  assert.equal(orig.contentType, "image/png");
  assert.equal(orig.buffer.length, pngBuffer.length);
});

test("persistent hero derivatives are stored privately and leave the uploaded original unchanged", async () => {
  const pixels = Buffer.alloc(1024 * 768 * 3);
  let seed = 7654321;
  for (let i = 0; i < pixels.length; i += 3) {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    pixels[i] = seed & 0xff;
    pixels[i + 1] = (seed >>> 8) & 0xff;
    pixels[i + 2] = (seed >>> 16) & 0xff;
  }
  const original = await sharp(pixels, {
    raw: { width: 1024, height: 768, channels: 3 },
  })
    .png({ compressionLevel: 1 })
    .toBuffer();
  const saved = new Map<string, { buffer: Buffer; options: any }>();
  let originalDownloads = 0;
  const sourceFile = {
    name: "private/uploads/hero-original",
    bucket: {
      file(name: string) {
        return {
          async exists() {
            return [saved.has(name)];
          },
          async save(buffer: Buffer, options: any) {
            saved.set(name, { buffer: Buffer.from(buffer), options });
          },
        };
      },
    },
    async getMetadata() {
      return [{ contentType: "image/png", size: original.length }];
    },
    async download() {
      originalDownloads += 1;
      return [original];
    },
  } as unknown as File;

  await ensurePersistentCafeHeroDerivatives(sourceFile);
  assert.equal(originalDownloads, 1);
  assert.deepEqual([...saved.keys()].sort(), [
    "private/uploads/hero-original.cafe-hero-1200.webp",
    "private/uploads/hero-original.cafe-hero-800.webp",
  ]);
  for (const [key, derivative] of saved) {
    assert.ok(derivative.buffer.length < original.length, `${key} should reduce bytes`);
    assert.equal(derivative.options.metadata.contentType, "image/webp");
    assert.equal(derivative.options.metadata.cacheControl, "private, no-store");
    const { width } = await sharp(derivative.buffer).metadata();
    assert.ok(width === 800 || width === 1024);
  }

  await ensurePersistentCafeHeroDerivatives(sourceFile);
  assert.equal(originalDownloads, 1, "existing variants avoid another original download");
});

test("public hero reads authorize before cache use and prefer persisted variants", async () => {
  clearPublicImageCacheForTesting();
  let authorizationCalls = 0;
  let derivativeLoads = 0;
  let originalLoads = 0;
  let sourceIsPublic = true;
  const read = () =>
    readPublicCafeAssetBytes({
      objectPath: "/objects/uploads/persisted-hero",
      assetType: "cover",
      acceptsWebp: true,
      requestedWidth: 800,
      authorizeSource: async () => {
        authorizationCalls += 1;
        if (!sourceIsPublic) throw new Error("source is no longer public");
      },
      loadAuthorizedOriginal: async () => {
        originalLoads += 1;
        return { buffer: Buffer.from("original"), contentType: "image/png" };
      },
      loadPersistentHeroDerivative: async (width) => {
        derivativeLoads += 1;
        assert.equal(width, 800);
        return Buffer.from("persistent-webp");
      },
    });

  const first = await read();
  const second = await read();
  assert.equal(first.contentType, "image/webp");
  assert.equal(first.buffer.toString(), "persistent-webp");
  assert.equal(second.etag, first.etag);
  assert.equal(authorizationCalls, 2, "cached bytes still require current authorization");
  assert.equal(derivativeLoads, 1, "the process cache avoids repeated storage reads");
  assert.equal(originalLoads, 0, "the cold request does not download the original");

  sourceIsPublic = false;
  await assert.rejects(read(), /source is no longer public/);
  assert.equal(authorizationCalls, 3, "revoked access is rechecked on cached responses");
});

test("sendPublicImagePayload requires browser revalidation and handles conditional 304", () => {
  const payload = {
    buffer: Buffer.from("webp-bytes"),
    contentType: "image/webp",
    etag: '"ver123456789-webp-1200"',
    version: "ver123456789",
    varyAccept: true,
  };

  // Versioned 200
  const m1 = makeMockRes();
  sendPublicImagePayload(
    { query: { v: "ver123456789" }, headers: {} } as unknown as Request,
    m1.res,
    payload,
  );
  assert.equal(m1.getStatus(), 200);
  assert.equal(m1.headers.get("cache-control"), "public, max-age=0, must-revalidate");
  assert.equal(m1.headers.get("etag"), payload.etag);
  assert.equal(m1.headers.get("vary"), "Accept");
  assert.equal(m1.getBody()?.toString(), "webp-bytes");

  // Conditional 304
  const m2 = makeMockRes();
  sendPublicImagePayload(
    {
      query: { v: "ver123456789" },
      headers: { "if-none-match": payload.etag },
    } as unknown as Request,
    m2.res,
    payload,
  );
  assert.equal(m2.getStatus(), 304);
  assert.equal(m2.headers.get("cache-control"), "public, max-age=0, must-revalidate");
  assert.equal(m2.getBody(), undefined);

  // Unversioned images use the same revocation-safe browser policy.
  const m3 = makeMockRes();
  sendPublicImagePayload(
    { query: {}, headers: {} } as unknown as Request,
    m3.res,
    payload,
  );
  assert.equal(m3.getStatus(), 200);
  assert.equal(m3.headers.get("cache-control"), "public, max-age=0, must-revalidate");
});


test("optional derivative failures do not reject artwork", async () => {
  const source = { async getMetadata() { throw new Error("storage unavailable"); } } as unknown as File;
  await assert.doesNotReject(ensurePersistentCafeHeroDerivatives(source));
});

test("stale version cannot validate a replacement image", () => {
  const mock = makeMockRes();
  sendPublicImagePayload({ query: { v: "old" }, headers: { "if-none-match": "*" } } as unknown as Request,
    mock.res, { buffer: Buffer.from("new"), version: "new", etag: '"new"', varyAccept: false, contentType: "image/webp" });
  assert.equal(mock.getStatus(), 404);
  assert.equal(mock.headers.get("cache-control"), "no-store");
  assert.equal(mock.getBody(), undefined);
});
