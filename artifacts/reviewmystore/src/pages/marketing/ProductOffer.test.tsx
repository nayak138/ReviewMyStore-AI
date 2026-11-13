import type { ReactNode } from "react";
import { useEffect } from "react";
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import ProductOffer from "./ProductOffer";

const mockState = vi.hoisted(() => ({
  mode: "LIVE" as "LIVE" | "TEST",
  promotion: false,
  nativeOffer: false,
  trackEvent: vi.fn(),
}));

vi.mock("@/lib/analytics", () => ({ trackEvent: mockState.trackEvent }));
vi.mock("./layout", () => ({ MarketingLayout: ({ children }: { children: ReactNode }) => <>{children}</> }));
vi.mock("./use-page-meta", () => ({ usePageMeta: vi.fn() }));
vi.mock("../product-offer/razorpay-offer-widget", () => ({
  RazorpayOfferWidget: ({ amount, offerId }: { amount: number; offerId: string }) =>
    <div data-testid="native-widget" data-amount={amount} data-offer={offerId} />,
}));
vi.mock("../product-offer/offer-island", () => ({
  default: ({ onCatalog }: { onCatalog: (catalog: unknown, failed: boolean) => void }) => {
    useEffect(() => {
      onCatalog({
        products: [
          { id: "QR_PDF", name: "QR Code PDF", price: 99900, shipping: 0, total: 99900 },
          {
            id: "NFC_STANDEE", name: "NFC + QR Standee",
            price: mockState.promotion ? 199900 : 179900,
            shipping: 10000,
            total: mockState.promotion ? 209900 : 189900,
          },
        ],
        currency: "INR",
        checkoutEnabled: true,
        mode: mockState.mode,
        message: "",
        shippingArea: "India",
        deliveryEstimate: "7–10 days",
        razorpayKeyId: "rzp_live_fixture",
        affordabilityOffer: mockState.nativeOffer ? { offerId: "offer_fixture", discountAmount: 10000 } : null,
        promotion: mockState.promotion
          ? { code: "SAVE200", discountAmount: 20000, expiresAt: new Date("2027-01-15T23:59:59+05:30") }
          : null,
      }, false);
    }, []);
    return null;
  },
}));

beforeEach(() => {
  mockState.mode = "LIVE";
  mockState.promotion = false;
  mockState.nativeOffer = false;
  mockState.trackEvent.mockReset();
  window.scrollTo = vi.fn() as unknown as typeof window.scrollTo;
});
afterEach(cleanup);

describe("product-offer funnel analytics", () => {
  it("shows the native offer and stacked totals for both products, keeping shipping correct", async () => {
    mockState.promotion = true;
    mockState.nativeOffer = true;
    render(<ProductOffer />);
    const banner = await screen.findByTestId("banner-razorpay-offer");
    expect(banner).toHaveTextContent("With both discounts: ₹699 total, no shipping fee.");
    expect(screen.getByTestId("native-widget")).toHaveAttribute("data-amount", "79900");
    expect(screen.getByTestId("native-widget")).toHaveAttribute("data-offer", "offer_fixture");
    await userEvent.click(screen.getByTestId("pill-product-NFC_STANDEE"));
    expect(banner).toHaveTextContent("With both discounts: ₹1,799 including ₹100 shipping.");
    expect(screen.getByTestId("native-widget")).toHaveAttribute("data-amount", "189900");
  });

  it("shows the separately configured test offer without leaving test mode", async () => {
    mockState.mode = "TEST";
    mockState.promotion = true;
    mockState.nativeOffer = true;
    render(<ProductOffer />);
    await screen.findByTestId("banner-test-mode");
    expect(screen.getByTestId("native-widget")).toHaveAttribute("data-offer", "offer_fixture");
  });

  it("advertises SAVE200 against both original prices and keeps standee shipping separate", async () => {
    mockState.promotion = true;
    render(<ProductOffer />);

    await waitFor(() => expect(screen.getByTestId("banner-save200")).toBeInTheDocument());
    expect(screen.getByTestId("banner-save200")).toHaveTextContent("Flat ₹200 off");
    expect(screen.getByTestId("banner-save200")).toHaveTextContent("Apply in Razorpay Checkout");
    expect(screen.getByTestId("text-product-price-QR_PDF")).toHaveTextContent("₹999");
    expect(screen.getByTestId("text-product-sale-price-QR_PDF")).toHaveTextContent("₹799");
    expect(screen.getByTestId("text-product-price-NFC_STANDEE")).toHaveTextContent("₹1,999");
    expect(screen.getByTestId("text-product-sale-price-NFC_STANDEE")).toHaveTextContent("₹1,799");
    expect(screen.getByTestId("pill-product-NFC_STANDEE")).toHaveTextContent("+ ₹100 shipping");
  });

  it("shows a compact feature checklist without the duplicate product walkthroughs", async () => {
    render(<ProductOffer />);
    const features = screen.getByTestId("features-checklist");

    expect(features.querySelectorAll("li")).toHaveLength(6);
    expect(Array.from(features.querySelectorAll("li"), (item) => item.textContent?.trim())).toEqual([
      "Digital Business Card",
      "Unlimited AI Google Reviews",
      "Negative Review Blocker",
      "One-Time Payment",
      "Lifetime WhatsApp Support",
      "SEO Keywords",
    ]);
    expect(features.querySelectorAll("svg")).toHaveLength(6);
    expect(screen.queryByText("Google rankings and review outcomes are not guaranteed.")).not.toBeInTheDocument();
    expect(screen.queryByText("Your QR, made with you.")).not.toBeInTheDocument();
    expect(screen.queryByText("QR Code PDF ₹999")).not.toBeInTheDocument();
  });

  it("puts gallery, quick links, product choices, and Buy now in the requested order", async () => {
    render(<ProductOffer />);

    const orderedBlocks = [
      screen.getByTestId("gallery-product"),
      screen.getByTestId("selected-product-name"),
      screen.getByTestId("product-quick-links"),
      screen.getByTestId("product-choice-group"),
      screen.getByTestId("button-buy-now"),
    ];

    for (let index = 0; index < orderedBlocks.length - 1; index += 1) {
      expect(orderedBlocks[index].compareDocumentPosition(orderedBlocks[index + 1]) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    }

    expect(screen.getByTestId("product-quick-links")).toHaveClass("grid-cols-2");
    expect(screen.getByTestId("product-choice-group")).toHaveClass("grid-cols-2");
    expect(screen.getByTestId("selected-product-name")).toHaveTextContent(
      "Unlimited AI Google Reviews QR (Only PDF File, Print Yourself)",
    );
    expect(screen.getByTestId("link-review-demo")).toHaveTextContent(/^AI Google Review Demo$/);
    expect(screen.getByTestId("link-review-demo")).toHaveClass("whitespace-normal", "sm:whitespace-nowrap");
    expect(screen.getByTestId("link-whatsapp-support")).toHaveTextContent("WhatsApp Support");
    expect(screen.getByTestId("text-product-price-QR_PDF")).toHaveTextContent("₹999");
    expect(screen.getByTestId("text-product-price-QR_PDF")).toHaveClass("text-lg", "font-extrabold");
    await waitFor(() => expect(screen.getByTestId("button-buy-now")).toHaveTextContent("Buy now"));
    expect(screen.getByTestId("button-buy-now")).toHaveClass("bg-success", "text-success-foreground");
  });

  it("shows QR PDF examples in the carousel with title-cased business names", async () => {
    render(<ProductOffer />);
    const firstQrImage = screen.getByTestId("img-gallery-0");
    expect(firstQrImage).toHaveClass("object-contain");
    expect(firstQrImage).toHaveAttribute("src", "/product-offer/qr-pdf-examples/icon-fitness-800.webp");
    expect(firstQrImage).toHaveAttribute(
      "srcset",
      "/product-offer/qr-pdf-examples/icon-fitness-400.webp 400w, /product-offer/qr-pdf-examples/icon-fitness-800.webp 800w, /product-offer/qr-pdf-examples/icon-fitness.webp 1200w",
    );
    expect(screen.getByRole("group", { name: "Choose a QR PDF example" }).querySelectorAll("button")).toHaveLength(4);
    expect(screen.getByRole("button", { name: "Show Diva Beauty Salon QR PDF example" })).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Next QR PDF example" }));
    expect(screen.getByTestId("img-gallery-1")).toHaveAttribute("alt", expect.stringContaining("Mirchi Masala"));
    expect(screen.queryByTestId("text-gallery-note")).not.toBeInTheDocument();
    expect(screen.queryByTestId("text-product-delivery-copy")).not.toBeInTheDocument();
    expect(screen.queryByText(/secure payment|shipping is shown at checkout|no refund after order confirmation/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/custom design|custom QR artwork/i)).not.toBeInTheDocument();
  });

  it("switches to standee examples without adding explanatory commentary", async () => {
    render(<ProductOffer />);
    await userEvent.click(screen.getByTestId("pill-product-NFC_STANDEE"));

    expect(screen.getByTestId("selected-product-name")).toHaveTextContent(
      "Unlimited AI Google Reviews QR Scan & NFC Tap Table Standee",
    );
    const mainImage = screen.getByTestId("img-gallery-0");
    expect(mainImage).toHaveAttribute("alt", "Illustrative NFC standee for an Indian restaurant");
    expect(mainImage).toHaveAttribute("src", "/product-offer/standee-examples/mirchi-masala-720.webp");
    expect(mainImage).toHaveAttribute(
      "srcset",
      "/product-offer/standee-examples/mirchi-masala-720.webp 720w, /product-offer/standee-examples/mirchi-masala-1200.webp 1200w",
    );
    const thumbnails = screen.getByRole("group", { name: "Choose a standee example" }).querySelectorAll("img");
    expect(Array.from(thumbnails, (image) => image.getAttribute("src"))).toEqual([
      "/product-offer/standee-examples/mirchi-masala-160.webp",
      "/product-offer/standee-examples/blush-glow-160.webp",
      "/product-offer/standee-examples/brightsmile-160.webp",
      "/product-offer/standee-examples/fitzone-160.webp",
    ]);
    expect(screen.getByTestId("button-gallery-previous")).toBeInTheDocument();
    expect(screen.getByTestId("button-gallery-next")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Show Beauty Salon standee example" })).toBeInTheDocument();
    await userEvent.click(screen.getByTestId("button-gallery-next"));
    expect(screen.getByTestId("img-gallery-1")).toHaveAttribute("alt", "Illustrative NFC standee for a beauty salon");
    expect(screen.queryByTestId("text-gallery-note")).not.toBeInTheDocument();
    expect(screen.queryByTestId("text-product-delivery-copy")).not.toBeInTheDocument();
    expect(screen.queryByText(/custom design|custom QR artwork/i)).not.toBeInTheDocument();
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
