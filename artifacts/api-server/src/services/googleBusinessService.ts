import { logger } from "../lib/logger";

/**
 * The only module allowed to call Google's Places API. `GOOGLE_MAPS_API_KEY`
 * never leaves the server — routes proxy autocomplete/details/photo lookups
 * through this service so the frontend (used pre-registration, before any
 * auth token exists) never sees the key.
 */

const PLACES_BASE = "https://places.googleapis.com/v1";
export const GOOGLE_PLACES_REQUEST_TIMEOUT_MS = 10_000;
export const GOOGLE_PLACES_AUTOCOMPLETE_CACHE_TTL_MS = 30_000;
export const GOOGLE_PLACES_DETAILS_CACHE_TTL_MS = 10 * 60_000;
export const GOOGLE_PLACES_PHOTO_CACHE_TTL_MS = 60 * 60_000;
const MAX_PLACE_PHOTO_BYTES = 10 * 1024 * 1024;
const MAX_PLACE_ID_LENGTH = 256;
const MAX_AUTOCOMPLETE_LENGTH = 120;
const SAFE_UNAVAILABLE_MESSAGE =
  "Google Places is temporarily unavailable. Please try again.";

class InvalidPlacesInputError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "InvalidPlacesInputError";
  }
}

export class GoogleBusinessLookupError extends Error {
  constructor(
    message: string,
    readonly status = 502,
  ) {
    super(message);
    this.name = "GoogleBusinessLookupError";
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

const PLACE_ID_PATTERN = /^[A-Za-z0-9_-]+$/;

export function isValidGooglePlaceId(placeId: string): boolean {
  return (
    placeId.length > 0 &&
    placeId.length <= MAX_PLACE_ID_LENGTH &&
    PLACE_ID_PATTERN.test(placeId)
  );
}

const PHOTO_NAME_PATTERN =
  /^places\/[A-Za-z0-9_-]{1,256}\/photos\/[A-Za-z0-9_-]{1,1024}$/;

export function isValidGooglePhotoName(photoName: string): boolean {
  return PHOTO_NAME_PATTERN.test(photoName);
}

function validatePlaceId(placeId: string): void {
  if (!isValidGooglePlaceId(placeId)) {
    throw new InvalidPlacesInputError("Invalid Google Place ID.");
  }
}

function validateAutocompleteInput(input: string): string {
  const trimmed = input.trim();
  if (trimmed.length < 3 || trimmed.length > MAX_AUTOCOMPLETE_LENGTH) {
    throw new InvalidPlacesInputError(
      "Autocomplete input must contain 3 to 120 characters.",
    );
  }
  return trimmed;
}

type CacheEntry<T> = {
  expiresAt: number;
  value: T;
  weight: number;
};

/** A small TTL + LRU cache with a hard entry and value-size bound. */
class BoundedTtlCache<T> {
  private readonly entries = new Map<string, CacheEntry<T>>();
  private totalWeight = 0;

  constructor(
    private readonly maxEntries: number,
    private readonly maxWeight: number,
    private readonly weigh: (value: T) => number,
  ) {}

  get(key: string): T | undefined {
    const entry = this.entries.get(key);
    if (!entry) return undefined;
    if (entry.expiresAt <= Date.now()) {
      this.delete(key);
      return undefined;
    }
    this.entries.delete(key);
    this.entries.set(key, entry);
    return entry.value;
  }

  set(key: string, value: T, ttlMs: number): void {
    const weight = this.weigh(value);
    if (weight > this.maxWeight) return;
    this.delete(key);

    const now = Date.now();
    for (const [existingKey, entry] of this.entries) {
      if (entry.expiresAt <= now) this.delete(existingKey);
    }

    this.entries.set(key, { value, weight, expiresAt: now + ttlMs });
    this.totalWeight += weight;
    while (
      this.entries.size > this.maxEntries ||
      this.totalWeight > this.maxWeight
    ) {
      const oldestKey = this.entries.keys().next().value as string | undefined;
      if (oldestKey === undefined) break;
      this.delete(oldestKey);
    }
  }

  private delete(key: string): void {
    const entry = this.entries.get(key);
    if (!entry) return;
    this.totalWeight -= entry.weight;
    this.entries.delete(key);
  }
}

const autocompleteCache = new BoundedTtlCache<PlaceAutocompleteSuggestion[]>(
  500,
  2 * 1024 * 1024,
  (value) => Buffer.byteLength(JSON.stringify(value)),
);
const detailsCache = new BoundedTtlCache<PlaceDetails>(
  500,
  2 * 1024 * 1024,
  (value) => Buffer.byteLength(JSON.stringify(value)),
);
const photoCache = new BoundedTtlCache<{ contentType: string; data: Buffer }>(
  64,
  32 * 1024 * 1024,
  (value) => value.data.byteLength,
);

function apiKey(): string {
  const key = process.env.GOOGLE_MAPS_API_KEY;
  if (!key) throw new Error("GOOGLE_MAPS_API_KEY is not configured");
  return key;
}

function diagnosticDetails(error: unknown): {
  errorName: string;
  providerStatus?: number;
} {
  if (error instanceof ProviderResponseError) {
    return { errorName: error.name, providerStatus: error.providerStatus };
  }
  return {
    errorName:
      error && typeof error === "object" && "name" in error
        ? String((error as { name: unknown }).name)
        : "UnknownError",
  };
}

class ProviderResponseError extends Error {
  constructor(readonly providerStatus: number) {
    super("Google Places returned a non-success status");
    this.name = "ProviderResponseError";
  }
}

async function withPlacesDiagnostics<T>(
  operation: string,
  work: () => Promise<T>,
): Promise<T> {
  try {
    return await work();
  } catch (error) {
    if (error instanceof InvalidPlacesInputError) {
      throw new GoogleBusinessLookupError(error.message, 400);
    }
    logger.warn(
      { operation, ...diagnosticDetails(error) },
      "Google Places operation failed",
    );
    throw new GoogleBusinessLookupError(SAFE_UNAVAILABLE_MESSAGE, 503);
  }
}

async function googlePlacesRequest(
  target: string,
  init: RequestInit,
): Promise<Response> {
  const timeoutSignal = AbortSignal.timeout(GOOGLE_PLACES_REQUEST_TIMEOUT_MS);
  const signal = init.signal
    ? AbortSignal.any([init.signal, timeoutSignal])
    : timeoutSignal;

  return fetch(target, { ...init, signal });
}

export interface PlaceAutocompleteSuggestion {
  placeId: string;
  mainText: string;
  secondaryText: string | null;
  description: string;
}

export async function autocompletePlaces(
  input: string,
): Promise<PlaceAutocompleteSuggestion[]> {
  const trimmed = validateAutocompleteInput(input);
  return withPlacesDiagnostics("autocomplete", async () => {
    const cacheKey = trimmed.toLowerCase();
    const cached = autocompleteCache.get(cacheKey);
    if (cached) return cached;

    const res = await googlePlacesRequest(`${PLACES_BASE}/places:autocomplete`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "X-Goog-Api-Key": apiKey(),
      },
      body: JSON.stringify({ input: trimmed }),
    });

    if (!res.ok) throw new ProviderResponseError(res.status);
    const data: unknown = await res.json();
    if (!isRecord(data) || !Array.isArray(data.suggestions)) {
      throw new Error("Malformed autocomplete response");
    }

    const suggestions: PlaceAutocompleteSuggestion[] = [];
    for (const item of data.suggestions) {
      if (!isRecord(item)) throw new Error("Malformed autocomplete suggestion");
      // The API can also return query predictions, which are not place lookups.
      if (item.placePrediction === undefined) continue;
      const prediction = item.placePrediction;
      if (!isRecord(prediction) || typeof prediction.placeId !== "string") {
        throw new Error("Malformed place prediction");
      }

      const text = prediction.text;
      const structuredFormat = prediction.structuredFormat;
      if (text !== undefined && !isRecord(text)) {
        throw new Error("Malformed place prediction text");
      }
      if (
        structuredFormat !== undefined &&
        !isRecord(structuredFormat)
      ) {
        throw new Error("Malformed place prediction format");
      }
      const validateTextField = (
        parent: Record<string, unknown> | undefined,
        field: string,
      ) => {
        const value = parent?.[field];
        if (
          value !== undefined &&
          (!isRecord(value) ||
            (value.text !== undefined && typeof value.text !== "string"))
        ) {
          throw new Error("Malformed place prediction text field");
        }
      };
      validateTextField(isRecord(structuredFormat) ? structuredFormat : undefined, "mainText");
      validateTextField(isRecord(structuredFormat) ? structuredFormat : undefined, "secondaryText");
      if (isRecord(text) && text.text !== undefined && typeof text.text !== "string") {
        throw new Error("Malformed place prediction description");
      }
      if (!isValidGooglePlaceId(prediction.placeId)) {
        throw new Error("Malformed place prediction ID");
      }
      const mainText =
        isRecord(structuredFormat) &&
        isRecord(structuredFormat.mainText) &&
        typeof structuredFormat.mainText.text === "string"
          ? structuredFormat.mainText.text
          : isRecord(text) && typeof text.text === "string"
            ? text.text
            : "";
      const secondaryText =
        isRecord(structuredFormat) &&
        isRecord(structuredFormat.secondaryText) &&
        typeof structuredFormat.secondaryText.text === "string"
          ? structuredFormat.secondaryText.text
          : null;
      const description =
        isRecord(text) && typeof text.text === "string" ? text.text : "";
      suggestions.push({
        placeId: prediction.placeId,
        mainText,
        secondaryText,
        description,
      });
    }
    autocompleteCache.set(
      cacheKey,
      suggestions,
      GOOGLE_PLACES_AUTOCOMPLETE_CACHE_TTL_MS,
    );
    return suggestions;
  });
}

export interface PlaceDetails {
  placeId: string;
  name: string;
  category: string | null;
  formattedAddress: string | null;
  phone: string | null;
  website: string | null;
  latitude: number | null;
  longitude: number | null;
  rating: number | null;
  userRatingCount: number | null;
  /** Raw Google resource name (e.g. "places/X/photos/Y"), not a public URL.
   * Fetch it through `fetchPlacePhoto` / the photo proxy route. */
  photoName: string | null;
}

const DETAILS_FIELD_MASK = [
  "id",
  "displayName",
  "formattedAddress",
  "internationalPhoneNumber",
  "websiteUri",
  "location",
  "rating",
  "userRatingCount",
  "photos",
  "primaryTypeDisplayName",
].join(",");

export async function getPlaceDetails(
  placeId: string,
  options: { bypassCache?: boolean } = {},
): Promise<PlaceDetails> {
  validatePlaceId(placeId);
  return withPlacesDiagnostics("details", async () => {
    const cached = options.bypassCache ? undefined : detailsCache.get(placeId);
    if (cached) return cached;

    const res = await googlePlacesRequest(
      `${PLACES_BASE}/places/${encodeURIComponent(placeId)}`,
      {
        headers: {
          "X-Goog-Api-Key": apiKey(),
          "X-Goog-FieldMask": DETAILS_FIELD_MASK,
        },
      },
    );

    if (!res.ok) throw new ProviderResponseError(res.status);
    const data: unknown = await res.json();
    if (
      !isRecord(data) ||
      typeof data.id !== "string" ||
      !isValidGooglePlaceId(data.id) ||
      !isRecord(data.displayName) ||
      typeof data.displayName.text !== "string"
    ) {
      throw new Error("Malformed place details response");
    }

    const optionalString = (value: unknown, field: string): string | null => {
      if (value === undefined || value === null) return null;
      if (typeof value !== "string") {
        throw new Error(`Malformed place details field: ${field}`);
      }
      return value;
    };
    const optionalNumber = (value: unknown, field: string): number | null => {
      if (value === undefined || value === null) return null;
      if (typeof value !== "number" || !Number.isFinite(value)) {
        throw new Error(`Malformed place details field: ${field}`);
      }
      return value;
    };

    let photoName: string | null = null;
    if (data.photos !== undefined) {
      if (!Array.isArray(data.photos)) {
        throw new Error("Malformed place details photos");
      }
      const firstPhoto = data.photos[0];
      if (firstPhoto !== undefined) {
        if (!isRecord(firstPhoto)) throw new Error("Malformed place photo");
        const candidate = optionalString(firstPhoto.name, "photos.name");
        if (candidate && isValidGooglePhotoName(candidate)) {
          photoName = candidate;
        }
      }
    }

    const location = data.location;
    if (location !== undefined && !isRecord(location)) {
      throw new Error("Malformed place details location");
    }
    const primaryType = data.primaryTypeDisplayName;
    if (primaryType !== undefined && !isRecord(primaryType)) {
      throw new Error("Malformed place details category");
    }
    if (
      isRecord(primaryType) &&
      primaryType.text !== undefined &&
      typeof primaryType.text !== "string"
    ) {
      throw new Error("Malformed place details category");
    }
    const details: PlaceDetails = {
      placeId: data.id,
      name: data.displayName.text,
      category:
        isRecord(primaryType) && typeof primaryType.text === "string"
          ? primaryType.text
          : null,
      formattedAddress: optionalString(data.formattedAddress, "formattedAddress"),
      phone: optionalString(data.internationalPhoneNumber, "phone"),
      website: optionalString(data.websiteUri, "websiteUri"),
      latitude: isRecord(location)
        ? optionalNumber(location.latitude, "latitude")
        : null,
      longitude: isRecord(location)
        ? optionalNumber(location.longitude, "longitude")
        : null,
      rating: optionalNumber(data.rating, "rating"),
      userRatingCount: optionalNumber(data.userRatingCount, "userRatingCount"),
      photoName,
    };

    detailsCache.set(
      placeId,
      details,
      GOOGLE_PLACES_DETAILS_CACHE_TTL_MS,
    );
    return details;
  });
}

function placeIdFromPhotoName(photoName: string): string | null {
  const match = photoName.match(
    /^places\/([A-Za-z0-9_-]{1,256})\/photos\/[A-Za-z0-9_-]{1,1024}$/,
  );
  return match?.[1] ?? null;
}

async function requestPlacePhoto(
  photoName: string,
  maxWidthPx: number,
): Promise<Response> {
  return googlePlacesRequest(
    `${PLACES_BASE}/${photoName}/media?maxWidthPx=${maxWidthPx}`,
    {
      headers: {
        // Places API (New) expects the key in this header for photo media
        // requests. Keeping it here also guarantees it never reaches the
        // browser-facing photo URL.
        "X-Goog-Api-Key": apiKey(),
      },
    },
  );
}

export async function fetchPlacePhoto(
  photoName: string,
  maxWidthPx = 800,
): Promise<{ contentType: string; data: Buffer }> {
  if (!isValidGooglePhotoName(photoName)) {
    throw new GoogleBusinessLookupError("Invalid photo reference", 400);
  }
  const normalizedWidth = Number.isFinite(maxWidthPx)
    ? Math.min(1600, Math.max(96, Math.round(maxWidthPx)))
    : 800;
  const cacheKey = `${photoName}|${normalizedWidth}`;
  const cached = photoCache.get(cacheKey);
  if (cached) return cached;

  return withPlacesDiagnostics("photo", async () => {
    let res = await requestPlacePhoto(photoName, normalizedWidth);

    // Photo resource names can become stale after a business changes its
    // Places photo set. Refresh the place details once and retry with the
    // current resource instead of leaving older review pages blank.
    if (!res.ok && res.status === 400) {
      const placeId = placeIdFromPhotoName(photoName);
      if (placeId) {
        try {
          const freshPlace = await getPlaceDetails(placeId, {
            bypassCache: true,
          });
          if (freshPlace.photoName && freshPlace.photoName !== photoName) {
            res = await requestPlacePhoto(freshPlace.photoName, normalizedWidth);
          }
        } catch {
          // Preserve the original photo error below if the refresh also fails.
        }
      }
    }

    if (!res.ok) {
      throw new ProviderResponseError(res.status);
    }

    const contentType = res.headers.get("content-type")?.split(";")[0] ?? "";
    if (!contentType.startsWith("image/")) {
      throw new Error("Google Places returned an unexpected photo format");
    }
    const declaredSize = Number(res.headers.get("content-length") ?? 0);
    if (
      Number.isFinite(declaredSize) &&
      declaredSize > MAX_PLACE_PHOTO_BYTES
    ) {
      throw new Error("Google Places returned an oversized photo");
    }
    const data = Buffer.from(await res.arrayBuffer());
    if (data.length === 0) {
      throw new Error("Google Places returned an empty photo");
    }
    if (data.length > MAX_PLACE_PHOTO_BYTES) {
      throw new Error("Google Places returned an oversized photo");
    }
    const result = { contentType, data };
    photoCache.set(cacheKey, result, GOOGLE_PLACES_PHOTO_CACHE_TTL_MS);
    return result;
  });
}
