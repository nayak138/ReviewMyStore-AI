import { createHash } from "node:crypto";
import sharp from "sharp";
import { logger } from "../lib/logger";
import type { Request, Response } from "express";
import type { File } from "@google-cloud/storage";

export type PublicImagePayload = {
  buffer: Buffer;
  contentType: string;
  etag: string;
  version: string;
  varyAccept: boolean;
};

type CachedEntry = {
  buffer: Buffer;
  contentType: string;
  bytes: number;
  expiresAt: number;
};

const MAX_CACHE_ENTRIES = 256;
const MAX_CACHE_BYTES = 32 * 1024 * 1024; // 32 MiB bounded cap
const CACHE_TTL_MS = 5 * 60 * 1000; // 5 minutes
const HERO_OPTIMIZE_MIN_BYTES = 100_000;
const ALLOWED_HERO_WIDTHS = new Set([800, 1200]);
const HERO_VARIANT_WIDTHS = [800, 1200] as const;
export type CafeHeroVariantWidth = (typeof HERO_VARIANT_WIDTHS)[number];

const cache = new Map<string, CachedEntry>();
const inFlight = new Map<string, Promise<CachedEntry>>();
let totalCachedBytes = 0;

export function opaqueImageVersion(objectPath: string): string {
  return createHash("sha256")
    .update(objectPath)
    .digest("base64url")
    .slice(0, 12);
}

export function appendImageVersion(url: string, objectPath: string): string {
  const version = opaqueImageVersion(objectPath);
  const sep = url.includes("?") ? "&" : "?";
  return `${url}${sep}v=${version}`;
}

export function clientAcceptsWebp(req: Request): boolean {
  const accept = req.headers.accept;
  return typeof accept === "string" && accept.toLowerCase().includes("image/webp");
}

export function parseHeroRequestedWidth(req: Request): number | null {
  const raw = req.query.w;
  if (typeof raw !== "string") return null;
  const parsed = Number.parseInt(raw, 10);
  return ALLOWED_HERO_WIDTHS.has(parsed) ? parsed : null;
}

function heroDerivativeFile(source: File, width: CafeHeroVariantWidth): File {
  return source.bucket.file(`${source.name}.cafe-hero-${width}.webp`);
}

/**
 * Store private, deterministic hero derivatives next to the original object.
 * The original remains unchanged and the derived paths are never exposed to
 * clients; public delivery authorizes against the original café asset first.
 */
export async function ensurePersistentCafeHeroDerivatives(
  source: File,
  contentType?: string,
): Promise<void> {
  try {
    await generateHeroDerivatives(source, contentType);
  } catch {
    // Optimization is optional. Original validation and ACL checks remain mandatory.
    logger.warn("Cafe hero derivatives unavailable; retaining original artwork");
  }
}

async function generateHeroDerivatives(source: File, contentType?: string) {
  const [metadata] = await source.getMetadata();
  const rawType = (contentType ?? metadata.contentType ?? "")
    .toString()
    .split(";", 1)[0]
    .trim()
    .toLowerCase();
  if (!["image/png", "image/jpeg", "image/webp"].includes(rawType)) return;

  const missing: CafeHeroVariantWidth[] = [];
  for (const width of HERO_VARIANT_WIDTHS) {
    const [exists] = await heroDerivativeFile(source, width).exists();
    if (!exists) missing.push(width);
  }
  if (missing.length === 0) return;

  const [original] = await source.download();
  for (const width of missing) {
    const derivative = heroDerivativeFile(source, width);
    const optimized = await sharp(original, {
      failOn: "none",
      limitInputPixels: 25_000_000,
    })
      .rotate()
      .resize({
        width,
        fit: "inside",
        withoutEnlargement: true,
      })
      .webp({
        quality: 84,
        effort: 4,
        smartSubsample: true,
      })
      .toBuffer();

    // Retain the original delivery path for small or already-compressed
    // artworks where the derivative would increase transfer size.
    if (optimized.length === 0 || optimized.length >= original.length) continue;
    await derivative.save(optimized, {
      resumable: false,
      metadata: {
        contentType: "image/webp",
        cacheControl: "private, no-store",
      },
    });
  }
}

export function ifNoneMatchMatches(
  headerValue: string | string[] | undefined,
  etag: string,
): boolean {
  if (!headerValue) return false;
  const raw = Array.isArray(headerValue) ? headerValue.join(",") : headerValue;
  const normalize = (tag: string) => tag.trim().replace(/^W\//i, "");
  const target = normalize(etag);
  return raw
    .split(",")
    .map((part) => part.trim())
    .some((part) => part === "*" || normalize(part) === target);
}

function getCachedEntry(key: string): CachedEntry | null {
  const existing = cache.get(key);
  if (!existing) return null;
  if (Date.now() > existing.expiresAt) {
    cache.delete(key);
    totalCachedBytes = Math.max(0, totalCachedBytes - existing.bytes);
    return null;
  }
  // Refresh LRU order
  cache.delete(key);
  cache.set(key, existing);
  return existing;
}

function setCachedEntry(key: string, buffer: Buffer, contentType: string): CachedEntry {
  const entry: CachedEntry = {
    buffer,
    contentType,
    bytes: buffer.length,
    expiresAt: Date.now() + CACHE_TTL_MS,
  };
  if (entry.bytes > MAX_CACHE_BYTES / 4) {
    return entry;
  }
  const previous = cache.get(key);
  if (previous) {
    cache.delete(key);
    totalCachedBytes = Math.max(0, totalCachedBytes - previous.bytes);
  }
  while (
    cache.size >= MAX_CACHE_ENTRIES ||
    totalCachedBytes + entry.bytes > MAX_CACHE_BYTES
  ) {
    const oldestKey = cache.keys().next().value;
    if (!oldestKey) break;
    const oldest = cache.get(oldestKey);
    cache.delete(oldestKey);
    if (oldest) {
      totalCachedBytes = Math.max(0, totalCachedBytes - oldest.bytes);
    }
  }
  cache.set(key, entry);
  totalCachedBytes += entry.bytes;
  return entry;
}

async function singleFlight(
  key: string,
  loader: () => Promise<{ buffer: Buffer; contentType: string }>,
): Promise<CachedEntry> {
  const hit = getCachedEntry(key);
  if (hit) return hit;

  const running = inFlight.get(key);
  if (running) return running;

  const promise = loader()
    .then(({ buffer, contentType }) => setCachedEntry(key, buffer, contentType))
    .finally(() => {
      inFlight.delete(key);
    });
  inFlight.set(key, promise);
  return promise;
}

export async function readPublicMenuWebpBytes(
  objectPath: string,
  getFile: () => Promise<File>,
): Promise<PublicImagePayload> {
  const version = opaqueImageVersion(objectPath);
  const variant = "webp";
  const key = `${objectPath}::${variant}`;
  const entry = await singleFlight(key, async () => {
    const file = await getFile();
    const [buffer] = await file.download();
    return { buffer, contentType: "image/webp" };
  });
  return {
    buffer: entry.buffer,
    contentType: "image/webp",
    etag: `"${version}-${variant}"`,
    version,
    varyAccept: false,
  };
}

export async function readPublicCafeAssetBytes(options: {
  objectPath: string;
  assetType: "logo" | "cover";
  acceptsWebp: boolean;
  requestedWidth: number | null;
  authorizeSource?: () => Promise<void>;
  loadAuthorizedOriginal: () => Promise<{ buffer: Buffer; contentType: string }>;
  loadPersistentHeroDerivative?: (
    width: CafeHeroVariantWidth,
  ) => Promise<Buffer | null>;
}): Promise<PublicImagePayload> {
  const {
    objectPath,
    assetType,
    acceptsWebp,
    requestedWidth,
    authorizeSource,
    loadAuthorizedOriginal,
    loadPersistentHeroDerivative,
  } = options;
  const version = opaqueImageVersion(objectPath);
  const wantsHeroWebp = assetType === "cover" && acceptsWebp;
  const targetWidth = requestedWidth ?? 1200;
  const variant = wantsHeroWebp ? `webp-${targetWidth}` : "orig";
  const key = `${objectPath}::${variant}`;

  // Fetching the derivative and validating its source ACL run concurrently on
  // cold misses; bytes are returned only after the current authorization check
  // also succeeds. This avoids serial storage round-trips without weakening
  // revocation behavior.
  const authorization = authorizeSource?.() ?? Promise.resolve();
  const entryPromise = singleFlight(key, async () => {
    if (wantsHeroWebp && loadPersistentHeroDerivative) {
      const persistent = await loadPersistentHeroDerivative(
        targetWidth as CafeHeroVariantWidth,
      );
      if (persistent?.length) {
        return { buffer: persistent, contentType: "image/webp" };
      }
    }
    const rawKey = `${objectPath}::orig`;
    const raw = await singleFlight(rawKey, loadAuthorizedOriginal);
    if (!wantsHeroWebp) {
      return { buffer: raw.buffer, contentType: raw.contentType };
    }
    const isOptimizableType =
      raw.contentType === "image/png" ||
      raw.contentType === "image/jpeg" ||
      raw.contentType === "image/webp";
    if (!isOptimizableType) {
      return { buffer: raw.buffer, contentType: raw.contentType };
    }
    if (raw.buffer.length <= HERO_OPTIMIZE_MIN_BYTES && !requestedWidth && raw.contentType === "image/webp") {
      return { buffer: raw.buffer, contentType: raw.contentType };
    }
    try {
      const optimized = await sharp(raw.buffer, {
        failOn: "none",
        limitInputPixels: 25_000_000,
      })
        .rotate()
        .resize({
          width: targetWidth,
          fit: "inside",
          withoutEnlargement: true,
        })
        .webp({
          quality: 84,
          effort: 4,
          smartSubsample: true,
        })
        .toBuffer();
      if (optimized.length > 0 && optimized.length < raw.buffer.length) {
        return { buffer: optimized, contentType: "image/webp" };
      }
    } catch {
      // Preserve the original uploaded artwork if optimization fails.
    }
    return { buffer: raw.buffer, contentType: raw.contentType };
  });
  const [entry] = await Promise.all([entryPromise, authorization]);

  return {
    buffer: entry.buffer,
    contentType: entry.contentType,
    etag: `"${version}-${variant}"`,
    version,
    varyAccept: assetType === "cover",
  };
}

export function sendPublicImagePayload(
  req: Request,
  res: Response,
  payload: PublicImagePayload,
) {
  if (req.query.v !== undefined && req.query.v !== payload.version) {
    res.setHeader("Cache-Control", "no-store");
    res.status(404).end();
    return;
  }
  res.setHeader("ETag", payload.etag);
  // Revalidate every browser use so unpublishing or disabling a café takes
  // effect immediately; ETags keep authorized repeat visits byte-free.
  res.setHeader("Cache-Control", "public, max-age=0, must-revalidate");
  res.setHeader("X-Content-Type-Options", "nosniff");
  if (payload.varyAccept) {
    res.vary("Accept");
  }

  if (ifNoneMatchMatches(req.headers["if-none-match"], payload.etag)) {
    res.status(304).end();
    return;
  }

  res.status(200);
  res.setHeader("Content-Type", payload.contentType);
  res.setHeader("Content-Disposition", "inline");
  res.setHeader("Content-Length", String(payload.buffer.length));
  res.end(payload.buffer);
}

export function clearPublicImageCacheForTesting() {
  cache.clear();
  inFlight.clear();
  totalCachedBytes = 0;
}
