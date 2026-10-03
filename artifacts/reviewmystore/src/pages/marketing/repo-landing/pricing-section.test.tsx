import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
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

    fireEvent.click(screen.getByTestId("button-pricing-currency-USD"));
    expect(screen.getByTestId("price-reviews-monthly")).toHaveTextContent("$6");
    expect(screen.getByTestId("price-reviews-annual-offer")).toHaveTextContent("$36/year");
    expect(screen.getByTestId("price-allFeatures-monthly")).toHaveTextContent("$12");
    expect(screen.getByTestId("price-allFeatures-annual-offer")).toHaveTextContent("$72/year");
    expect(screen.getByTestId("price-agency-monthly")).toHaveTextContent("$180");

    fireEvent.click(screen.getByTestId("button-pricing-request-0"));
    expect(onRequestTrial).toHaveBeenCalledWith("pricing");
    expect(screen.getByTestId("link-pricing-contact-sales")).toHaveAttribute("href", "/contactus");
  });
});