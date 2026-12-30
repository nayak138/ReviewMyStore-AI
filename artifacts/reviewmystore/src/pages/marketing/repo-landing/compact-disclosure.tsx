import { type ReactNode } from "react";
import { ChevronDown } from "lucide-react";

/** Native, initially collapsed disclosure: details remain prerendered and
 * available to keyboard users, and are not unmounted when closed. */
export function CompactDisclosure({ title, description, testId, children }: {
  title: string;
  description?: string;
  testId: string;
  children: ReactNode;
}) {
  return (
    <details className="landing-compact-disclosure" data-landing-reveal data-testid={testId} suppressHydrationWarning>
      <summary data-testid={testId + "-summary"}>
        <span className="landing-compact-disclosure-copy">
          <strong>{title}</strong>
          {description && <span>{description}</span>}
        </span>
        <ChevronDown size={20} aria-hidden="true" />
      </summary>
      <div className="landing-compact-disclosure-body">{children}</div>
    </details>
  );
}

/** Preserve all previous deep links, including targets inside nested
 * disclosures, and open the restaurant form before scrolling to its anchor. */
export function revealLandingTarget(id: string): HTMLElement | null {
  const target = document.getElementById(id);
  if (!target) return null;
  for (let node: HTMLElement | null = target; node; node = node.parentElement) {
    if (node instanceof HTMLDetailsElement && node.hasAttribute("data-landing-reveal")) {
      node.open = true;
    }
  }
  if (target.id === "restaurant-onboarding") {
    const disclosure = target.querySelector<HTMLDetailsElement>("details[data-landing-reveal]");
    if (disclosure) disclosure.open = true;
  }
  return target;
}

export function landingHashId(hash: string) {
  if (!hash.startsWith("#") || hash.length < 2) return null;
  try { return decodeURIComponent(hash.slice(1)); } catch { return null; }
}
