import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import express, {
  type NextFunction,
  type Request,
  type Response as ExpressResponse,
} from "express";
import type { Server } from "node:http";
import {
  setRateLimitStoreForTesting,
  type RateLimitCounterStore,
} from "../middlewares/rateLimit.ts";

type UpstreamHandler = (
  url: string,
  init: RequestInit,
) => Promise<globalThis.Response>;

let server: Server;
let base: string;
let upstream: UpstreamHandler;
let upstreamCalls: Array<{ url: string; init: RequestInit }>;
let originalFetch: typeof fetch;
let originalApiKey: string | undefined;
let requestTimeoutMs: number;
let cacheTtlMs: { autocomplete: number; details: number; photo: number };
let sharedCounterStore: {
  calls: string[];
  reset: () => void;
  increment: RateLimitCounterStore["increment"];
};
let restoreRateLimitStore: (() => void) | undefined;

before(async () => {
  originalFetch = globalThis.fetch;
  originalApiKey = process.env.GOOGLE_MAPS_API_KEY;
  process.env.GOOGLE_MAPS_API_KEY = "test-only-google-key";
  const counts = new Map<string, { count: number; expiresAt: number }>();
  sharedCounterStore = {
    calls: [],
    reset() {
      this.calls.length = 0;
    },
    async increment(key, ttlMs) {
      this.calls.push(key);
      const now = Date.now();
      const current = counts.get(key);
      if (current && current.expiresAt > now) {
        current.count += 1;
        return { count: current.count, ttlMs: current.expiresAt - now };
      }
      const next = { count: 1, expiresAt: now + ttlMs };
      counts.set(key, next);
      return { count: 1, ttlMs };
    },
  };
  restoreRateLimitStore = setRateLimitStoreForTesting(sharedCounterStore);
  upstreamCalls = [];
  upstream = async () => new Response(JSON.stringify({ suggestions: [] }));
  globalThis.fetch = (async (
    input: string | URL | globalThis.Request,
    init?: RequestInit,
  ) => {
    const url =
      input instanceof globalThis.Request ? input.url : String(input);
    if (new URL(url).hostname !== "places.googleapis.com") {
      return originalFetch(url, init);
    }
    const requestInit = init ?? {};
    upstreamCalls.push({ url, init: requestInit });
    return upstream(url, requestInit);
  }) as typeof fetch;

  const [{ default: router }, service] = await Promise.all([
    import("./places.ts"),
    import("../services/googleBusinessService.ts"),
  ]);
  requestTimeoutMs = service.GOOGLE_PLACES_REQUEST_TIMEOUT_MS;
  cacheTtlMs = {
    autocomplete: service.GOOGLE_PLACES_AUTOCOMPLETE_CACHE_TTL_MS,
    details: service.GOOGLE_PLACES_DETAILS_CACHE_TTL_MS,
    photo: service.GOOGLE_PLACES_PHOTO_CACHE_TTL_MS,
  };

  const app = express();
  app.set("trust proxy", true);
  app.use(express.json());
  app.use("/", router);
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  app.use((err: unknown, _req: Request, res: ExpressResponse, _next: NextFunction) => {
    res.status(500).json({ success: false, code: "INTERNAL_ERROR" });
  });
  await new Promise<void>((resolve) => {
    server = app.listen(0, () => resolve());
  });
  const addr = server.address();
  if (typeof addr === "object" && addr) base = `http://127.0.0.1:${addr.port}`;
});

after(async () => {
  await new Promise<void>((resolve, reject) => {
    if (!server) return resolve();
    server.close((error) => (error ? reject(error) : resolve()));
  });
  globalThis.fetch = originalFetch;
  restoreRateLimitStore?.();
  if (originalApiKey === undefined) delete process.env.GOOGLE_MAPS_API_KEY;
  else process.env.GOOGLE_MAPS_API_KEY = originalApiKey;
});

function mockUpstream(handler: UpstreamHandler): void {
  upstreamCalls = [];
  upstream = handler;
}

function getAutocomplete(
  input: string,
  ip = "10.50.0.1",
): Promise<globalThis.Response> {
  const query = input === "" ? "" : `?input=${encodeURIComponent(input)}`;
  return fetch(`${base}/places/autocomplete${query}`, {
    headers: { "X-Forwarded-For": ip },
  });
}

function getDetails(
  placeId: string,
  ip = "10.50.0.2",
): Promise<globalThis.Response> {
  return fetch(`${base}/places/details/${encodeURIComponent(placeId)}`, {
    headers: { "X-Forwarded-For": ip },
  });
}

function getPhoto(
  name: string,
  ip = "10.50.0.3",
): Promise<globalThis.Response> {
  return fetch(`${base}/places/photo?name=${encodeURIComponent(name)}`, {
    headers: { "X-Forwarded-For": ip },
  });
}

function autocompleteResponse(
  placeId = "ChIJunitTestPlace123",
): globalThis.Response {
  return new Response(
    JSON.stringify({
      suggestions: [
        {
          placePrediction: {
            placeId,
            text: { text: "Cafe Example, San Francisco" },
            structuredFormat: {
              mainText: { text: "Cafe Example" },
              secondaryText: { text: "San Francisco" },
            },
          },
        },
      ],
    }),
    { headers: { "Content-Type": "application/json" } },
  );
}

function detailsResponse(
  placeId: string,
  photoName?: string,
): globalThis.Response {
  return new Response(
    JSON.stringify({
      id: placeId,
      displayName: { text: "Cafe Example" },
      formattedAddress: "1 Main Street",
      internationalPhoneNumber: "+1 555 0100",
      websiteUri: "https://example.test",
      location: { latitude: 37.77, longitude: -122.41 },
      rating: 4.7,
      userRatingCount: 123,
      photos: photoName ? [{ name: photoName }] : [],
      primaryTypeDisplayName: { text: "Cafe" },
    }),
    { headers: { "Content-Type": "application/json" } },
  );
}

function assertTimedServerRequest(call: { url: string; init: RequestInit }) {
  assert.ok(
    call.init.signal instanceof AbortSignal,
    "Every Places request should have a timeout signal",
  );
  assert.equal(
    new Headers(call.init.headers).get("X-Goog-Api-Key"),
    "test-only-google-key",
    "The API key should be sent only on the server-side request header",
  );
  assert.equal(
    call.url.includes("test-only-google-key"),
    false,
    "The API key must not be put in the provider URL",
  );
}

test("autocomplete trims valid input and rejects values outside 3–120 characters", async () => {
  mockUpstream(async () => autocompleteResponse());

  const short = await getAutocomplete("ab");
  assert.equal(short.status, 400);
  assert.equal(
    ((await short.json()) as { code: string }).code,
    "INVALID_QUERY",
  );

  const long = await getAutocomplete("x".repeat(121));
  assert.equal(long.status, 400);
  assert.equal(
    ((await long.json()) as { code: string }).code,
    "INVALID_QUERY",
  );
  assert.equal(upstreamCalls.length, 0);

  const valid = await getAutocomplete("  cafe near me  ");
  assert.equal(valid.status, 200);
  assert.equal(upstreamCalls.length, 1);
  assert.equal(
    JSON.parse(String(upstreamCalls[0].init.body)).input,
    "cafe near me",
  );
});

test("details rejects empty, malformed, and overlong place IDs before provider work", async () => {
  mockUpstream(async () => detailsResponse("ChIJunitTestPlace123"));

  for (const invalidId of ["bad id", "not/a/place", "x".repeat(257)]) {
    const response = await getDetails(invalidId);
    assert.equal(response.status, 400);
    assert.equal(
      ((await response.json()) as { code: string }).code,
      "INVALID_QUERY",
    );
  }
  assert.equal(upstreamCalls.length, 0);
});

test("photo rejects invalid Google resource names before provider work", async () => {
  mockUpstream(async () => new Response("unexpected"));

  for (const invalidName of [
    "",
    "places//photos/photo",
    "places/place id/photos/photo",
    "places/place/photos/photo?key=secret",
    "places/place/photos/a/b",
  ]) {
    const response = await getPhoto(invalidName);
    assert.equal(response.status, 400);
    assert.equal(
      ((await response.json()) as { code: string }).code,
      "INVALID_QUERY",
    );
  }
  assert.equal(upstreamCalls.length, 0);
});

test("all three successful proxy responses preserve their contracts and cache results", async () => {
  const photoName = "places/ChIJcachePlace456/photos/Photo_cache-1";
  mockUpstream(async (url) => {
    if (url.endsWith("/places:autocomplete")) return autocompleteResponse();
    if (url.endsWith("/places/ChIJcachePlace456")) {
      return detailsResponse("ChIJcachePlace456", photoName);
    }
    if (url.includes("/photos/Photo_cache-1/media")) {
      return new Response(new Uint8Array([0xff, 0xd8, 0xff]), {
        headers: { "Content-Type": "image/jpeg" },
      });
    }
    throw new Error(`Unexpected upstream URL: ${url}`);
  });

  const firstAutocomplete = await getAutocomplete(" cache cafe ");
  const autocompleteBody = (await firstAutocomplete.json()) as {
    suggestions: Array<{
      placeId: string;
      mainText: string;
      secondaryText: string | null;
      description: string;
    }>;
  };
  assert.equal(firstAutocomplete.status, 200);
  assert.equal(autocompleteBody.suggestions[0].placeId, "ChIJunitTestPlace123");
  assert.deepEqual(autocompleteBody.suggestions[0], {
    placeId: "ChIJunitTestPlace123",
    mainText: "Cafe Example",
    secondaryText: "San Francisco",
    description: "Cafe Example, San Francisco",
  });
  const normalizedAutocomplete = await getAutocomplete("cache cafe");
  assert.equal(normalizedAutocomplete.status, 200);
  assert.equal(
    upstreamCalls.filter((call) => call.url.endsWith("/places:autocomplete"))
      .length,
    1,
  );

  const firstDetails = await getDetails("ChIJcachePlace456");
  const detailsBody = (await firstDetails.json()) as {
    placeId: string;
    name: string;
    photoName: string | null;
  };
  assert.equal(firstDetails.status, 200);
  assert.equal(detailsBody.placeId, "ChIJcachePlace456");
  assert.equal(detailsBody.name, "Cafe Example");
  assert.equal(detailsBody.photoName, photoName);
  const secondDetails = await getDetails("ChIJcachePlace456");
  assert.equal(secondDetails.status, 200);
  assert.equal(
    upstreamCalls.filter((call) =>
      call.url.endsWith("/places/ChIJcachePlace456"),
    ).length,
    1,
  );

  const firstPhoto = await getPhoto(photoName);
  assert.equal(firstPhoto.status, 200);
  assert.equal(firstPhoto.headers.get("content-type"), "image/jpeg");
  assert.equal(firstPhoto.headers.get("cache-control"), "public, max-age=86400");
  assert.deepEqual(
    [...new Uint8Array(await firstPhoto.arrayBuffer())],
    [0xff, 0xd8, 0xff],
  );
  const secondPhoto = await getPhoto(photoName);
  assert.equal(secondPhoto.status, 200);
  assert.equal(
    upstreamCalls.filter((call) => call.url.includes("/photos/Photo_cache-1/media"))
      .length,
    1,
  );

  for (const call of upstreamCalls) assertTimedServerRequest(call);
  const browserPayload = JSON.stringify({
    autocompleteBody,
    detailsBody,
  });
  assert.equal(browserPayload.includes("test-only-google-key"), false);
  assert.equal(requestTimeoutMs, 10_000);
  assert.deepEqual(cacheTtlMs, {
    autocomplete: 30_000,
    details: 600_000,
    photo: 3_600_000,
  });
});

test("provider errors, malformed JSON, and timeouts return safe retryable errors", async () => {
  mockUpstream(async () =>
    new Response("provider-secret-body", {
      status: 500,
      headers: { "Content-Type": "text/plain" },
    }),
  );
  const providerError = await getAutocomplete("provider failure unique");
  assert.equal(providerError.status, 503);
  const providerJson = await providerError.json();
  assert.deepEqual(providerJson, {
    success: false,
    code: "GOOGLE_PLACES_UNAVAILABLE",
    message: "Google Places is temporarily unavailable. Please try again.",
  });
  assert.equal(JSON.stringify(providerJson).includes("provider-secret-body"), false);

  mockUpstream(async () =>
    new Response("{not valid json", {
      headers: { "Content-Type": "application/json" },
    }),
  );
  const malformed = await getAutocomplete("malformed provider unique");
  assert.equal(malformed.status, 503);
  assert.equal(
    ((await malformed.json()) as { code: string }).code,
    "GOOGLE_PLACES_UNAVAILABLE",
  );

  mockUpstream(async () =>
    new Response(
      JSON.stringify({
        suggestions: [
          { placePrediction: { placeId: "provider returned invalid id" } },
        ],
      }),
      { headers: { "Content-Type": "application/json" } },
    ),
  );
  const malformedPrediction = await getAutocomplete(
    "malformed place id unique",
  );
  assert.equal(malformedPrediction.status, 503);
  assert.equal(
    ((await malformedPrediction.json()) as { code: string }).code,
    "GOOGLE_PLACES_UNAVAILABLE",
  );

  mockUpstream(async () => {
    throw new DOMException("simulated network timeout", "TimeoutError");
  });
  const timeout = await getAutocomplete("timeout provider unique");
  assert.equal(timeout.status, 503);
  assert.deepEqual(await timeout.json(), {
    success: false,
    code: "GOOGLE_PLACES_UNAVAILABLE",
    message: "Google Places is temporarily unavailable. Please try again.",
  });
});

test("details and photo failures use the same safe retryable response", async () => {
  mockUpstream(async () =>
    new Response("provider-private-diagnostic", { status: 502 }),
  );
  const details = await getDetails("ChIJsafeFailurePlace456");
  const photo = await getPhoto(
    "places/ChIJsafeFailurePlace456/photos/Photo_safeFailure",
  );

  for (const response of [details, photo]) {
    assert.equal(response.status, 503);
    const payload = (await response.json()) as {
      success: boolean;
      code: string;
      message: string;
    };
    assert.deepEqual(payload, {
      success: false,
      code: "GOOGLE_PLACES_UNAVAILABLE",
      message: "Google Places is temporarily unavailable. Please try again.",
    });
    assert.equal(JSON.stringify(payload).includes("provider-private-diagnostic"), false);
  }

  mockUpstream(async () =>
    new Response(new Uint8Array([1, 2, 3]), {
      headers: { "Content-Type": "text/plain" },
    }),
  );
  const malformedPhoto = await getPhoto(
    "places/ChIJmalformedPhoto456/photos/Photo_badFormat",
  );
  assert.equal(malformedPhoto.status, 503);
  assert.equal(
    ((await malformedPhoto.json()) as { code: string }).code,
    "GOOGLE_PLACES_UNAVAILABLE",
  );
});

test("provider failures are not cached", async () => {
  let attempts = 0;
  mockUpstream(async () => {
    attempts += 1;
    return attempts === 1
      ? new Response("private provider detail", { status: 500 })
      : autocompleteResponse("ChIJrecoveredPlace789");
  });

  const failed = await getAutocomplete("retry without error cache");
  assert.equal(failed.status, 503);
  const recovered = await getAutocomplete("retry without error cache");
  assert.equal(recovered.status, 200);
  assert.equal(attempts, 2);
});

test("the same 10-second signal also bounds provider response-body parsing", async () => {
  const timeoutDescriptor = Object.getOwnPropertyDescriptor(
    AbortSignal,
    "timeout",
  );
  let configuredTimeoutMs = 0;
  Object.defineProperty(AbortSignal, "timeout", {
    configurable: true,
    value: (milliseconds: number) => {
      configuredTimeoutMs = milliseconds;
      const controller = new AbortController();
      setTimeout(
        () =>
          controller.abort(
            new DOMException("simulated body timeout", "TimeoutError"),
          ),
        5,
      );
      return controller.signal;
    },
  });

  try {
    mockUpstream(async (_url, init) => {
      const body = new ReadableStream<Uint8Array>({
        start(controller) {
          init.signal?.addEventListener(
            "abort",
            () => controller.error(init.signal?.reason),
            { once: true },
          );
        },
      });
      return new Response(body, {
        headers: { "Content-Type": "application/json" },
      });
    });

    const response = await getAutocomplete("body timeout unique");
    assert.equal(response.status, 503);
    assert.equal(
      (await response.json() as { code: string }).code,
      "GOOGLE_PLACES_UNAVAILABLE",
    );
    assert.equal(configuredTimeoutMs, 10_000);
  } finally {
    if (timeoutDescriptor) {
      Object.defineProperty(AbortSignal, "timeout", timeoutDescriptor);
    }
  }
});

test("photo refresh and retry each use a timeout-bound server request", async () => {
  const originalName = "places/ChIJphotoRefresh789/photos/Photo_old";
  const freshName = "places/ChIJphotoRefresh789/photos/Photo_new";
  let detailsRequests = 0;
  mockUpstream(async (url) => {
    if (url.includes("/photos/Photo_old/media")) {
      return new Response("stale", { status: 400 });
    }
    if (url.endsWith("/places/ChIJphotoRefresh789")) {
      detailsRequests += 1;
      return detailsResponse(
        "ChIJphotoRefresh789",
        detailsRequests === 1 ? originalName : freshName,
      );
    }
    if (url.includes("/photos/Photo_new/media")) {
      return new Response(new Uint8Array([1, 2, 3]), {
        headers: { "Content-Type": "image/jpeg" },
      });
    }
    throw new Error(`Unexpected upstream URL: ${url}`);
  });

  // Seed the regular details cache with the old photo resource. The refresh
  // path must bypass this cache to discover and retry the current resource.
  const initialDetails = await getDetails("ChIJphotoRefresh789");
  assert.equal(initialDetails.status, 200);
  const response = await getPhoto(originalName);
  assert.equal(response.status, 200);
  assert.equal(upstreamCalls.length, 4);
  assert.equal(detailsRequests, 2);
  for (const call of upstreamCalls) assertTimedServerRequest(call);
});

test("valid Places operations share aggregate budgets across source IPs", async () => {
  const photoName = "places/ChIJaggregatePlace789/photos/Photo_aggregate";
  mockUpstream(async (url) => {
    if (url.endsWith("/places:autocomplete")) {
      return new Response(JSON.stringify({ suggestions: [] }), {
        headers: { "Content-Type": "application/json" },
      });
    }
    if (url.endsWith("/places/ChIJaggregatePlace789")) {
      return detailsResponse("ChIJaggregatePlace789", photoName);
    }
    if (url.includes("/photos/Photo_aggregate/media")) {
      return new Response(new Uint8Array([1]), {
        headers: { "Content-Type": "image/jpeg" },
      });
    }
    throw new Error(`Unexpected upstream URL: ${url}`);
  });
  sharedCounterStore.reset();

  const invalid = await getAutocomplete("ab", "10.50.1.1");
  assert.equal(invalid.status, 400);
  assert.equal(
    sharedCounterStore.calls.some((key) => key.includes("places:aggregate:")),
    false,
    "invalid input must not consume the shared provider budget",
  );

  assert.equal(
    (await getAutocomplete("aggregate cafe one", "10.50.1.1")).status,
    200,
  );
  assert.equal(
    (await getAutocomplete("aggregate cafe two", "10.50.1.2")).status,
    200,
  );
  assert.equal(
    (await getDetails("ChIJaggregatePlace789", "10.50.1.3")).status,
    200,
  );
  assert.equal((await getPhoto(photoName, "10.50.1.4")).status, 200);

  for (const category of [
    "places:aggregate:hourly:",
    "places:aggregate:daily:",
  ]) {
    const keys = sharedCounterStore.calls.filter((key) =>
      key.includes(category),
    );
    assert.equal(keys.length, 4, `${category} should count every valid route`);
    assert.equal(
      new Set(keys).size,
      1,
      `${category} should use one shared identity across different IPs`,
    );
  }
});

test("autocomplete, details, and photo have independent per-IP limits", async () => {
  mockUpstream(async (url) => {
    if (url.endsWith("/places:autocomplete")) {
      return new Response(JSON.stringify({ suggestions: [] }), {
        headers: { "Content-Type": "application/json" },
      });
    }
    if (url.endsWith("/places/ChIJrateLimitPlace123")) {
      return detailsResponse("ChIJrateLimitPlace123");
    }
    if (url.includes("/photos/Photo_rateLimit/media")) {
      return new Response(new Uint8Array([1]), {
        headers: { "Content-Type": "image/jpeg" },
      });
    }
    throw new Error(`Unexpected upstream URL: ${url}`);
  });

  const ip = "10.50.0.99";
  sharedCounterStore.reset();
  for (let i = 0; i < 30; i++) {
    const allowed = await getAutocomplete("rate limit test", ip);
    assert.notEqual(allowed.status, 429);
  }
  const autocompleteBlocked = await getAutocomplete("rate limit test", ip);
  assert.equal(autocompleteBlocked.status, 429);
  assert.ok(autocompleteBlocked.headers.get("retry-after"));

  // A full autocomplete bucket must not consume the details or photo budget.
  assert.notEqual((await getDetails("ChIJrateLimitPlace123", ip)).status, 429);
  for (let i = 1; i < 20; i++) {
    assert.notEqual(
      (await getDetails("ChIJrateLimitPlace123", ip)).status,
      429,
    );
  }
  const detailsBlocked = await getDetails("ChIJrateLimitPlace123", ip);
  assert.equal(detailsBlocked.status, 429);

  const photoName = "places/ChIJrateLimitPlace123/photos/Photo_rateLimit";
  for (let i = 0; i < 30; i++) {
    assert.notEqual((await getPhoto(photoName, ip)).status, 429);
  }
  const photoBlocked = await getPhoto(photoName, ip);
  assert.equal(photoBlocked.status, 429);

  assert.equal(
    sharedCounterStore.calls.length,
    31 + 21 + 31 + (30 + 20 + 30) * 2,
  );
  for (const [category, expected] of [
    ["places:autocomplete:", 31],
    ["places:details:", 21],
    ["places:photos:", 31],
    ["places:aggregate:hourly:", 80],
    ["places:aggregate:daily:", 80],
  ] as const) {
    assert.equal(
      sharedCounterStore.calls.filter((key) => key.includes(category)).length,
      expected,
      `${category} should increment exactly once for each request`,
    );
  }
});