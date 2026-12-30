import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { ProductOffer } from "@workspace/api-client-react";
import { RepoLandingPage } from "./RepoLandingPage";
import { revealLandingTarget } from "./compact-disclosure";
import "@/index.css";

const catalog: ProductOffer = {
  mode: "LIVE", currency: "INR", message: "", shippingArea: "", deliveryEstimate: "",
  checkoutEnabled: true, razorpayKeyId: "fixture", affordabilityOffer: { offerId: "fixture", discountAmount: 20_000 },
  flashSaleEndsAt: null, serverNow: new Date(),
  products: [
    { id: "QR_PDF", name: "QR PDF", price: 99_900, shipping: 0, total: 99_900 },
    { id: "NFC_STANDEE", name: "NFC Standee", price: 149_900, shipping: 0, total: 149_900 },
  ],
};
const initialUrl = location.href;
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  window.history.replaceState(null, "", initialUrl);
});

function assertInsideViewport(root: HTMLElement) {
  expect(document.documentElement.scrollWidth).toBeLessThanOrEqual(window.innerWidth + 1);
  expect(root.scrollWidth).toBeLessThanOrEqual(root.clientWidth + 1);
}

describe("compact homepage default and on-demand details", () => {
  it("keeps a short, uncropped sales page and reveals every previous detail when requested", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify(catalog), {
      status: 200, headers: { "Content-Type": "application/json" },
    })));
    const request = vi.fn();
    const { container } = render(<RepoLandingPage onRequestTrial={request} />);
    const root = container.querySelector<HTMLElement>(".landing-compact");
    if (!root) throw new Error("Compact homepage missing");

    await waitFor(() => {
      expect(screen.getByTestId("landing-price-QR_PDF")).toHaveTextContent("₹799");
      expect(screen.getByTestId("landing-price-NFC_STANDEE")).toHaveTextContent("₹1,299");
    });
    expect(screen.getByTestId("link-product-QR_PDF")).toHaveAttribute("href", "/product-offer#qr-pdf");
    expect(screen.getByTestId("link-product-NFC_STANDEE")).toHaveAttribute("href", "/product-offer#nfc-standee");

    for (const id of ["compact-restaurant-form", "compact-demo", "compact-features", "compact-pricing", "compact-faq"]) {
      expect(screen.getByTestId(id)).not.toHaveAttribute("open");
      expect(screen.getByTestId(id + "-summary").getBoundingClientRect().height).toBeGreaterThanOrEqual(44);
    }

    // Initial-state budget. The review worktree must also measure the exact
    // before/after page-height ratio against the merged PR #6 baseline.
    const maximumHeight = window.innerWidth >= 1024 ? 3400 : 6200;
    expect(root.getBoundingClientRect().height).toBeLessThanOrEqual(maximumHeight);
    assertInsideViewport(root);

    const photos = root.querySelectorAll<HTMLImageElement>(
      ".landing-v2-hero-photo, .landing-v2-product > img, .landing-v2-restaurant-visual > img",
    );
    expect(photos).toHaveLength(4);
    for (const photo of photos) {
      photo.scrollIntoView({ block: "center" });
      await waitFor(() => expect(photo.naturalWidth).toBeGreaterThan(0), { timeout: 5000 });
      expect(getComputedStyle(photo).objectFit, photo.alt).toBe("contain");
      expect(getComputedStyle(photo).position, photo.alt).not.toBe("absolute");
      const box = photo.getBoundingClientRect();
      expect(box.width, photo.alt).toBeGreaterThan(0);
      expect(box.left, photo.alt).toBeGreaterThanOrEqual(-1);
      expect(box.right, photo.alt).toBeLessThanOrEqual(window.innerWidth + 1);
      const adjacent = photo.parentElement?.querySelector<HTMLElement>(
        ".landing-v2-phone, .landing-v2-product-body, .landing-v2-guest-phone",
      );
      if (adjacent && adjacent.getBoundingClientRect().width > 0) {
        const other = adjacent.getBoundingClientRect();
        expect(box.right <= other.left + 1 || other.right <= box.left + 1 ||
          box.bottom <= other.top + 1 || other.bottom <= box.top + 1,
          photo.alt + " has an overlapping display panel").toBe(true);
      }
    }

    fireEvent.click(screen.getByRole("link", { name: "Set up your restaurant" }));
    expect(screen.getByTestId("compact-restaurant-form")).toHaveAttribute("open");
    expect(screen.getByTestId("restaurant-onboarding-form")).toBeVisible();
    expect(screen.getByTestId("button-restaurant-setup").getBoundingClientRect().height).toBe(64);
    assertInsideViewport(root);
    fireEvent.click(screen.getByTestId("compact-restaurant-form-summary"));

    fireEvent.click(screen.getByTestId("button-hero-see-demo"));
    expect(screen.getByTestId("compact-demo")).toHaveAttribute("open");
    expect(screen.getByTestId("textarea-demo-draft")).toBeVisible();
    // The supplemental product preview is not forced open by the demo button.
    expect(screen.getByTestId("compact-preview")).not.toHaveAttribute("open");
    fireEvent.click(screen.getByTestId("button-demo-business-mode"));
    expect(screen.getByTestId("textarea-demo-owner-review")).toBeVisible();
    fireEvent.click(screen.getByTestId("button-demo-generate"));
    expect((screen.getByTestId("textarea-demo-draft") as HTMLTextAreaElement).value).toContain("Thank you");
    assertInsideViewport(root);
    fireEvent.click(screen.getByTestId("compact-demo-summary"));

    revealLandingTarget("for-agencies");
    expect(screen.getByTestId("compact-features")).toHaveAttribute("open");
    expect(document.getElementById("for-agencies")).toBeVisible();
    fireEvent.click(screen.getByTestId("compact-features-summary"));

    revealLandingTarget("pricing");
    expect(screen.getByTestId("compact-pricing")).toHaveAttribute("open");
    fireEvent.click(screen.getByTestId("button-pricing-currency-USD"));
    expect(screen.getByTestId("price-reviews-monthly")).toHaveTextContent("$6");
    fireEvent.click(screen.getByTestId("button-pricing-request-0"));
    expect(request).toHaveBeenCalledWith("pricing");
    assertInsideViewport(root);
    fireEvent.click(screen.getByTestId("compact-pricing-summary"));

    fireEvent.click(screen.getByTestId("compact-faq-summary"));
    fireEvent.click(screen.getByTestId("button-faq-1"));
    expect(screen.getByTestId("text-faq-answer-1")).toBeVisible();
    fireEvent.click(screen.getByTestId("button-trial-section-request"));
    expect(request).toHaveBeenCalledWith("final_cta");
  });
});
