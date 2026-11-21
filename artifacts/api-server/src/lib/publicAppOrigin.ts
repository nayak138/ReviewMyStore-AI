const PUBLIC_APP_ORIGIN_ENV = "PUBLIC_APP_ORIGIN";

function invalidPublicAppOrigin(reason: string): Error {
  return new Error(
    `Invalid ${PUBLIC_APP_ORIGIN_ENV}: ${reason}. Set it to the canonical public HTTPS origin, for example https://5-star.ai.`,
  );
}

/**
 * Parse the configured canonical public app origin. Root-only paths are
 * accepted so trailing slashes can be normalized away; other paths would
 * change the QR redirect route and are rejected.
 */
export function parsePublicAppOrigin(
  value: string | undefined,
): string | undefined {
  const raw = value?.trim();
  if (!raw) return undefined;

  let parsed: URL;
  try {
    parsed = new URL(raw);
  } catch {
    throw invalidPublicAppOrigin("it must be an absolute URL");
  }

  if (parsed.protocol !== "https:") {
    throw invalidPublicAppOrigin("it must use HTTPS");
  }
  if (!parsed.hostname) {
    throw invalidPublicAppOrigin("it must include a hostname");
  }
  if (parsed.username || parsed.password) {
    throw invalidPublicAppOrigin("it must not include credentials");
  }
  if (raw.includes("?") || raw.includes("#")) {
    throw invalidPublicAppOrigin("it must not include a query or fragment");
  }
  if (!/^\/+$/.test(parsed.pathname)) {
    throw invalidPublicAppOrigin("it must not include a path");
  }

  return parsed.origin.replace(/\/+$/, "");
}

export function getConfiguredPublicAppOrigin(): string | undefined {
  return parsePublicAppOrigin(process.env[PUBLIC_APP_ORIGIN_ENV]);
}

/**
 * Product orders need links for the environment that owns the order data.
 * Test/dev orders use the Replit development host, while published orders use
 * the validated canonical domain. Never fall back to the live domain in dev:
 * test-created businesses do not exist in the production database.
 */
export function getProductOrderOrigin(
  env: NodeJS.ProcessEnv = process.env,
): string | undefined {
  if (env.NODE_ENV === "production") {
    return parsePublicAppOrigin(env[PUBLIC_APP_ORIGIN_ENV]);
  }

  const domain = env.REPLIT_DEV_DOMAIN?.trim();
  if (!domain) return undefined;

  try {
    const parsed = new URL(`https://${domain}`);
    if (
      parsed.protocol !== "https:" ||
      parsed.username ||
      parsed.password ||
      parsed.pathname !== "/" ||
      parsed.search ||
      parsed.hash ||
      parsed.port ||
      parsed.hostname !== domain.toLowerCase()
    ) {
      return undefined;
    }
    return parsed.origin;
  } catch {
    return undefined;
  }
}

/**
 * Validate the public-origin setting at startup. Local development may omit
 * it, but production must provide a valid canonical HTTPS origin.
 */
export function validatePublicAppOriginConfiguration(
  env: NodeJS.ProcessEnv = process.env,
): string | undefined {
  const origin = parsePublicAppOrigin(env[PUBLIC_APP_ORIGIN_ENV]);
  if (env.NODE_ENV === "production" && !origin) {
    throw new Error(
      `Missing required production environment variable ${PUBLIC_APP_ORIGIN_ENV}. Set it to the canonical public HTTPS origin https://5-star.ai.`,
    );
  }
  return origin;
}