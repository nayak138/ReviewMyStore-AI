import {
  recordPublicCafeAnalyticsEvent,
  type CafeAnalyticsDimension,
  type CafeAnalyticsEventType,
} from "@workspace/api-client-react";

/**
 * Fire-and-forget aggregate interaction counter for published Cafe pages.
 * Failures are swallowed so analytics outages never block guest interactions.
 */
export function trackCafeAnalyticsEvent(
  slug: string,
  eventType: CafeAnalyticsEventType,
  dimension?: CafeAnalyticsDimension | null,
): void {
  if (!slug) return;
  try {
    void recordPublicCafeAnalyticsEvent(
      slug,
      dimension ? { eventType, dimension } : { eventType },
      { keepalive: true },
    ).catch(() => {
      // Analytics failures must never block or disrupt guest interactions.
    });
  } catch {
    // Analytics failures must never block or disrupt guest interactions.
  }
}
