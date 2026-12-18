import { openrouter } from "@workspace/integrations-openrouter-ai";

export const SURPRISE_ME_MODELS = {
  primary: {
    id: "google/gemini-3-flash-preview",
    inputNanoUsdPerToken: 500,
    outputNanoUsdPerToken: 3_000,
  },
  fallback: {
    id: "anthropic/claude-haiku-5.5",
    inputNanoUsdPerToken: 100,
    outputNanoUsdPerToken: 500,
  },
} as const;

export type SurpriseMeModelKey = keyof typeof SURPRISE_ME_MODELS;

export type SurpriseMeAiRequest = {
  model: SurpriseMeModelKey;
  system: string;
  user: string;
  maxOutputTokens: number;
  timeoutMs: number;
};

export type SurpriseMeAiResponse = {
  content: string;
  inputTokens: number;
  outputTokens: number;
  costNanoUsd: number | null;
  latencyMs: number;
  truncated: boolean;
};

export class SurpriseMeAiCallError extends Error {
  constructor(
    readonly kind: "RECOVERABLE" | "TERMINAL",
    readonly code: string,
    readonly ambiguousCharge: boolean,
    message: string,
  ) {
    super(message);
    this.name = "SurpriseMeAiCallError";
  }
}

export interface SurpriseMeAiClient {
  complete(request: SurpriseMeAiRequest): Promise<SurpriseMeAiResponse>;
}

const AI_RESPONSE_SCHEMA = {
  type: "object",
  additionalProperties: false,
  required: ["intent", "items"],
  properties: {
    intent: {
      type: "object",
      description:
        "Constraints extracted ONLY from customRequest. Leave all arrays empty when customRequest is empty. Never put diet, mealStyle, or allergenExclusions here.",
      additionalProperties: false,
      required: [
        "requiredTerms",
        "excludedTerms",
        "softPreferences",
        "unsupportedExplicit",
        "requestedCounts",
        "onlyTerms",
      ],
      properties: {
        requiredTerms: {
          type: "array",
          description:
            "Dish, category, course, or cuisine words explicitly required by customRequest.",
          maxItems: 8,
          items: { type: "string", maxLength: 60 },
        },
        excludedTerms: {
          type: "array",
          description:
            "Ingredients or dishes explicitly excluded by customRequest (e.g. rice, mushrooms).",
          maxItems: 8,
          items: { type: "string", maxLength: 60 },
        },
        softPreferences: {
          type: "array",
          description:
            "Flexible taste/style preferences from customRequest (e.g. light, less spicy, North Indian).",
          maxItems: 8,
          items: { type: "string", maxLength: 60 },
        },
        unsupportedExplicit: {
          type: "array",
          description:
            "Explicit customRequest requirements that cannot be verified from the supplied candidates.",
          maxItems: 8,
          items: { type: "string", maxLength: 60 },
        },
        requestedCounts: {
          type: "array",
          description:
            "Explicit item counts requested in customRequest (e.g. two mocktails).",
          maxItems: 8,
          items: {
            type: "object",
            additionalProperties: false,
            required: ["term", "quantity"],
            properties: {
              term: { type: "string", maxLength: 60 },
              quantity: { type: "integer", minimum: 1, maximum: 12 },
            },
          },
        },
        onlyTerms: {
          type: "array",
          description:
            "Exclusive category/course restrictions from customRequest (e.g. only starters).",
          maxItems: 8,
          items: { type: "string", maxLength: 60 },
        },
      },
    },
    items: {
      type: "array",
      description:
        "Selected publishedMenuCandidates indexes (i) and quantities. For mixed FULL_MEAL or ANYTHING requests, include a VEG MAIN for vegGuestCount and a NON_VEG MAIN for nonVegGuestCount. Vegetarian accompaniments may be shared; never assign a NON_VEG item to vegetarian guests. For FULL_MEAL include a MAIN plus a verified STARTER or SIDE. The server recalculates quantities and validates budget and coverage.",
      maxItems: 12,
      items: {
        type: "object",
        additionalProperties: false,
        required: ["candidateIndex", "quantity"],
        properties: {
          candidateIndex: { type: "integer", minimum: 0, maximum: 255 },
          quantity: { type: "integer", minimum: 1, maximum: 12 },
        },
      },
    },
  },
} as const;

function classify(error: unknown): SurpriseMeAiCallError {
  const err = error as {
    status?: number;
    name?: string;
    message?: string;
  };
  const status = typeof err?.status === "number" ? err.status : undefined;
  if (
    ["AbortError", "TimeoutError", "APIConnectionTimeoutError"].includes(
      err?.name ?? "",
    )
  ) {
    return new SurpriseMeAiCallError(
      "RECOVERABLE",
      "AI_TIMEOUT",
      true,
      "The recommendation service timed out.",
    );
  }
  if (status === 429) {
    return new SurpriseMeAiCallError(
      "RECOVERABLE",
      "AI_RATE_LIMITED",
      false,
      "The recommendation service is busy.",
    );
  }
  if (status !== undefined && status >= 500) {
    return new SurpriseMeAiCallError(
      "RECOVERABLE",
      "AI_PROVIDER_ERROR",
      true,
      "The recommendation service had a temporary error.",
    );
  }
  if (status === undefined) {
    return new SurpriseMeAiCallError(
      "RECOVERABLE",
      "AI_CONNECTION_ERROR",
      true,
      "The recommendation service could not be reached.",
    );
  }
  return new SurpriseMeAiCallError(
    "TERMINAL",
    `AI_REJECTED_${status}`,
    false,
    "The recommendation service rejected the request.",
  );
}

class OpenRouterSurpriseMeAiClient implements SurpriseMeAiClient {
  async complete(request: SurpriseMeAiRequest): Promise<SurpriseMeAiResponse> {
    const started = Date.now();
    try {
      const completion = await openrouter.chat.completions.create(
        {
          model: SURPRISE_ME_MODELS[request.model].id,
          temperature: 0,
          max_tokens: request.maxOutputTokens,
          reasoning: { effort: "none" },
          messages: [
            { role: "system", content: request.system },
            { role: "user", content: request.user },
          ],
          response_format: {
            type: "json_schema",
            json_schema: {
              name: "cafe_surprise_me_recommendation_v1",
              strict: true,
              schema: AI_RESPONSE_SCHEMA,
            },
          },
          usage: { include: true },
        } as never,
        {
          timeout: request.timeoutMs,
          signal: AbortSignal.timeout(request.timeoutMs),
        },
      );
      const result = completion as {
        choices?: Array<{
          finish_reason?: string | null;
          message?: { content?: string | null };
        }>;
        usage?: {
          prompt_tokens?: number;
          completion_tokens?: number;
          cost?: number;
        };
      };
      const choice = result.choices?.[0];
      const usage = result.usage;
      return {
        content:
          typeof choice?.message?.content === "string"
            ? choice.message.content
            : "",
        inputTokens: usage?.prompt_tokens ?? 0,
        outputTokens: usage?.completion_tokens ?? 0,
        costNanoUsd:
          typeof usage?.cost === "number" &&
          Number.isFinite(usage.cost) &&
          usage.cost >= 0
            ? Math.ceil(usage.cost * 1_000_000_000)
            : null,
        latencyMs: Date.now() - started,
        truncated: choice?.finish_reason === "length",
      };
    } catch (error) {
      throw classify(error);
    }
  }
}

let client: SurpriseMeAiClient | undefined;

export function getSurpriseMeAiClient(): SurpriseMeAiClient {
  client ??= new OpenRouterSurpriseMeAiClient();
  return client;
}

export function setSurpriseMeAiClientForTests(
  next: SurpriseMeAiClient | undefined,
) {
  client = next;
}

export const SURPRISE_ME_AI_LIMITS = {
  requestNanoUsd: 10_000_000,
  perTenantDailyNanoUsd: 1_000_000_000,
  platformDailyNanoUsd: 10_000_000_000,
  perTenantDailyRequests: 200,
  maxCallsPerRecommendation: 2,
  maxCumulativeTimeMs: 8_000,
  requestDeadlineMs: 10_000,
  promptCharLimit: 2_400,
  maxOutputTokensPerCall: 400,
  maxFallbackOutputTokensPerCall: 400,
} as const;

export function estimateWorstCaseNanoUsd(
  model: SurpriseMeModelKey,
  promptChars: number,
  outputTokens = model === "primary"
    ? SURPRISE_ME_AI_LIMITS.maxOutputTokensPerCall
    : SURPRISE_ME_AI_LIMITS.maxFallbackOutputTokensPerCall,
): number {
  const config = SURPRISE_ME_MODELS[model];
  const inputTokens = Math.min(
    2_000,
    Math.max(0, promptChars) + 600,
  );
  return (
    inputTokens * config.inputNanoUsdPerToken +
    outputTokens * config.outputNanoUsdPerToken
  );
}

export function costFromTokensNanoUsd(
  model: SurpriseMeModelKey,
  inputTokens: number,
  outputTokens: number,
): number {
  const config = SURPRISE_ME_MODELS[model];
  return (
    Math.max(0, inputTokens) * config.inputNanoUsdPerToken +
    Math.max(0, outputTokens) * config.outputNanoUsdPerToken
  );
}

export const SURPRISE_ME_RESPONSE_SCHEMA_FOR_TESTS = AI_RESPONSE_SCHEMA;
