import { Router, type IRouter, type Request, type Response } from "express";
import {
  GeneratePublicCafeReviewDraftBody,
  GeneratePublicCafeReviewDraftParams,
  GeneratePublicCafeReviewDraftResponse,
  GetCafeEngagementManagementParams,
  GetCafeEngagementManagementResponse,
  GetPublicCafeEngagementParams,
  GetPublicCafeEngagementResponse,
  GetPublicCafeOffersParams,
  GetPublicCafeOffersResponse,
  GetPublicCafeReviewSettingsParams,
  GetPublicCafeReviewSettingsResponse,
  GetPublicCafeWifiCredentialParams,
  GetPublicCafeWifiCredentialResponse,
  UpdateCafeEngagementManagementBody,
  UpdateCafeEngagementManagementParams,
  UpdateCafeEngagementManagementResponse,
} from "@workspace/api-zod";
import { requireCafeAuth } from "../middlewares/requireAuth";
import { rateLimit } from "../middlewares/rateLimit";
import { lifetimeGlobalRateLimit } from "../middlewares/lifetimeReviewLimit";
import { hasAccountLifetimeReviews } from "../services/productEntitlementService";
import {
  AIGenerationError,
} from "../services/aiService";
import {
  PublicReviewUsageLimitError,
} from "../services/publicReviewUsageService";
import {
  OrganizationQuotaExhaustedError,
  PublicCampaignNotFoundError,
  PublicReviewUsageAccountUnavailableError,
  RegenerationLimitReachedError,
  SessionCampaignMismatchError,
  generatePublicCafeReview,
} from "../services/publicReviewService";
import {
  CafeConflictError,
  CafeForbiddenError,
  CafeInvalidInputError,
  CafeNotFoundError,
} from "../services/cafeRestaurantService";
import {
  CafeEngagementSchemaNotReadyError,
} from "../services/cafeRestaurantEngagementSchemaReadiness";
import {
  CafeReviewDraftUnavailableError,
  getCafeEngagementManagement,
  getPublicCafeEngagement,
  getPublicCafeOffers,
  getPublicCafeReviewSettings,
  getPublicCafeWifiCredential,
  updateCafeEngagementManagement,
  validatePublicCafeReviewSelection,
} from "../services/cafeRestaurantEngagementService";
import { runCafeOperationWithAuthoritativeAnalytics } from "../services/cafeRestaurantAnalyticsService";

const router: IRouter = Router();

const guestReadLimit = rateLimit({
  category: "cafe-engagement:public-read",
  windowMs: 60_000,
  max: 60,
});
const wifiCredentialLimit = rateLimit({
  category: "cafe-engagement:wifi-credential",
  windowMs: 60_000,
  max: 12,
});
const cafeReviewGenerateLimit = rateLimit({
  category: "cafe-engagement:review-generate",
  windowMs: 60_000,
  max: 10,
});

function noStore(_req: Request, res: Response, next: () => void) {
  res.setHeader("Cache-Control", "no-store, private, max-age=0");
  res.setHeader("Pragma", "no-cache");
  res.setHeader("Expires", "0");
  next();
}

function slugParam(req: Request): string {
  const raw = req.params.slug;
  return Array.isArray(raw) ? raw[0] : raw;
}

function sendError(res: Response, error: unknown) {
  if (error instanceof CafeEngagementSchemaNotReadyError) {
    res.status(503).json({ success: false, code: error.code, message: error.message });
    return;
  }
  if (error instanceof CafeForbiddenError) {
    res.status(403).json({ success: false, code: "CAFE_FORBIDDEN", message: error.message });
    return;
  }
  if (error instanceof CafeReviewDraftUnavailableError) {
    res.status(403).json({ success: false, code: "AI_DRAFTING_UNAVAILABLE", message: error.message });
    return;
  }
  if (error instanceof CafeNotFoundError) {
    res.status(404).json({ success: false, code: "NOT_FOUND", message: error.message });
    return;
  }
  if (error instanceof PublicCampaignNotFoundError) {
    res.status(404).json({ success: false, code: "NOT_FOUND", message: "Cafe review utility is unavailable." });
    return;
  }
  if (error instanceof CafeConflictError) {
    res.status(409).json({ success: false, code: "CAFE_CONFLICT", message: error.message });
    return;
  }
  if (error instanceof CafeInvalidInputError) {
    res.status(400).json({ success: false, code: "INVALID_INPUT", message: error.message });
    return;
  }
  if (error instanceof RegenerationLimitReachedError) {
    res.status(429).json({
      success: false,
      code: "REGENERATION_LIMIT_REACHED",
      message: "The review draft limit for this visit has been reached.",
    });
    return;
  }
  if (error instanceof SessionCampaignMismatchError) {
    res.status(409).json({
      success: false,
      code: "SESSION_CAMPAIGN_MISMATCH",
      message: "Start a new review draft session for this Cafe.",
    });
    return;
  }
  if (error instanceof OrganizationQuotaExhaustedError) {
    res.status(429).json({
      success: false,
      code: "AI_QUOTA_EXHAUSTED",
      message: "Review drafting is temporarily unavailable. You can still write your own review.",
    });
    return;
  }
  if (error instanceof PublicReviewUsageLimitError) {
    res.status(error.status).json({ success: false, code: error.code, message: error.message });
    return;
  }
  if (error instanceof PublicReviewUsageAccountUnavailableError) {
    res.status(503).json({
      success: false,
      code: "AI_DRAFTING_UNAVAILABLE",
      message: "Review drafting is temporarily unavailable. You can still write your review directly on Google.",
    });
    return;
  }
  if (error instanceof AIGenerationError) {
    res.status(503).json({
      success: false,
      code: "AI_GENERATION_FAILED",
      message: "Review drafting failed. You can still write your own review.",
      retryable: true,
    });
    return;
  }
  throw error;
}

router.get(
  "/cafe-restaurant/profiles/:profileId/engagement",
  requireCafeAuth,
  async (req, res) => {
    const params = GetCafeEngagementManagementParams.safeParse(req.params);
    if (!params.success) {
      res.status(400).json({ success: false, code: "INVALID_PARAMS", message: params.error.message });
      return;
    }
    try {
      res.json(GetCafeEngagementManagementResponse.parse(
        await getCafeEngagementManagement(params.data.profileId, req.appUser!),
      ));
    } catch (error) {
      sendError(res, error);
    }
  },
);

router.put(
  "/cafe-restaurant/profiles/:profileId/engagement",
  requireCafeAuth,
  async (req, res) => {
    const params = UpdateCafeEngagementManagementParams.safeParse(req.params);
    const body = UpdateCafeEngagementManagementBody.safeParse(req.body);
    if (!params.success || !body.success) {
      res.status(400).json({
        success: false,
        code: "INVALID_BODY",
        message: !params.success ? params.error.message : body.success ? "Invalid input." : body.error.message,
      });
      return;
    }
    try {
      res.json(UpdateCafeEngagementManagementResponse.parse(
        await updateCafeEngagementManagement(params.data.profileId, body.data, req.appUser!),
      ));
    } catch (error) {
      sendError(res, error);
    }
  },
);

router.get(
  "/public/cafes/:slug/engagement",
  guestReadLimit,
  async (req, res) => {
    const params = GetPublicCafeEngagementParams.safeParse(req.params);
    if (!params.success) {
      res.status(400).json({ success: false, code: "INVALID_PARAMS", message: params.error.message });
      return;
    }
    try {
      res.json(GetPublicCafeEngagementResponse.parse(await getPublicCafeEngagement(slugParam(req))));
    } catch (error) {
      sendError(res, error);
    }
  },
);

router.get(
  "/public/cafes/:slug/wifi/credential",
  noStore,
  wifiCredentialLimit,
  async (req, res) => {
    const params = GetPublicCafeWifiCredentialParams.safeParse(req.params);
    if (!params.success) {
      res.status(400).json({ success: false, code: "INVALID_PARAMS", message: params.error.message });
      return;
    }
    try {
      res.json(GetPublicCafeWifiCredentialResponse.parse(
        await getPublicCafeWifiCredential(slugParam(req)),
      ));
    } catch (error) {
      sendError(res, error);
    }
  },
);

router.get(
  "/public/cafes/:slug/reviews",
  guestReadLimit,
  async (req, res) => {
    const params = GetPublicCafeReviewSettingsParams.safeParse(req.params);
    if (!params.success) {
      res.status(400).json({ success: false, code: "INVALID_PARAMS", message: params.error.message });
      return;
    }
    try {
      res.json(GetPublicCafeReviewSettingsResponse.parse(
        await getPublicCafeReviewSettings(slugParam(req)),
      ));
    } catch (error) {
      sendError(res, error);
    }
  },
);

router.post(
  "/public/cafes/:slug/reviews",
  cafeReviewGenerateLimit,
  async (req, res) => {
    const params = GeneratePublicCafeReviewDraftParams.safeParse(req.params);
    const body = GeneratePublicCafeReviewDraftBody.safeParse(req.body);
    if (!params.success || !body.success) {
      res.status(400).json({
        success: false,
        code: "INVALID_BODY",
        message: !params.success ? params.error.message : body.success ? "Invalid input." : body.error.message,
      });
      return;
    }
    try {
      const { cafe, keywords } = await validatePublicCafeReviewSelection(
        slugParam(req),
        body.data.productServiceKeywordIds,
        body.data.experienceKeywordIds,
      );
      const lifetime = await hasAccountLifetimeReviews(cafe.usageAccountId);
      if (lifetime) {
        let allowed = false;
        await lifetimeGlobalRateLimit(req, res, () => { allowed = true; });
        if (!allowed) return;
      }
      const result = await runCafeOperationWithAuthoritativeAnalytics(
        slugParam(req),
        "review_draft_generated",
        () =>
          generatePublicCafeReview(
            { ...cafe, lifetime },
            body.data.sessionId,
            keywords,
            {
              rating: body.data.rating,
              tone: "WARM",
              language: cafe.defaultLanguage,
              mentionDetail: body.data.note ?? null,
              promptProfile: "CAFE_FACTUAL",
            },
          ),
      );
      res.json(GeneratePublicCafeReviewDraftResponse.parse(result));
    } catch (error) {
      sendError(res, error);
    }
  },
);

router.get(
  "/public/cafes/:slug/offers",
  guestReadLimit,
  async (req, res) => {
    const params = GetPublicCafeOffersParams.safeParse(req.params);
    if (!params.success) {
      res.status(400).json({ success: false, code: "INVALID_PARAMS", message: params.error.message });
      return;
    }
    try {
      res.json(GetPublicCafeOffersResponse.parse(await getPublicCafeOffers(slugParam(req))));
    } catch (error) {
      sendError(res, error);
    }
  },
);

export default router;
