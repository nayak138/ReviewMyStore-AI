import { openrouter } from "@workspace/integrations-openrouter-ai";
import type { MenuImportModel } from "./modelConfig";
import {
  MENU_EXTRACTION_JSON_SCHEMA,
  MENU_EXTRACTION_SCHEMA_NAME,
} from "./prompts";

export type MenuAiRequest = {
  model: MenuImportModel;
  system: string;
  user: string;
  /** JPEG data URLs, in page order, for the vision route. */
  images: string[];
  maxOutputTokens: number;
  timeoutMs: number;
};

export type MenuAiResponse = {
  content: string;
  inputTokens: number;
  outputTokens: number;
  /** Provider-reported cost in USD when available. */
  costUsd: number | null;
  latencyMs: number;
  /** True when the provider cut the reply short at the output-token limit. */
  truncated?: boolean;
};

export class MenuAiCallError extends Error {
  constructor(
    readonly kind: "RECOVERABLE" | "TERMINAL",
    readonly code: string,
    /** True when the provider may still have charged for the request. */
    readonly ambiguousCharge: boolean,
    message: string,
  ) {
    super(message);
    this.name = "MenuAiCallError";
  }
}

export interface MenuImportAiClient {
  complete(request: MenuAiRequest): Promise<MenuAiResponse>;
}

function classify(error: unknown): MenuAiCallError {
  const err = error as { status?: number; name?: string; code?: string; message?: string };
  const status = typeof err?.status === "number" ? err.status : undefined;
  if (
    ["AbortError", "TimeoutError", "APIConnectionTimeoutError"].includes(err?.name ?? "")
  ) {
    return new MenuAiCallError("RECOVERABLE", "AI_TIMEOUT", true, "The AI request timed out.");
  }
  if (status === 429) {
    return new MenuAiCallError("RECOVERABLE", "AI_RATE_LIMITED", false, "The AI service is busy.");
  }
  if (status !== undefined && status >= 500) {
    return new MenuAiCallError("RECOVERABLE", "AI_PROVIDER_ERROR", true, "The AI service had a temporary error.");
  }
  if (status === undefined) {
    return new MenuAiCallError("RECOVERABLE", "AI_CONNECTION_ERROR", true, "The AI service could not be reached.");
  }
  return new MenuAiCallError("TERMINAL", `AI_REJECTED_${status}`, false, "The AI service rejected the request.");
}

class OpenRouterMenuImportAiClient implements MenuImportAiClient {
  async complete(request: MenuAiRequest): Promise<MenuAiResponse> {
    const started = Date.now();
    const content: Array<Record<string, unknown>> = [{ type: "text", text: request.user }];
    for (const url of request.images) {
      content.push({ type: "image_url", image_url: { url } });
    }
    try {
      const completion = await openrouter.chat.completions.create(
        {
          model: request.model.id,
          temperature: 0,
          max_tokens: request.maxOutputTokens,
          messages: [
            { role: "system", content: request.system },
            { role: "user", content },
          ],
          response_format: {
            type: "json_schema",
            json_schema: {
              name: MENU_EXTRACTION_SCHEMA_NAME,
              strict: true,
              schema: MENU_EXTRACTION_JSON_SCHEMA,
            },
          },
          // OpenRouter-specific: ask for token and cost accounting.
          usage: { include: true },
        } as never,
        { timeout: request.timeoutMs, signal: AbortSignal.timeout(request.timeoutMs) },
      );
      const choice = (completion as { choices?: Array<{ finish_reason?: string | null; message?: { content?: string | null } }> })
        .choices?.[0];
      const message = choice?.message?.content;
      const usage = (completion as { usage?: { prompt_tokens?: number; completion_tokens?: number; cost?: number } }).usage;
      return {
        content: typeof message === "string" ? message : "",
        inputTokens: usage?.prompt_tokens ?? 0,
        outputTokens: usage?.completion_tokens ?? 0,
        costUsd: typeof usage?.cost === "number" ? usage.cost : null,
        latencyMs: Date.now() - started,
        truncated: choice?.finish_reason === "length",
      };
    } catch (error) {
      throw classify(error);
    }
  }
}

let client: MenuImportAiClient | undefined;

export function getMenuImportAiClient(): MenuImportAiClient {
  client ??= new OpenRouterMenuImportAiClient();
  return client;
}

export function setMenuImportAiClientForTests(next: MenuImportAiClient | undefined) {
  client = next;
}
