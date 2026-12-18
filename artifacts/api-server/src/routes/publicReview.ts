import { Router, type IRouter, type Request } from "express";
import {
  GeneratePublicReviewBody,
  GeneratePublicReviewResponse,
  GetPublicReviewPageResponse,
  SubmitPrivateFeedbackBody,
  SubmitPrivateFeedbackResponse,
  TrackGoogleRedirectBody,
  TrackCustomerActionBody,
} from "@workspace/api-zod";
import {
  PublicCampaignNotFoundError,
  OrganizationQuotaExhaustedError,
  RegenerationLimitReachedError,
  SessionCampaignMismatchError,
  generatePublicReview,
  getPublicReviewPage,
  trackCustomerAction,
  trackGoogleRedirect,
} from "../services/publicReviewService";
import {
  InvalidFeedbackRatingError,
  submitPrivateFeedback,
} from "../services/privateFeedbackService";
import { requestMeta } from "../services/scanEventService";
import { AIGenerationError } from "../services/aiService";
import { rateLimit } from "../middlewares/rateLimit";
import { BusinessUsageLimitError } from "../services/businessUsageService";
import { PublicReviewUsageLimitError } from "../services/publicReviewUsageService";
import { PublicReviewUsageAccountUnavailableError } from "../services/publicReviewService";
import { logger } from "../lib/logger";
import { hasLifetimeReviewSlug } from "../services/productEntitlementService";

const router: IRouter = Router();

/** Per-IP rate limits for public review routes.
 * All endpoints are unauthenticated and track real user activity;
 * a generous-but-bounded limit stops bots from inflating analytics or
 * abusing the AI generation call without affecting genuine visitors. */
const reviewPageRateLimit = rateLimit({
  category: "public-review:page",
  windowMs: 60 * 1000,
  max: 30,
});
const generateRateLimit = rateLimit({
  category: "public-review:generate",
  windowMs: 60 * 1000,
  max: 10,
});
// Shared, fail-closed safety budget for the new quota-free paid review flow.
// This is an aggregate anti-abuse ceiling, not a monthly per-buyer allowance.
const lifetimeGlobalRateLimit = rateLimit({
  category: "public-review:lifetime-global", windowMs: 86400_000,
  max: 10000, identity: () => "all",
});
const googleRedirectRateLimit = rateLimit({
  category: "public-review:google-redirect",
  windowMs: 60 * 1000,
  max: 20,
});
const customerActionRateLimit = rateLimit({
  category: "public-review:customer-action",
  windowMs: 60 * 1000,
  max: 20,
});
const feedbackRateLimit = rateLimit({
  category: "public-review:private-feedback",
  windowMs: 60 * 1000,
  max: 5,
});

function slugParam(req: Request, name: string): string {
  const raw = req.params[name];
  return Array.isArray(raw) ? raw[0] : raw;
}

router.get(
  "/public/review/:businessSlug/:campaignSlug",
  reviewPageRateLimit,
  async (req, res) => {
    try {
      const page = await getPublicReviewPage(
        slugParam(req, "businessSlug"),
        slugParam(req, "campaignSlug"),
      );
      res.json(GetPublicReviewPageResponse.parse(page));
    } catch (err) {
      if (err instanceof PublicCampaignNotFoundError) {
        res.status(404).json({
          success: false,
          code: "NOT_FOUND",
          message: err.message,
        });
        return;
      }
      throw err;
    }
  },
);

router.post(
  "/public/review/:businessSlug/:campaignSlug/generate",
  generateRateLimit,
  async (req, res, next) => {
    if (await hasLifetimeReviewSlug(slugParam(req, "businessSlug"))) {
      await lifetimeGlobalRateLimit(req, res, next);
    } else next();
  },
  async (req, res) => {
    const parsed = GeneratePublicReviewBody.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({
        success: false,
        code: "INVALID_BODY",
        message: parsed.error.message,
      });
      return;
    }

    try {
      const result = await generatePublicReview(
        slugParam(req, "businessSlug"),
        slugParam(req, "campaignSlug"),
        parsed.data.sessionId,
        parsed.data.keywords,
        {
          rating: parsed.data.rating,
          tone: parsed.data.tone,
          language: parsed.data.language,
          mentionDetail: parsed.data.mentionDetail,
          customerName: parsed.data.customerName,
          occasion: parsed.data.occasion,
        },
        requestMeta(req),
      );
      res.json(GeneratePublicReviewResponse.parse(result));
    } catch (err) {
      if (err instanceof PublicCampaignNotFoundError) {
        res.status(404).json({
          success: false,
          code: "NOT_FOUND",
          message: err.message,
        });
        return;
      }
      if (err instanceof RegenerationLimitReachedError) {
        res.status(429).json({
          success: false,
          code: "REGENERATION_LIMIT_REACHED",
          message: err.message,
        });
        return;
      }
      if (err instanceof SessionCampaignMismatchError) {
        res.status(409).json({
          success: false,
          code: "SESSION_CAMPAIGN_MISMATCH",
          message: "Start a new review session for this campaign.",
        });
        return;
      }
      if (err instanceof OrganizationQuotaExhaustedError) {
        res.status(429).json({
          success: false,
          code: "AI_QUOTA_EXHAUSTED",
          message: "This review service is temporarily unavailable.",
        });
        return;
      }
      if (err instanceof BusinessUsageLimitError) {
        res.status(err.status).json({
          success: false,
          code: err.code,
          message: err.message,
        });
        return;
      }
      if (err instanceof PublicReviewUsageLimitError) {
        res.status(err.status).json({
          success: false,
          code: err.code,
          message: err.message,
        });
        return;
      }
      if (err instanceof PublicReviewUsageAccountUnavailableError) {
        res.status(503).json({
          success: false,
          code: "AI_DRAFTING_UNAVAILABLE",
          message: "Review generation is temporarily unavailable.",
        });
        return;
      }
      if (err instanceof AIGenerationError) {
        res.status(503).json({
          success: false,
          code: "AI_GENERATION_FAILED",
          message: "Review generation failed. Please try again.",
          retryable: true,
        });
        return;
      }
      throw err;
    }
  },
);

router.post(
  "/public/review/:businessSlug/:campaignSlug/feedback",
  feedbackRateLimit,
  async (req, res) => {
    const parsed = SubmitPrivateFeedbackBody.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({
        success: false,
        code: "INVALID_BODY",
        message: parsed.error.message,
      });
      return;
    }

    try {
      await submitPrivateFeedback(
        slugParam(req, "businessSlug"),
        slugParam(req, "campaignSlug"),
        parsed.data,
      );
      res
        .status(201)
        .json(SubmitPrivateFeedbackResponse.parse({ success: true }));
    } catch (err) {
      if (err instanceof PublicCampaignNotFoundError) {
        res.status(404).json({
          success: false,
          code: "NOT_FOUND",
          message: err.message,
        });
        return;
      }
      if (err instanceof InvalidFeedbackRatingError) {
        res.status(400).json({
          success: false,
          code: "INVALID_RATING",
          message: err.message,
        });
        return;
      }
      throw err;
    }
  },
);

router.post(
  "/public/review/:businessSlug/:campaignSlug/track-redirect",
  googleRedirectRateLimit,
  async (req, res) => {
    const parsed = TrackGoogleRedirectBody.safeParse(req.body);
    try {
      await trackGoogleRedirect(
        slugParam(req, "businessSlug"),
        slugParam(req, "campaignSlug"),
        parsed.success ? parsed.data.trackingToken : null,
        requestMeta(req),
      );
    } catch (err) {
      // Tracking is deliberately opaque and best-effort. Do not distinguish
      // missing, expired, replayed, mismatched, or persistence-failure cases.
      if (!(err instanceof PublicCampaignNotFoundError)) {
        logger.warn({ err }, "Public Google click-through tracking failed");
      }
    }
    res.status(204).end();
  },
);

router.post(
  "/public/review/:businessSlug/:campaignSlug/track-action",
  customerActionRateLimit,
  async (req, res) => {
    const parsed = TrackCustomerActionBody.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({
        success: false,
        code: "INVALID_BODY",
        message: parsed.error.message,
      });
      return;
    }

    try {
      await trackCustomerAction(
        slugParam(req, "businessSlug"),
        slugParam(req, "campaignSlug"),
        parsed.data.action,
        requestMeta(req),
      );
      res.status(204).end();
    } catch (err) {
      if (err instanceof PublicCampaignNotFoundError) {
        res.status(404).json({
          success: false,
          code: "NOT_FOUND",
          message: err.message,
        });
        return;
      }
      throw err;
    }
  },
);

export default router;
