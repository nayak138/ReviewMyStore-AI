const TRACKING_TOKEN_PREFIX = "rms_google_tracking_token";

function tokenStorageKey(businessSlug: string, campaignSlug: string): string {
  return `${TRACKING_TOKEN_PREFIX}_${businessSlug}_${campaignSlug}`;
}

/**
 * Carries the opaque QR proof between routes in this browser tab only. The
 * token is intentionally not added to a URL, where it could leak via logs or
 * the Referer header.
 */
export function storeReviewTrackingTokenFromRedirect(
  targetPath: string,
  token: string | undefined,
): void {
  if (!token) return;

  const path = targetPath.split(/[?#]/, 1)[0];
  const match = path.match(/(?:^|\/)review\/([^/]+)\/([^/]+)\/?$/);
  if (!match) return;

  try {
    const businessSlug = decodeURIComponent(match[1]);
    const campaignSlug = decodeURIComponent(match[2]);
    sessionStorage.setItem(
      tokenStorageKey(businessSlug, campaignSlug),
      token,
    );
  } catch {
    // Session storage may be disabled. The review page must still open.
  }
}

/** Take and clear the tab-scoped token before attempting best-effort tracking. */
export function takeReviewTrackingToken(
  businessSlug: string,
  campaignSlug: string,
): string | null {
  try {
    const key = tokenStorageKey(businessSlug, campaignSlug);
    const token = sessionStorage.getItem(key);
    if (token) sessionStorage.removeItem(key);
    return token;
  } catch {
    return null;
  }
}