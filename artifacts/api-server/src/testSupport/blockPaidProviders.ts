/**
 * Test-process preload (`tsx --import ./src/testSupport/blockPaidProviders.ts --test`).
 *
 * Automated tests must never make paid AI provider requests. This runs before
 * any test module loads, so the OpenRouter client is constructed against an
 * unroutable local address and every fetch to a known paid AI host, including
 * the configured AI integrations proxy, fails immediately. Tests that need AI
 * behaviour install their own fakes (client seams or stubbed SDK methods).
 * It changes only this test process's environment, never workspace secrets.
 */

const BLOCKED_BASE_URL = "http://127.0.0.1:9/blocked-paid-ai-provider/v1";

const blockedHosts = new Set<string>([
  "openrouter.ai",
  "api.openai.com",
  "api.anthropic.com",
  "generativelanguage.googleapis.com",
]);

for (const name of [
  "AI_INTEGRATIONS_OPENROUTER_BASE_URL",
  "AI_INTEGRATIONS_OPENAI_BASE_URL",
  "AI_INTEGRATIONS_ANTHROPIC_BASE_URL",
  "AI_INTEGRATIONS_GEMINI_BASE_URL",
]) {
  const configured = process.env[name];
  if (configured) {
    try {
      blockedHosts.add(new URL(configured).host);
    } catch {
      // An unparsable URL cannot be reached either.
    }
  }
}

process.env.AI_INTEGRATIONS_OPENROUTER_BASE_URL = BLOCKED_BASE_URL;
process.env.AI_INTEGRATIONS_OPENROUTER_API_KEY = "test-process-no-paid-provider-calls";

export class PaidProviderBlockedError extends Error {
  constructor(url: string) {
    super(`Blocked a paid AI provider request during automated tests: ${url}`);
    this.name = "PaidProviderBlockedError";
  }
}

export const blockedPaidProviderRequests: string[] = [];

function requestUrl(input: Parameters<typeof fetch>[0]): string {
  if (typeof input === "string") return input;
  if (input instanceof URL) return input.href;
  return input.url;
}

const passthroughFetch = globalThis.fetch;

globalThis.fetch = (async (input: Parameters<typeof fetch>[0], init?: RequestInit) => {
  const href = requestUrl(input);
  let parsed: URL | null = null;
  try {
    parsed = new URL(href);
  } catch {
    parsed = null;
  }
  if (parsed && (blockedHosts.has(parsed.host) || href.startsWith(BLOCKED_BASE_URL))) {
    blockedPaidProviderRequests.push(`${parsed.origin}${parsed.pathname}`);
    throw new PaidProviderBlockedError(`${parsed.origin}${parsed.pathname}`);
  }
  return passthroughFetch(input, init);
}) as typeof fetch;
