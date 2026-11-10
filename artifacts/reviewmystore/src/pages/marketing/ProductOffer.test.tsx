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
          { id: "NFC_STANDEE", name: "NFC + QR Standee", price: 179900, shipping: 8000, total: 187900 },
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
