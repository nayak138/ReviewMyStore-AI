import { useEffect, useRef } from "react";
import { useLocation } from "wouter";

const APPROVED_MARKETING_PATHS = new Set([
  "/",
  "/about",
  "/contactus",
  "/blog",
  "/resources",
  "/privacy",
  "/terms",
  "/product-offer",
]);

function normalizePath(location: string): string {
  const path = location.split(/[?#]/, 1)[0] || "/";
  return `/${path.split("/").filter(Boolean).join("/")}` || "/";
}

export function isApprovedMarketingPath(location: string): boolean {
  const path = normalizePath(location);
  return (
    APPROVED_MARKETING_PATHS.has(path) ||
    /^\/blog\/[^/]+$/.test(path)
  );
}

function pushMarketingPageView(): void {
  const pixelWindow = window as Window & {
    dataLayer?: Array<Record<string, unknown>>;
  };
  const dataLayer = (pixelWindow.dataLayer ??= []);
  const destination = new URL(window.location.href);

  dataLayer.push({
    event: "page_view",
    page_location: destination.href,
    page_path: destination.pathname,
    page_title: document.title,
  });
}

/**
 * GTM handles the initial document PageView on DOM Ready. This tracker sends
 * the existing `page_view` event only for subsequent Wouter route changes.
 */
export function MarketingPageViewTracker() {
  const [location] = useLocation();
  const previousPath = useRef<string | null>(null);

  useEffect(() => {
    const currentPath = normalizePath(location);
    const previous = previousPath.current;
    previousPath.current = currentPath;

    if (
      previous === null ||
      previous === currentPath ||
      !isApprovedMarketingPath(currentPath)
    ) {
      return;
    }

    pushMarketingPageView();
  }, [location]);

  return null;
}
