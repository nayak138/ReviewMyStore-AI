import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import App from "./App";
import { renderMarketingRoute } from "./marketing-prerender";
import { DEFAULT_META, marketingRouteMeta } from "./pages/marketing/route-meta";

describe("marketing prerender contract", () => {
  beforeEach(() => {
    cleanup();
    window.history.replaceState({}, "", "/");
  });

  afterEach(() => {
    cleanup();
    window.history.replaceState({}, "", "/");
  });

  it("renders the complete app route tree and one H1 for every indexable route", async () => {
    for (const route of Object.keys(marketingRouteMeta())) {
      const html = await renderMarketingRoute(route);
      const document = new DOMParser().parseFromString(html, "text/html");
      expect(document.querySelectorAll("h1").length, route).toBe(1);
      expect(document.body.textContent!.length, route).toBeGreaterThan(300);
      expect(document.querySelector('a[href="/terms"]'), route).not.toBeNull();
      expect(html, route).toContain("<!--$-->");
    }
  }, 30_000);

  it("prerenders the new homepage and its clearly illustrative demo", async () => {
    const html = await renderMarketingRoute("/");
    const document = new DOMParser().parseFromString(html, "text/html");
    expect(document.querySelector("h1")?.textContent).toContain(
      "Turn every customer visit into an opportunity.",
    );
    expect(document.querySelectorAll("#demo-generator")).toHaveLength(1);
    for (const anchor of ["#review-products", "#restaurants", "#restaurant-onboarding"]) {
      expect(document.querySelectorAll(anchor)).toHaveLength(1);
    }
    expect(document.querySelector('[data-testid="link-hero-buy-qr"]')?.getAttribute("href")).toBe("/product-offer");
    expect(document.querySelector('[data-testid="button-hero-request-trial"]')).not.toBeNull();
    expect(document.body.textContent).toContain("Illustrative");
    expect(document.body.textContent).toContain("No Commitment");
    expect(document.body.textContent).toContain("written quote");
    expect(document.body.textContent).toContain("Prices include applicable taxes.");
    expect(document.body.textContent).toContain("first 50 annual customers");
    expect(document.body.textContent).toContain("₹500");
    expect(document.body.textContent).toContain("₹3,000/year");
    expect(document.body.textContent).toContain("₹1,000");
    expect(document.body.textContent).toContain("₹6,000/year");
    expect(document.body.textContent).toContain("₹15,000");
    expect(document.body.textContent).toContain("up to 100 businesses");
    expect(
      document.querySelector('[data-testid="button-pricing-currency-INR"]')?.getAttribute("aria-pressed"),
    ).toBe("true");
    expect(document.body.textContent).toContain("Request a Call");
    expect(document.body.textContent).not.toMatch(/7\s*[- ]?day.{0,20}free trial|free.{0,20}trial/i);
    expect(DEFAULT_META.title).toBe("AI powered Google Reviews | 5-Star.AI");
    expect(DEFAULT_META.description).toContain("social media scheduling");
    expect(DEFAULT_META.description).toContain("customer-controlled AI-assisted Google review drafts");
    expect(DEFAULT_META.socialImage).toBe("/social/landing-hero-card-2026.png");
    expect(DEFAULT_META.socialImageAlt).toContain("AI powered Google Reviews");
  });

  it("prerenders the public contact details and direct contact links", async () => {
    const html = await renderMarketingRoute("/contactus");
    const document = new DOMParser().parseFromString(html, "text/html");

    expect(document.querySelector("h1")?.textContent).toBe("We’re here to help.");
    expect(
      document.querySelector('a[href="mailto:nayak138@gmail.com"]'),
    ).not.toBeNull();
    expect(
      document.querySelector('a[href="tel:+918260958168"]'),
    ).not.toBeNull();
    expect(document.body.textContent).toContain(
      "ODICHAT AI LAB PRIVATE LIMITED",
    );
    expect(document.body.textContent).toContain("Registered address");
    expect(document.body.textContent).toContain("Operational address");
    expect(document.body.textContent).toContain(
      "PLOT NO.- 129/1984, AT-MILLENIUM CITY",
    );
  });

  it("keeps the existing Terms route and includes the supplied legal terms", async () => {
    const html = await renderMarketingRoute("/terms");
    const document = new DOMParser().parseFromString(html, "text/html");
    const text = document.body.textContent ?? "";

    expect(document.querySelector("h1")?.textContent).toBe("Terms of Service");
    expect(text).toContain("ODICHAT AI LAB PVT LTD");
    expect(text).toContain("5-STAR.AI");
    expect(text).not.toMatch(/ReviewMyStore(?:\.ai)?/i);
    expect(text).not.toContain("5-Star.AI");
    expect(html).toContain('aria-label="5-STAR.AI home"');
    expect(marketingRouteMeta()["/terms"].title).toBe("Terms of Service — 5-STAR.AI");
    expect(text).toContain("₹500 or $6 per business per month");
    expect(text).toContain("₹3,000 or $36 for Reviews + Feedback");
    expect(text).toContain("first 50 annual business customers");
    expect(text).toContain("All displayed prices include applicable taxes");
    expect(text).toContain("Refunds");
    expect(text).toContain("if the personalized QR has not yet been printed on the standee");
    expect(text).toContain("payment-gateway charges and any taxes applicable to those charges");
    expect(text).toContain("Once the personalized QR has been printed on the standee, the order is not refundable");
    expect(text).toContain("16–30 days");
    expect(text).toContain("process an approved refund");
    expect(text).toContain("Force majeure");
    expect(text).toContain("laws of India");
    expect(text).toContain("Bhubaneswar, Odisha");
    expect(text).toContain("December 12, 2026");
    expect(text).toContain("does not constitute legal advice");
  });

  it("uses the approved company and SaaS names on the Privacy page", async () => {
    const html = await renderMarketingRoute("/privacy");
    const document = new DOMParser().parseFromString(html, "text/html");
    const text = document.body.textContent ?? "";

    expect(document.querySelector("h1")?.textContent).toBe("Privacy Policy");
    expect(text).toContain("ODICHAT AI LAB PVT LTD");
    expect(text).toContain("5-STAR.AI");
    expect(text).not.toMatch(/ReviewMyStore(?:\.ai)?/i);
    expect(text).not.toContain("5-Star.AI");
    expect(html).toContain('aria-label="5-STAR.AI home"');
    expect(marketingRouteMeta()["/privacy"].title).toBe("Privacy Policy — 5-STAR.AI");
  });

  it("keeps the original homepage available as a non-prerendered backup", async () => {
    expect(marketingRouteMeta()).not.toHaveProperty("/home-legacy");
    window.history.replaceState({}, "", "/home-legacy");
    render(<App />);
    const heading = await screen.findByRole(
      "heading",
      { level: 1 },
      { timeout: 10_000 },
    );
    expect(heading).toBeInTheDocument();
    expect(heading).toHaveTextContent("Your reputation deserves a system.");
  });

  it("opens the call request form from the new homepage", async () => {
    window.history.replaceState({}, "", "/");
    render(<App />);
    const requestCallButton = await screen.findByTestId(
      "button-hero-request-trial",
      {},
      { timeout: 10_000 },
    );
    fireEvent.click(requestCallButton);
    expect(
      await screen.findByRole("dialog", {}, { timeout: 10_000 }),
    ).toBeInTheDocument();
    expect(screen.getByRole("dialog")).toHaveTextContent(
      "our team will call to learn about your business",
    );
    expect(screen.getByRole("dialog")).toHaveTextContent("By submitting, you agree that our team may contact you about 5-Star.AI.");
  });

  it("refuses to render private or unknown routes into public HTML", async () => {
    for (const route of [
      "/dashboard",
      "/app/reviews",
      "/home-legacy",
      "/not-a-marketing-route",
    ]) {
      await expect(renderMarketingRoute(route)).rejects.toThrow("Cannot prerender non-marketing route");
    }
  });
});