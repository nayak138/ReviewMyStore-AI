import { Router, type IRouter } from "express";
import {
  GenerateDemoReviewBody,
  GeneratePublicReviewResponse,
} from "@workspace/api-zod";
import { AIGenerationError, generateReviewText } from "../services/aiService";
import { rateLimit } from "../middlewares/rateLimit";

const router: IRouter = Router();

const perIpRateLimit = rateLimit({
  category: "public-demo-review:generate",
  windowMs: 60 * 1000,
  max: 10,
});

// The shared counter is a service-wide ceiling, so rotating source IPs cannot
// turn the demo into unbounded provider spend.
const globalRateLimit = rateLimit({
  category: "public-demo-review:global",
  windowMs: 60 * 60 * 1000,
  max: 100,
  identity: () => "all-demo-visitors",
});

/**
 * The landing-page demo uses the same AI review writer as a real campaign,
 * but deliberately skips organization quota and analytics. Its provider
 * usage is bounded by shared rate limits and a small completion-token cap.
 */
router.post(
  "/public/demo-review/generate",
  perIpRateLimit,
  globalRateLimit,
  async (req, res) => {
    const parsed = GenerateDemoReviewBody.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({
        success: false,
        code: "INVALID_BODY",
        message: parsed.error.message,
      });
      return;
    }

    try {
      const result = await generateReviewText(
        {
          businessName: "Marina Bay Sands Singapore",
          category: "5-star hotel",
          keywords: parsed.data.keywords,
          rating: parsed.data.rating,
          tone: parsed.data.tone,
          language: parsed.data.language,
          mentionDetail: parsed.data.mentionDetail,
          customerName: parsed.data.customerName,
          occasion: parsed.data.occasion,
        },
        { maxTokens: 350 },
      );

      res.json(
        GeneratePublicReviewResponse.parse({
          reviewText: result,
          remainingGenerations: 2,
          maxGenerations: 3,
          language: parsed.data.language ?? "en",
        }),
      );
    } catch (error) {
      if (error instanceof AIGenerationError) {
        res.status(502).json({
          success: false,
          code: "AI_GENERATION_FAILED",
          message: error.message,
        });
        return;
      }
      throw error;
    }
  },
);

export default router;
