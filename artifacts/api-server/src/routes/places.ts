import { Router, type IRouter, type Request, type Response } from "express";
import {
  AutocompletePlacesResponse,
  GetPlaceDetailsResponse,
} from "@workspace/api-zod";
import {
  GoogleBusinessLookupError,
  autocompletePlaces,
  fetchPlacePhoto,
  getPlaceDetails,
  isValidGooglePlaceId,
} from "../services/googleBusinessService";
import { rateLimit } from "../middlewares/rateLimit";
import { logger } from "../lib/logger";

const router: IRouter = Router();

/** Every route here is intentionally public: business search happens on the
 * marketing/registration flow, before any account or auth token exists. The
 * Google Maps API key stays server-side in googleBusinessService.ts.
 *
 * These unauthenticated paid-API proxies use per-IP limits and shared
 * aggregate ceilings to block abuse while staying invisible to normal typing
 * (the client already debounces input and requires 3+ characters for
 * autocomplete). */
const placesAutocompleteRateLimit = rateLimit({
  category: "places:autocomplete",
  windowMs: 60 * 1000,
  max: 30,
});
const placesDetailsRateLimit = rateLimit({
  category: "places:details",
  windowMs: 60 * 1000,
  max: 20,
});
const placesPhotoRateLimit = rateLimit({
  category: "places:photos",
  windowMs: 60 * 1000,
  max: 30,
});
// Shared ceilings bound provider use even when callers distribute requests
// across many source IPs. The hourly limit controls bursts; the daily limit
// provides a hard aggregate cap on public Places operations.
const placesAggregateHourlyRateLimit = rateLimit({
  category: "places:aggregate:hourly",
  windowMs: 60 * 60 * 1000,
  max: 1_000,
  identity: () => "all-public-places",
});
const placesAggregateDailyRateLimit = rateLimit({
  category: "places:aggregate:daily",
  windowMs: 24 * 60 * 60 * 1000,
  max: 10_000,
  identity: () => "all-public-places",
});

async function consumePlacesAggregateBudget(
  req: Request,
  res: Response,
): Promise<boolean> {
  for (const limiter of [
    placesAggregateHourlyRateLimit,
    placesAggregateDailyRateLimit,
  ]) {
    let allowed = false;
    await limiter(req, res, () => {
      allowed = true;
    });
    if (!allowed) return false;
  }
  return true;
}

function sendUnavailable(res: Response, operation: string, error: unknown) {
  logger.error(
    {
      operation,
      errorName:
        error && typeof error === "object" && "name" in error
          ? String((error as { name: unknown }).name)
          : "UnknownError",
    },
    "Google Places route failed",
  );
  res.status(503).json({
    success: false,
    code: "GOOGLE_PLACES_UNAVAILABLE",
    message: "Google Places is temporarily unavailable. Please try again.",
  });
}

function sendInvalidQuery(res: Response, message: string) {
  res.status(400).json({
    success: false,
    code: "INVALID_QUERY",
    message,
  });
}

router.get(
  "/places/autocomplete",
  placesAutocompleteRateLimit,
  async (req, res) => {
    const rawInput =
      typeof req.query.input === "string" ? req.query.input : "";
    const input = rawInput.trim();
    if (input.length < 3 || input.length > 120) {
      sendInvalidQuery(res, "Input must contain 3 to 120 characters.");
      return;
    }
    if (!(await consumePlacesAggregateBudget(req, res))) return;

    try {
      const suggestions = await autocompletePlaces(input);
      res.json(AutocompletePlacesResponse.parse({ suggestions }));
    } catch (err) {
      if (err instanceof GoogleBusinessLookupError && err.status === 400) {
        sendInvalidQuery(res, "Invalid autocomplete input.");
        return;
      }
      sendUnavailable(res, "autocomplete", err);
    }
  },
);

router.get(
  "/places/details/:placeId",
  placesDetailsRateLimit,
  async (req, res) => {
    const raw = req.params.placeId;
    const placeId = Array.isArray(raw) ? raw[0] : raw;
    if (!isValidGooglePlaceId(placeId)) {
      sendInvalidQuery(res, "Invalid place ID.");
      return;
    }
    if (!(await consumePlacesAggregateBudget(req, res))) return;

    try {
      const details = await getPlaceDetails(placeId);
      res.json(GetPlaceDetailsResponse.parse(details));
    } catch (err) {
      if (err instanceof GoogleBusinessLookupError && err.status === 400) {
        sendInvalidQuery(res, "Invalid place ID.");
        return;
      }
      sendUnavailable(res, "details", err);
    }
  },
);

router.get("/places/photo", placesPhotoRateLimit, async (req, res) => {
  const name = typeof req.query.name === "string" ? req.query.name : "";
  const rawWidth =
    typeof req.query.maxWidthPx === "string"
      ? Number(req.query.maxWidthPx)
      : 800;
  const maxWidthPx = Number.isFinite(rawWidth)
    ? Math.min(1600, Math.max(96, Math.round(rawWidth)))
    : 800;

  if (!name) {
    sendInvalidQuery(res, "Invalid photo reference.");
    return;
  }
  if (!(await consumePlacesAggregateBudget(req, res))) return;

  try {
    const { contentType, data } = await fetchPlacePhoto(name, maxWidthPx);
    res.setHeader("Cache-Control", "public, max-age=86400");
    res.setHeader("Content-Type", contentType);
    res.send(data);
  } catch (err) {
    if (err instanceof GoogleBusinessLookupError && err.status === 400) {
      sendInvalidQuery(res, "Invalid photo reference.");
      return;
    }
    sendUnavailable(res, "photo", err);
  }
});

export default router;
