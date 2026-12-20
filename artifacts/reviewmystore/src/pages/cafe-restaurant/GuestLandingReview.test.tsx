import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { GuestLandingReview } from "./GuestLandingReview";

describe("guest Google review invitation", () => {
  it("renders a neutral review invitation and decorative stars, not a fabricated review rating", () => {
    const { container } = render(<GuestLandingReview />);
    expect(screen.getByText("How was your visit?")).toBeInTheDocument();
    expect(screen.getByText("Write a Review")).toBeInTheDocument();
    const stars = container.querySelector(".gv-review-stars");
    expect(stars?.getAttribute("aria-hidden")).toBe("true");
    expect(stars?.querySelectorAll("svg")).toHaveLength(5);
  });
});
