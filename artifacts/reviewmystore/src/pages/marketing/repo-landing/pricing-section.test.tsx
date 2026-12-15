import { fireEvent, render, screen, within } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { PRICING_FEATURES } from "../pricing-data";
import { PricingSection } from "./pricing-section";

describe("active marketing pricing section", () => {
  it("shows approved plans, toggles currency, and keeps trial and sales paths", () => {
    const onRequestTrial = vi.fn();
    render(<PricingSection onRequestTrial={onRequestTrial} />);

    const section = screen.getByTestId("section-pricing");
    expect(section).toHaveTextContent("Prices include applicable taxes.");
    expect(section).toHaveTextContent("first 50 annual customers");
    expect(screen.getByTestId("price-reviews-monthly")).toHaveTextContent("₹500");
    expect(screen.getByTestId("price-reviews-annual-standard")).toHaveTextContent("₹6,000/year");
    expect(screen.getByTestId("price-reviews-annual-offer")).toHaveTextContent("₹3,000/year");
    expect(screen.getByTestId("price-allFeatures-monthly")).toHaveTextContent("₹1,000");
    expect(screen.getByTestId("price-allFeatures-annual-offer")).toHaveTextContent("₹6,000/year");
    expect(screen.getByTestId("price-agency-monthly")).toHaveTextContent("₹15,000");
    expect(section).toHaveTextContent("up to 100 businesses");

    for (const tier of ["reviews", "allFeatures", "agency"] as const) {
      const card = screen.getByTestId(`pricing-plan-${tier}`);
      expect(within(card).getAllByRole("listitem")).toHaveLength(PRICING_FEATURES.length);
    }
    expect(screen.getByTestId("feature-reviews-operational-insights")).toHaveAttribute(
      "data-included",
      "true",
    );
    expect(screen.getByTestId("feature-reviews-team-analytics")).toHaveAttribute(
      "data-included",
      "true",
    );
    expect(screen.getByTestId("feature-reviews-review-replies")).toHaveAttribute(
      "data-included",
      "false",
    );
    expect(
      within(screen.getByTestId("feature-reviews-review-replies")).getByText(
        "AI reply drafts for Google reviews",
      ),
    ).toHaveClass("line-through");
    expect(screen.getByTestId("feature-allFeatures-social-scheduling")).toHaveAttribute(
      "data-included",
      "true",
    );
    expect(screen.getByTestId("feature-agency-review-replies")).toHaveAttribute(
      "data-included",
      "true",
    );
    expect(screen.getByTestId("feature-agency-operational-insights")).toHaveAttribute(
      "data-included",
      "false",
    );
    expect(screen.getByTestId("feature-agency-team-analytics")).toHaveAttribute(
      "data-included",
      "false",
    );

    fireEvent.click(screen.getByTestId("button-pricing-currency-USD"));
    expect(screen.getByTestId("price-reviews-monthly")).toHaveTextContent("$6");
    expect(screen.getByTestId("price-reviews-annual-offer")).toHaveTextContent("$36/year");
    expect(screen.getByTestId("price-allFeatures-monthly")).toHaveTextContent("$12");
    expect(screen.getByTestId("price-allFeatures-annual-offer")).toHaveTextContent("$72/year");
    expect(screen.getByTestId("price-agency-monthly")).toHaveTextContent("$180");

    fireEvent.click(screen.getByTestId("button-pricing-request-0"));
    expect(onRequestTrial).toHaveBeenCalledWith("pricing");
    // The Agency card now routes sales enquiries through the same call-request dialog.
    fireEvent.click(screen.getByTestId("button-pricing-contact-sales"));
    expect(onRequestTrial).toHaveBeenCalledTimes(2);
    expect(onRequestTrial).toHaveBeenLastCalledWith("pricing");
  });
});