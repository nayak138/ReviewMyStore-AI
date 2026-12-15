import { createHmac } from "node:crypto";
import type { SafeCachedRecommendation } from "./cafeSurpriseMeTypes";

const CACHE_TTL_SECONDS = 300;
const memoryCache = new Map<string, { value: string; expiresAt: number }>();

export class CafeSurpriseMeCacheUnavailableError extends Error {
  readonly status = 503;
  readonly code = "SURPRISE_ME_CACHE_UNAVAILABLE";

  constructor() {
    super("Surprise Me validation is temporarily unavailable.");
    this.name = "CafeSurpriseMeCacheUnavailableError";
  }
}

export interface SurpriseMeCacheAdapter {
  get(key: string): Promise<string | null>;
  set(key: string, value: string, ttlSeconds: number): Promise<void>;
}

let adapterOverride: SurpriseMeCacheAdapter | undefined;

export function setSurpriseMeCacheAdapterForTests(
  adapter: SurpriseMeCacheAdapter | undefined,
) {
  adapterOverride = adapter;
}

function secret(): string {
  const value = process.env.SESSION_SECRET;
  if (!value || value.length < 32) {
    throw new CafeSurpriseMeCacheUnavailableError();
  }
  return value;
}

export function surpriseMeDigest(value: string): string {
  return createHmac("sha256", secret()).update(value).digest("hex");
}

function localGet(key: string): string | null {
  const entry = memoryCache.get(key);
  if (!entry) return null;
  if (entry.expiresAt <= Date.now()) {
    memoryCache.delete(key);
    return null;
  }
  return entry.value;
}

function localSet(key: string, value: string, ttlSeconds: number) {
  if (memoryCache.size > 10_000) {
    const now = Date.now();
    for (const [oldKey, entry] of memoryCache) {
      if (entry.expiresAt <= now) memoryCache.delete(oldKey);
    }
    while (memoryCache.size > 8_000) {
      const oldest = memoryCache.keys().next().value as string | undefined;
      if (!oldest) break;
      memoryCache.delete(oldest);
    }
  }
  memoryCache.set(key, {
    value,
    expiresAt: Date.now() + ttlSeconds * 1000,
  });
}

async function upstashCommand<T>(command: unknown[]): Promise<T> {
  const baseUrl = process.env.UPSTASH_REDIS_REST_URL?.replace(/\/+$/, "");
  const token = process.env.UPSTASH_REDIS_REST_TOKEN;
  if (!baseUrl || !token) throw new CafeSurpriseMeCacheUnavailableError();
  try {
    const response = await fetch(baseUrl, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${token}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify(command),
      signal: AbortSignal.timeout(2_000),
    });
    if (!response.ok) throw new Error("Cache command failed.");
    const payload = (await response.json()) as { result?: T; error?: string };
    if (payload.error) throw new Error("Cache command failed.");
    return payload.result as T;
  } catch {
    throw new CafeSurpriseMeCacheUnavailableError();
  }
}

async function getValue(key: string): Promise<string | null> {
  if (adapterOverride) return adapterOverride.get(key);
  if (process.env.NODE_ENV !== "production") return localGet(key);
  return upstashCommand<string | null>(["GET", key]);
}

async function setValue(key: string, value: string, ttlSeconds: number) {
  if (adapterOverride) {
    await adapterOverride.set(key, value, ttlSeconds);
    return;
  }
  if (process.env.NODE_ENV !== "production") {
    localSet(key, value, ttlSeconds);
    return;
  }
  await upstashCommand(["SET", key, value, "EX", ttlSeconds]);
}

function scopedKey(kind: string, digest: string): string {
  return `cafe-surprise-me:${kind}:${digest}`;
}

function parse<T>(raw: string | null): T | null {
  if (!raw) return null;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return null;
  }
}

export type CachedRecommendationPayload = Omit<
  SafeCachedRecommendation,
  "tokenDigest"
>;

export async function getRecommendationCache(
  digest: string,
): Promise<CachedRecommendationPayload | null> {
  return parse<CachedRecommendationPayload>(
    await getValue(scopedKey("request", digest)),
  );
}

export async function setRecommendationCache(
  digest: string,
  payload: CachedRecommendationPayload,
): Promise<void> {
  await setValue(
    scopedKey("request", digest),
    JSON.stringify(payload),
    CACHE_TTL_SECONDS,
  );
}

export async function getTokenRecommendation(
  token: string,
): Promise<SafeCachedRecommendation | null> {
  const tokenDigest = surpriseMeDigest(`recommendation-token:${token}`);
  return parse<SafeCachedRecommendation>(
    await getValue(scopedKey("token", tokenDigest)),
  );
}

export async function setTokenRecommendation(
  token: string,
  payload: Omit<SafeCachedRecommendation, "tokenDigest">,
): Promise<void> {
  const tokenDigest = surpriseMeDigest(`recommendation-token:${token}`);
  await setValue(
    scopedKey("token", tokenDigest),
    JSON.stringify({ ...payload, tokenDigest }),
    CACHE_TTL_SECONDS,
  );
}

export function recommendationCacheTtlSeconds() {
  return CACHE_TTL_SECONDS;
}
