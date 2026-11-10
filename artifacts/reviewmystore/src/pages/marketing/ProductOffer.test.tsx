import type { ReactNode } from "react";
import { useEffect } from "react";
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import ProductOffer from "./ProductOffer";

const mockState = vi.hoisted(() => ({
  mode: "LIVE" as "LIVE" | "TEST",
  trackEvent: vi.fn(),
}));

vi.mock("@/lib/analytics", () => ({ trackEvent: mockState.trackEvent }));
vi.mock("./layout", () => ({ MarketingLayout: ({ children }: { children: ReactNode }) => <>{children}</> }));
vi.mock("./use-page-meta", () => ({ usePageMeta: vi.fn() }));
vi.mock("../product-offer/offer-island", () => ({
  default: ({ onCatalog }: { onCatalog: (catalog: unknown, failed: boolean) => void }) => {
    useEffect(() => {
      onCatalog({
        products: [
          { id: "QR_PDF", name: "QR Code PDF", price: 99900, shipping: 0, total: 99900 },
          { id: "NFC_STANDEE", name: "NFC + QR Standee", price: 179900, shipping: 10000, total: 189900 },
        ],
        currency: "INR",
        checkoutEnabled: true,
        mode: mockState.mode,
        message: "",
        shippingArea: "India",
        deliveryEstimate: "7–10 days",
      }, false);
    }, []);
    return null;
  },
}));

beforeEach(() => {
  mockState.mode = "LIVE";
  mockState.trackEvent.mockReset();
  window.scrollTo = vi.fn() as unknown as typeof window.scrollTo;
});
afterEach(cleanup);

describe("product-offer funnel analytics", () => {
  it("shows a compact feature checklist without the duplicate product walkthroughs", async () => {
    render(<ProductOffer />);
    const features = screen.getByTestId("features-checklist");

    expect(features.querySelectorAll("li")).toHaveLength(8);
    expect(screen.getByText("Private Feedback Management")).toBeInTheDocument();
    expect(screen.getByText("Matching custom QR PDF included with NFC standee")).toBeInTheDocument();
    expect(screen.queryByText("Your QR, made with you.")).not.toBeInTheDocument();
    expect(screen.queryByText("QR Code PDF ₹999")).not.toBeInTheDocument();
  });

  it("puts gallery, quick links, product choices, and Buy now in the requested order", async () => {
    render(<ProductOffer />);

    const orderedBlocks = [
      screen.getByTestId("gallery-product"),
      screen.getByTestId("product-quick-links"),
      screen.getByTestId("product-choice-group"),
      screen.getByTestId("button-buy-now"),
    ];

    for (let index = 0; index < orderedBlocks.length - 1; index += 1) {
      expect(orderedBlocks[index].compareDocumentPosition(orderedBlocks[index + 1]) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    }

    expect(screen.getByTestId("product-quick-links")).toHaveClass("grid-cols-2");
    expect(screen.getByTestId("product-choice-group")).toHaveClass("grid-cols-2");
    await waitFor(() => expect(screen.getByTestId("button-buy-now")).toHaveTextContent("Buy now"));
  });

  it("shows the QR-only examples and clearly distinguishes standard from custom design", () => {
    render(<ProductOffer />);
    expect(screen.getByTestId("gallery-product")).toHaveClass("w-[92%]", "max-w-[32rem]");
    expect(screen.getByTestId("img-gallery-0")).toHaveClass("aspect-[4/5]", "object-contain");
    expect(screen.getByTestId("img-gallery-0")).toHaveAttribute("alt", "Example standard QR PDF for ICON Fitness; not a buyer-specific QR");
    expect(screen.getByTestId("button-gallery-thumb-0")).toHaveAttribute("aria-label", "Show ICON Fitness design example");
    expect(screen.getByTestId("gallery-controls")).not.toHaveClass("absolute");
    expect(screen.getByTestId("text-gallery-note")).toHaveTextContent("Custom design is included only with the ₹1,799 NFC standee");
    expect(screen.getByTestId("text-product-delivery-copy")).toHaveTextContent("Standard layout, personalized for your business");
  });

  it("switches to standee inspiration and custom-design fulfillment when selected", async () => {
    render(<ProductOffer />);
    await userEvent.click(screen.getByTestId("pill-product-NFC_STANDEE"));

    expect(screen.getByTestId("img-gallery-0")).toHaveAttribute("alt", "Illustrative standee design for an Indian restaurant");
    expect(screen.getByTestId("text-gallery-note")).toHaveTextContent("custom design prepared by our team after purchase");
    expect(screen.getByTestId("text-product-delivery-copy")).toHaveTextContent("Custom QR artwork");
  });

  it("tracks format changes and checkout opening with only the product ID", async () => {
    render(<ProductOffer />);
    await waitFor(() => expect(screen.getByTestId("button-buy-now")).toBeEnabled());

    await userEvent.click(screen.getByTestId("pill-product-NFC_STANDEE"));
    await userEvent.click(screen.getByTestId("button-buy-now"));

    expect(mockState.trackEvent).toHaveBeenNthCalledWith(1, "qr_product_selected", { product_id: "NFC_STANDEE" });
    expect(mockState.trackEvent).toHaveBeenNthCalledWith(2, "qr_checkout_opened", { product_id: "NFC_STANDEE" });
    expect(mockState.trackEvent).toHaveBeenCalledTimes(2);
  });

  it("does not track repeated selections or TEST mode activity", async () => {
    const { unmount } = render(<ProductOffer />);
    await waitFor(() => expect(screen.getByTestId("button-buy-now")).toBeEnabled());
    await userEvent.click(screen.getByTestId("pill-product-QR_PDF"));
    expect(mockState.trackEvent).not.toHaveBeenCalled();
    unmount();

    mockState.mode = "TEST";
    render(<ProductOffer />);
    await waitFor(() => expect(screen.getByTestId("button-buy-now")).toBeEnabled());
    await userEvent.click(screen.getByTestId("pill-product-NFC_STANDEE"));
    await userEvent.click(screen.getByTestId("button-buy-now"));
    expect(mockState.trackEvent).not.toHaveBeenCalled();
  });
});
