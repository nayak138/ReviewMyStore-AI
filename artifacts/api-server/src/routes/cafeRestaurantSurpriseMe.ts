import { randomUUID } from "node:crypto";
import { Router, type IRouter, type Request, type Response } from "express";
import {
  CreatePublicCafeSurpriseMeRecommendationBody,
  CreatePublicCafeSurpriseMeRecommendationParams,
  CreatePublicCafeSurpriseMeRecommendationResponse,
  GetCafeSurpriseMeSettingsParams,
  GetCafeSurpriseMeSettingsResponse,
  GetPublicCafeSurpriseMeSettingsParams,
  GetPublicCafeSurpriseMeSettingsResponse,
  RevalidatePublicCafeSurpriseMeRecommendationBody,
  RevalidatePublicCafeSurpriseMeRecommendationParams,
  RevalidatePublicCafeSurpriseMeRecommendationResponse,
  UpdateCafeSurpriseMeSettingsBody,
  UpdateCafeSurpriseMeSettingsParams,
  UpdateCafeSurpriseMeSettingsResponse,
} from "@workspace/api-zod";
import { requireCafeAuth } from "../middlewares/requireAuth";
import { rateLimit } from "../middlewares/rateLimit";
import {
  CafeConflictError,
  CafeForbiddenError,
  CafeInvalidInputError,
  CafeNotFoundError,
} from "../services/cafeRestaurantService";
import {
  CafeSurpriseMeSchemaNotReadyError,
  CAFE_SURPRISE_ME_SCHEMA_NOT_READY_CODE,
} from "../services/cafeSurpriseMeSchemaReadiness";
import {
  CafeSurpriseMeCacheUnavailableError,
} from "../services/cafeSurpriseMeCache";
import {
  CafeSurpriseMeQuotaError,
} from "../services/cafeSurpriseMeUsage";
import {
  createCafeSurpriseMeRecommendation,
  revalidateCafeSurpriseMeRecommendation,
} from "../services/cafeSurpriseMeService";
import {
  getCafeSurpriseMeManagement,
  getPublicCafeSurpriseMeSettings,
  updateCafeSurpriseMeSettings,
} from "../services/cafeSurpriseMeData";
import { runCafeOperationWithAuthoritativeAnalytics } from "../services/cafeRestaurantAnalyticsService";

const router: IRouter = Router();
const WINDOW_MS = 10 * 60_000;
const SESSION_COOKIE = "surprise_me_session";
const SESSION_MAX_AGE_SECONDS = 60 * 60 * 24 * 30;

function configuredLimit(name: string, fallback: number): number {
  const value = Number(process.env[name]);
  return Number.isSafeInteger(value) && value >= 1 && value <= 100_000
    ? value
    : fallback;
}

function readCookie(req: Request, name: string): string | null {
  const header = req.headers.cookie;
  if (!header) return null;
  for (const entry of header.split(";")) {
    const [key, ...parts] = entry.trim().split("=");
    if (key !== name) continue;
    const value = parts.join("=");
    return /^[A-Za-z0-9-]{36}$/.test(value) ? value : null;
  }
  return null;
}

function ensureAnonymousSession(req: Request, res: Response, next: () => void) {
  const current = readCookie(req, SESSION_COOKIE);
  const session = current ?? randomUUID();
  res.locals.surpriseMeSessionId = session;
  if (!current) {
    const secure = process.env.NODE_ENV === "production" ? "; Secure" : "";
    res.append(
      "Set-Cookie",
      `${SESSION_COOKIE}=${session}; Path=/api; HttpOnly; SameSite=Lax; Max-Age=${SESSION_MAX_AGE_SECONDS}${secure}`,
    );
  }
  next();
}

const publicIpLimit = rateLimit({
  category: "cafe-surprise-me-ip",
  windowMs: WINDOW_MS,
  max: configuredLimit("SURPRISE_ME_SHARED_IP_REQUESTS_PER_10_MIN", 30),
});
const publicRestaurantLimit = rateLimit({
  category: "cafe-surprise-me-restaurant",
  windowMs: WINDOW_MS,
  max: configuredLimit("SURPRISE_ME_RESTAURANT_REQUESTS_PER_10_MIN", 150),
  identity: (req) =>
    `${String(req.params.slug ?? "unknown")}:${req.ip ?? "unknown"}`,
});
const publicSessionLimit = rateLimit({
  category: "cafe-surprise-me-session",
  windowMs: WINDOW_MS,
  max: 5,
  identity: (req) =>
    readCookie(req, SESSION_COOKIE) ??
    `no-cookie:${req.ip ?? req.socket.remoteAddress ?? "unknown"}`,
});
const settingsReadLimit = rateLimit({
  category: "cafe-surprise-me-settings",
  windowMs: WINDOW_MS,
  max: 60,
});

function sendError(res: Response, error: unknown) {
  if (error instanceof CafeSurpriseMeSchemaNotReadyError) {
    res.status(503).json({
      success: false,
      code: CAFE_SURPRISE_ME_SCHEMA_NOT_READY_CODE,
      message: error.message,
    });
    return;
  }
  if (error instanceof CafeSurpriseMeCacheUnavailableError) {
    res.status(503).json({
      success: false,
      code: error.code,
      message: error.message,
    });
    return;
  }
  if (error instanceof CafeSurpriseMeQuotaError) {
    res.status(429).json({
      success: false,
      code: error.code,
      message: error.message,
    });
    return;
  }
  if (error instanceof CafeForbiddenError) {
    res.status(403).json({
      success: false,
      code: "CAFE_FORBIDDEN",
      message: error.message,
    });
    return;
  }
  if (error instanceof CafeNotFoundError) {
    res.status(404).json({
      success: false,
      code: "NOT_FOUND",
      message: error.message,
    });
    return;
  }
  if (error instanceof CafeConflictError) {
    res.status(409).json({
      success: false,
      code: "CAFE_CONFLICT",
      message: error.message,
    });
    return;
  }
  if (error instanceof CafeInvalidInputError) {
    res.status(400).json({
      success: false,
      code: "INVALID_INPUT",
      message: error.message,
    });
    return;
  }
  res.status(500).json({
    success: false,
    code: "SURPRISE_ME_INTERNAL_ERROR",
    message: "Surprise Me is temporarily unavailable.",
  });
}

function parse<T>(
  schema: {
    safeParse: (
      input: unknown,
    ) =>
      | { success: true; data: T }
      | { success: false; error: { message: string } };
  },
  input: unknown,
  res: Response,
  label: "params" | "body",
): T | null {
  const parsed = schema.safeParse(input);
  if (!parsed.success) {
    res.status(400).json({
      success: false,
      code: label === "params" ? "INVALID_PARAMS" : "INVALID_BODY",
      message:
        label === "body"
          ? "Review the supplied Surprise Me choices."
          : parsed.error.message,
    });
    return null;
  }
  return parsed.data;
}

router.get(
  "/cafe-restaurant/profiles/:profileId/surprise-me",
  requireCafeAuth,
  async (req, res) => {
    const params = parse(
      GetCafeSurpriseMeSettingsParams,
      req.params,
      res,
      "params",
    );
    if (!params) return;
    try {
      res.json(
        GetCafeSurpriseMeSettingsResponse.parse(
          await getCafeSurpriseMeManagement(params.profileId, req.appUser!),
        ),
      );
    } catch (error) {
      sendError(res, error);
    }
  },
);

router.put(
  "/cafe-restaurant/profiles/:profileId/surprise-me",
  requireCafeAuth,
  async (req, res) => {
    const params = parse(
      UpdateCafeSurpriseMeSettingsParams,
      req.params,
      res,
      "params",
    );
    const body = parse(
      UpdateCafeSurpriseMeSettingsBody,
      req.body,
      res,
      "body",
    );
    if (!params || !body) return;
    try {
      res.json(
        UpdateCafeSurpriseMeSettingsResponse.parse(
          await updateCafeSurpriseMeSettings(
            params.profileId,
            req.appUser!,
            body,
          ),
        ),
      );
    } catch (error) {
      sendError(res, error);
    }
  },
);

router.get(
  "/public/cafes/:slug/surprise-me/settings",
  ensureAnonymousSession,
  settingsReadLimit,
  async (req, res) => {
    const params = parse(
      GetPublicCafeSurpriseMeSettingsParams,
      req.params,
      res,
      "params",
    );
    if (!params) return;
    try {
      res.json(
        GetPublicCafeSurpriseMeSettingsResponse.parse(
          await getPublicCafeSurpriseMeSettings(params.slug),
        ),
      );
    } catch (error) {
      sendError(res, error);
    }
  },
);

router.post(
  "/public/cafes/:slug/surprise-me/recommendations",
  ensureAnonymousSession,
  publicIpLimit,
  publicRestaurantLimit,
  publicSessionLimit,
  async (req, res) => {
    const params = parse(
      CreatePublicCafeSurpriseMeRecommendationParams,
      req.params,
      res,
      "params",
    );
    const body = parse(
      CreatePublicCafeSurpriseMeRecommendationBody,
      req.body,
      res,
      "body",
    );
    if (!params || !body) return;
    try {
      const result = await runCafeOperationWithAuthoritativeAnalytics(
        params.slug,
        "surprise_result",
        () =>
          createCafeSurpriseMeRecommendation(
            params.slug,
            body,
            res.locals.surpriseMeSessionId,
          ),
        (recommendation) => recommendation.status === "RECOMMENDED",
      );
      res.json(
        CreatePublicCafeSurpriseMeRecommendationResponse.parse(result),
      );
    } catch (error) {
      sendError(res, error);
    }
  },
);

router.post(
  "/public/cafes/:slug/surprise-me/revalidate",
  ensureAnonymousSession,
  publicIpLimit,
  publicRestaurantLimit,
  async (req, res) => {
    const params = parse(
      RevalidatePublicCafeSurpriseMeRecommendationParams,
      req.params,
      res,
      "params",
    );
    const body = parse(
      RevalidatePublicCafeSurpriseMeRecommendationBody,
      req.body,
      res,
      "body",
    );
    if (!params || !body) return;
    try {
      res.json(
        RevalidatePublicCafeSurpriseMeRecommendationResponse.parse(
          await revalidateCafeSurpriseMeRecommendation(
            params.slug,
            body.recommendationToken,
            body.request,
            res.locals.surpriseMeSessionId,
          ),
        ),
      );
    } catch (error) {
      sendError(res, error);
    }
  },
);

export default router;
