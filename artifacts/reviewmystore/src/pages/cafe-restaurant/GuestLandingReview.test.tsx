import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { GuestLandingReview } from "./GuestLandingReview";

describe("guest Google review invitation", () => {
  it("renders a neutral review invitation and a decorative gold accent, not a fabricated review rating", () => {
    const { container } = render(<GuestLandingReview />);
    expect(screen.getByText("Your feedback means a lot to us")).toBeInTheDocument();
    expect(screen.queryByText("How was your visit?")).not.toBeInTheDocument();
    expect(screen.queryByText("Share a quick review on Google")).not.toBeInTheDocument();
    expect(screen.getByText("Review on Google")).toBeInTheDocument();
    const stars = container.querySelector(".gv-review-stars");
    expect(stars?.getAttribute("aria-hidden")).toBe("true");
    expect(stars?.querySelectorAll("svg")).toHaveLength(3);
    expect(stars?.querySelectorAll(".gv-review-star-main")).toHaveLength(1);
    expect(stars?.querySelectorAll(".gv-review-star-glint")).toHaveLength(2);
  });
});
