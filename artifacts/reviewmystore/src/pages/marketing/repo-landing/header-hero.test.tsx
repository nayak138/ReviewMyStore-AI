import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { Header } from "./header-hero";

afterEach(() => {
  cleanup();
  document.body.style.overflow = "";
});

describe("homepage header navigation", () => {
  it("routes Product to the product offer from desktop and mobile navigation", () => {
    render(<Header onRequestTrial={vi.fn()} />);

    expect(screen.getByTestId("link-nav-product")).toHaveAttribute(
      "href",
      "/product-offer",
    );

    fireEvent.click(screen.getByTestId("button-mobile-menu"));
    const mobileMenu = screen.getByRole("dialog", {
      name: "Mobile Navigation Menu",
    });
    const mobileNavigation = within(mobileMenu);
    const productLink = mobileNavigation.getByTestId("link-mobile-product");
    expect(productLink).toHaveAttribute("href", "/product-offer");
    expect(mobileNavigation.getByTestId("link-mobile-how-it-works")).toBeVisible();
    expect(mobileNavigation.getByTestId("link-mobile-for-agencies")).toBeVisible();
    expect(mobileNavigation.getByTestId("link-mobile-pricing")).toBeVisible();
    expect(mobileNavigation.getByTestId("link-mobile-resources")).toBeVisible();

    // Render the fixed overlay outside the filtered header so mobile browsers
    // position it against the viewport and keep its links tappable.
    expect(mobileMenu.parentElement).toBe(document.body);

    fireEvent.click(productLink);
    expect(screen.queryByRole("dialog", { name: "Mobile Navigation Menu" })).toBeNull();
  });

  it("opens Resources and closes the mobile menu", () => {
    const onOpenResources = vi.fn();
    render(<Header onRequestTrial={vi.fn()} onOpenResources={onOpenResources} />);

    fireEvent.click(screen.getByTestId("button-mobile-menu"));
    fireEvent.click(screen.getByTestId("link-mobile-resources"));

    expect(onOpenResources).toHaveBeenCalledOnce();
    expect(screen.queryByRole("dialog", { name: "Mobile Navigation Menu" })).toBeNull();
  });
});
