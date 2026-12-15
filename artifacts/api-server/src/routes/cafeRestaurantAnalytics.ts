import { Router, type IRouter, type Request, type Response } from "express";
import {
  GetCafeRestaurantAnalyticsQueryParams,
  GetCafeRestaurantAnalyticsResponse,
  RecordPublicCafeAnalyticsEventBody,
  RecordPublicCafeAnalyticsEventParams,
  RecordPublicCafeAnalyticsEventResponse,
  UpdateCafeRestaurantAnalyticsSettingsBody,
  UpdateCafeRestaurantAnalyticsSettingsParams,
  UpdateCafeRestaurantAnalyticsSettingsResponse,
} from "@workspace/api-zod";
import { requireCafeAuth } from "../middlewares/requireAuth";
import { rateLimit } from "../middlewares/rateLimit";
import {
  CafeForbiddenError,
  CafeInvalidInputError,
  CafeNotFoundError,
} from "../services/cafeRestaurantService";
import {
  CafeAnalyticsSchemaNotReadyError,
} from "../services/cafeRestaurantAnalyticsSchemaReadiness";
import {
  getCafeAnalyticsDashboard,
  recordPublicCafeAnalyticsEvent,
  updateCafeAnalyticsSettings,
} from "../services/cafeRestaurantAnalyticsService";

const router: IRouter = Router();

const publicAnalyticsEventLimit = rateLimit({
  category: "cafe-analytics:public-event",
  windowMs: 60_000,
  max: 120,
  identity: (req) =>
    `${String(req.params.slug ?? "unknown")}:${req.ip ?? req.socket.remoteAddress ?? "unknown"}`,
});

function noStore(_req: Request, res: Response, next: () => void) {
  res.setHeader("Cache-Control", "no-store, private, max-age=0");
  res.setHeader("Pragma", "no-cache");
  res.setHeader("Expires", "0");
  next();
}

function sendError(res: Response, error: unknown) {
  if (error instanceof CafeAnalyticsSchemaNotReadyError) {
    res.status(503).json({ success: false, code: error.code, message: error.message });
    return;
  }
  if (error instanceof CafeForbiddenError) {
    res.status(403).json({ success: false, code: "CAFE_FORBIDDEN", message: error.message });
    return;
  }
  if (error instanceof CafeNotFoundError) {
    res.status(404).json({ success: false, code: "NOT_FOUND", message: error.message });
    return;
  }
  if (error instanceof CafeInvalidInputError) {
    res.status(400).json({ success: false, code: "INVALID_INPUT", message: error.message });
    return;
  }
  throw error;
}

router.get(
  "/cafe-restaurant/analytics",
  requireCafeAuth,
  noStore,
  async (req, res) => {
    const query = GetCafeRestaurantAnalyticsQueryParams.safeParse(req.query);
    if (!query.success) {
      res.status(400).json({
        success: false,
        code: "INVALID_QUERY",
        message: query.error.message,
      });
      return;
    }
    try {
      const dashboard = await getCafeAnalyticsDashboard(
        query.data.profileId,
        {
          days: query.data.days,
          startDate: query.data.startDate,
          endDate: query.data.endDate,
        },
        req.appUser!,
      );
      res.json(GetCafeRestaurantAnalyticsResponse.parse(dashboard));
    } catch (error) {
      sendError(res, error);
    }
  },
);

router.put(
  "/cafe-restaurant/profiles/:profileId/analytics/settings",
  requireCafeAuth,
  noStore,
  async (req, res) => {
    const params = UpdateCafeRestaurantAnalyticsSettingsParams.safeParse(req.params);
    const body = UpdateCafeRestaurantAnalyticsSettingsBody.safeParse(req.body);
    if (!params.success || !body.success) {
      res.status(400).json({
        success: false,
        code: "INVALID_BODY",
        message: !params.success
          ? params.error.message
          : body.success
            ? "Invalid input."
            : body.error.message,
      });
      return;
    }
    try {
      const updated = await updateCafeAnalyticsSettings(
        params.data.profileId,
        body.data.enabled,
        req.appUser!,
      );
      res.json(UpdateCafeRestaurantAnalyticsSettingsResponse.parse(updated));
    } catch (error) {
      sendError(res, error);
    }
  },
);

router.post(
  "/public/cafes/:slug/analytics/events",
  noStore,
  publicAnalyticsEventLimit,
  async (req, res) => {
    const params = RecordPublicCafeAnalyticsEventParams.safeParse(req.params);
    const body = RecordPublicCafeAnalyticsEventBody.safeParse(req.body);
    if (!params.success || !body.success) {
      res.status(400).json({
        success: false,
        code: "INVALID_BODY",
        message: !params.success
          ? params.error.message
          : body.success
            ? "Invalid analytics event."
            : body.error.message,
      });
      return;
    }
    try {
      const result = await recordPublicCafeAnalyticsEvent(params.data.slug, {
        eventType: body.data.eventType,
        dimension: body.data.dimension ?? null,
      });
      res.status(202).json(RecordPublicCafeAnalyticsEventResponse.parse(result));
    } catch (error) {
      sendError(res, error);
    }
  },
);

export default router;
