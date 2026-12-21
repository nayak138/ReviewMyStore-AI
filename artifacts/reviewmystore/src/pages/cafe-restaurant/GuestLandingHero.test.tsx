import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { GuestLandingHero } from "./GuestLandingHero";

describe("artwork-first cafe landing hero", () => {
  it("shows one artwork with an accessible cafe name and live rating instead of an overlaid title", () => {
    render(<GuestLandingHero name="Saffron Courtyard" coverUrl="/hero.webp" rating={4.8} reviewCount={1248} />);
    expect(screen.getByAltText("Saffron Courtyard hero artwork").getAttribute("src")).toBe("/hero.webp");
    expect(screen.queryByAltText(/5-star/i)).toBeNull();
    expect(screen.getByRole("heading", { name: "Saffron Courtyard" }).parentElement?.classList.contains("gv-visually-hidden")).toBe(true);
    expect(screen.getByTestId("text-cafe-google-rating").textContent).toContain("4.8");
    expect(screen.getByTestId("text-cafe-google-rating").textContent).toContain("1,248 reviews");
  });

  it("falls back to a compact unbranded hero if the artwork fails without inventing a rating", () => {
    const { rerender } = render(<GuestLandingHero name="Saffron Courtyard" coverUrl="/broken.webp" />);
    fireEvent.error(screen.getByAltText("Saffron Courtyard hero artwork"));
    expect(screen.queryByAltText("Saffron Courtyard hero artwork")).toBeNull();
    expect(screen.getByRole("heading", { name: "Saffron Courtyard" }).parentElement?.classList.contains("gv-visually-hidden")).toBe(true);
    expect(screen.getByTestId("cafe-guest-hero").classList.contains("gv-hero--fallback")).toBe(true);
    expect(screen.queryByAltText(/5-star/i)).toBeNull();
    expect(screen.queryByTestId("text-cafe-google-rating")).toBeNull();
    rerender(<GuestLandingHero name="Saffron Courtyard" coverUrl="/replacement.webp" />);
    expect(screen.getByAltText("Saffron Courtyard hero artwork").getAttribute("src")).toBe("/replacement.webp");
  });

  it("supports the share callback and the noninteractive manager preview", () => {
    const share = vi.fn();
    const { rerender } = render(<GuestLandingHero name="Cafe" onShare={share} />);
    fireEvent.click(screen.getByRole("button", { name: "Share restaurant" }));
    expect(share).toHaveBeenCalledTimes(1);
    rerender(<GuestLandingHero name="Cafe" preview />);
    expect(screen.queryByRole("button", { name: "Share restaurant" })).toBeNull();
    expect(screen.getByTestId("text-preview-cafe-name").textContent).toBe("Cafe");
  });

  it("uses responsive srcSet, explicit dimensions, and high priority for public cover assets", () => {
    render(
      <GuestLandingHero
        name="Saffron Courtyard"
        coverUrl="/api/v1/public/cafes/saffron/assets/cover?v=abc123def456"
      />,
    );
    const img = screen.getByAltText("Saffron Courtyard hero artwork");
    expect(img).toHaveAttribute("width", "1200");
    expect(img).toHaveAttribute("height", "800");
    expect(img).toHaveAttribute("loading", "eager");
    expect(img).toHaveAttribute("fetchpriority", "high");
    expect(img.getAttribute("srcset")).toContain("w=800 800w");
    expect(img.getAttribute("srcset")).toContain("w=1200 1200w");
    expect(img).toHaveAttribute("sizes", "(max-width: 680px) 100vw, 680px");
  });
});
