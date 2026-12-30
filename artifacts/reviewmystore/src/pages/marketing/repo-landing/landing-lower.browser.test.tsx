import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ProductPreview, ReviewGeneratorDemo } from "./previews-demo";
import { Features, HowItWorks } from "./feature-how-it-works";
import { PricingSection } from "./pricing-section";
import { TrialRequestSection } from "./pricing-trial-request";
import { FAQSection } from "./faq";
import "@/index.css";
import "./repo-landing.css";
import "./landing-lower.css";

afterEach(cleanup);

function luminance(color: string) {
  const channels = color.match(/\d+(?:\.\d+)?/g)?.slice(0, 3).map(Number);
  if (!channels || channels.length !== 3) throw new Error("Unexpected color: " + color);
  const linear = channels.map((channel) => {
    const value = channel / 255;
    return value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * linear[0] + 0.7152 * linear[1] + 0.0722 * linear[2];
}

describe("lower homepage light design", () => {
  it("keeps the lower marketing surface light, readable and inside the viewport", () => {
    const request = vi.fn();
    const { container } = render(
      <div className="repo-landing">
        <div className="landing-v2-lower">
          <ProductPreview />
          <ReviewGeneratorDemo />
          <HowItWorks onRequestTrial={request} />
          <Features />
          <PricingSection onRequestTrial={request} />
          <TrialRequestSection onRequestTrial={request} />
          <FAQSection onRequestTrial={request} />
        </div>
      </div>,
    );

    const sections = ["product-preview", "demo-generator", "how-it-works", "features", "pricing", "trial-request", "faq"];
    for (const id of sections) {
      const section = container.querySelector<HTMLElement>("#" + id);
      expect(section, id).not.toBeNull();
      if (!section) throw new Error("Missing section: " + id);
      expect(luminance(getComputedStyle(section).backgroundColor), id).toBeGreaterThan(0.75);
    }

    const assertFits = () => {
      expect(document.documentElement.scrollWidth).toBeLessThanOrEqual(window.innerWidth + 1);
      for (const button of container.querySelectorAll<HTMLButtonElement>(".landing-v2-lower button")) {
        const box = button.getBoundingClientRect();
        if (box.width === 0 || box.height === 0) continue;
        expect(box.left, button.textContent ?? "").toBeGreaterThanOrEqual(-1);
        expect(box.right, button.textContent ?? "").toBeLessThanOrEqual(window.innerWidth + 1);
        expect(box.height, button.textContent ?? "").toBeGreaterThanOrEqual(44);
      }
    };

    assertFits();
    const primary = screen.getByTestId("button-demo-generate");
    const style = getComputedStyle(primary);
    const a = luminance(style.color);
    const b = luminance(style.backgroundColor);
    expect((Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05)).toBeGreaterThanOrEqual(4.5);

    fireEvent.click(screen.getByTestId("button-product-owner"));
    expect(screen.getByTestId("button-product-owner")).toHaveAttribute("aria-pressed", "true");
    fireEvent.click(screen.getByTestId("button-demo-business-mode"));
    expect(screen.getByTestId("textarea-demo-owner-review")).toBeVisible();
    fireEvent.click(screen.getByTestId("button-demo-generate"));
    expect((screen.getByTestId("textarea-demo-draft") as HTMLTextAreaElement).value).toContain("Thank you");
    assertFits();

    fireEvent.click(screen.getByTestId("button-pricing-currency-USD"));
    expect(screen.getByTestId("button-pricing-currency-USD")).toHaveAttribute("aria-pressed", "true");
    fireEvent.click(screen.getByTestId("button-pricing-request-0"));
    expect(request).toHaveBeenCalledWith("pricing");
    fireEvent.click(screen.getByTestId("button-faq-1"));
    expect(screen.getByTestId("text-faq-answer-1")).toBeVisible();
    assertFits();
  });
});
