import type { ReactNode } from "react";
import { useEffect } from "react";
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import ProductOffer from "./ProductOffer";

const mockState = vi.hoisted(() => ({
  mode: "LIVE" as "LIVE" | "TEST",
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
            price: 179900,
            shipping: 10000,
            total: 189900,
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
      }, false);
    }, []);
    return null;
  },
}));

beforeEach(() => {
  mockState.mode = "LIVE";
  mockState.nativeOffer = false;
  mockState.trackEvent.mockReset();
  window.scrollTo = vi.fn() as unknown as typeof window.scrollTo;
});
afterEach(cleanup);

describe("product-offer funnel analytics", () => {
  it("shows the native offer for both products while keeping shipping separate", async () => {
    mockState.nativeOffer = true;
    render(<ProductOffer />);
    const banner = await screen.findByTestId("banner-razorpay-offer");
    expect(banner).toHaveTextContent("Extra ₹100 off with the Razorpay offer");
    expect(screen.queryByText(/Subject to Razorpay’s offer validity/)).not.toBeInTheDocument();
    expect(screen.getByTestId("pill-product-NFC_STANDEE")).toHaveAttribute("aria-checked", "true");
    expect(screen.getByTestId("native-widget")).toHaveAttribute("data-amount", "189900");
    expect(screen.getByTestId("native-widget")).toHaveAttribute("data-offer", "offer_fixture");
    await userEvent.click(screen.getByTestId("pill-product-QR_PDF"));
    expect(screen.getByTestId("native-widget")).toHaveAttribute("data-amount", "99900");
    await userEvent.click(screen.getByTestId("pill-product-NFC_STANDEE"));
    expect(banner).toHaveTextContent("Extra ₹100 off with the Razorpay offer");
    expect(screen.getByTestId("native-widget")).toHaveAttribute("data-amount", "189900");
    expect(screen.getByTestId("pill-product-NFC_STANDEE")).toHaveTextContent("₹1,799");
    expect(screen.getByTestId("pill-product-NFC_STANDEE")).toHaveTextContent("+ ₹100 shipping");
  });

  it("shows the separately configured test offer without leaving test mode", async () => {
    mockState.mode = "TEST";
    mockState.nativeOffer = true;
    render(<ProductOffer />);
    await screen.findByTestId("banner-test-mode");
    expect(screen.getByTestId("native-widget")).toHaveAttribute("data-offer", "offer_fixture");
  });

  it("uses standard list prices and no longer advertises the retired coupon", async () => {
    render(<ProductOffer />);

    expect(screen.getByTestId("text-product-price-QR_PDF")).toHaveTextContent("₹999");
    expect(screen.getByTestId("text-product-price-NFC_STANDEE")).toHaveTextContent("₹1,799");
    expect(screen.queryByText(/SAVE200/)).not.toBeInTheDocument();
    expect(screen.queryByTestId("banner-save200")).not.toBeInTheDocument();
    expect(screen.getByTestId("pill-product-NFC_STANDEE")).toHaveTextContent("+ ₹100 shipping");
  });

  it("shows a compact feature checklist without the duplicate product walkthroughs", async () => {
    render(<ProductOffer />);
    const features = screen.getByTestId("features-checklist");

    expect(features.querySelectorAll("li")).toHaveLength(6);
    expect(Array.from(features.querySelectorAll("li strong"), (item) => item.textContent?.trim())).toEqual([
      "Digital Business Card",
      "Unlimited AI Google Reviews",
      "Negative Review Blocker",
      "One-Time Payment",
      "Lifetime WhatsApp Support",
      "SEO Keywords",
    ]);
    expect(Array.from(features.querySelectorAll("li .po-feature-copy > span"), (item) => item.textContent?.trim())).toHaveLength(6);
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
      "Unlimited AI Google Reviews QR Scan & NFC Tap Table Standee",
    );
    expect(screen.getByTestId("pill-product-NFC_STANDEE")).toHaveAttribute("aria-checked", "true");
    expect(screen.getByTestId("link-review-demo")).toHaveTextContent(/^AI Review Demo$/);
    expect(screen.getByTestId("link-review-demo").querySelector(".rv-sparkles")).toHaveAttribute("aria-hidden", "true");
    expect(screen.getByTestId("link-review-demo").querySelectorAll(".rv-sparkles i")).toHaveLength(3);
    expect(screen.getByTestId("link-review-demo")).toHaveClass("whitespace-normal", "sm:whitespace-nowrap");
    expect(screen.getByTestId("link-whatsapp-support")).toHaveTextContent("WhatsApp Support");
    expect(screen.getByTestId("text-product-price-QR_PDF")).toHaveTextContent("₹999");
    expect(screen.getByTestId("text-product-price-QR_PDF")).toHaveClass("text-lg", "font-extrabold");
    await waitFor(() => expect(screen.getByTestId("button-buy-now")).toHaveTextContent("Buy now"));
    expect(screen.getByTestId("button-buy-now")).toHaveClass("bg-success", "text-success-foreground");
  });

  it("shows QR PDF examples in the carousel with title-cased business names", async () => {
    render(<ProductOffer />);
    await userEvent.click(screen.getByTestId("pill-product-QR_PDF"));
    expect(screen.getByTestId("product-info-column")).toHaveAttribute("data-product-type", "pdf");
    const firstQrImage = screen.getByTestId("img-gallery-0");
    expect(firstQrImage.closest(".po-main-image")).toHaveAttribute("data-product-type", "pdf");
    expect(screen.getByRole("group", { name: "Choose a QR PDF example" })).toHaveAttribute("data-product-type", "pdf");
    expect(firstQrImage).toHaveClass("object-contain");
    expect(firstQrImage).toHaveAttribute("src", "/product-offer/qr-pdf-examples/canva-fitzone-800.webp");
    expect(firstQrImage).toHaveAttribute(
      "srcset",
      "/product-offer/qr-pdf-examples/canva-fitzone-400.webp 400w, /product-offer/qr-pdf-examples/canva-fitzone-800.webp 800w, /product-offer/qr-pdf-examples/canva-fitzone.webp 1200w",
    );
    expect(screen.getByRole("group", { name: "Choose a QR PDF example" }).querySelectorAll("button")).toHaveLength(4);
    expect(screen.getByRole("button", { name: "Show Blush & Glow QR PDF example" })).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Next QR PDF example" }));
    expect(screen.getByTestId("img-gallery-1")).toHaveAttribute("alt", expect.stringContaining("Mirchi Masala"));
    expect(screen.queryByTestId("text-gallery-note")).not.toBeInTheDocument();
    expect(screen.queryByTestId("text-product-delivery-copy")).not.toBeInTheDocument();
    expect(screen.queryByText(/secure payment|shipping is shown at checkout|no refund after order confirmation/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/custom design|custom QR artwork/i)).not.toBeInTheDocument();
  });

  it("switches to standee examples without adding explanatory commentary", async () => {
    render(<ProductOffer />);
    expect(screen.getByTestId("pill-product-NFC_STANDEE")).toHaveAttribute("aria-checked", "true");
    expect(screen.getByTestId("product-info-column")).toHaveAttribute("data-product-type", "standee");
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
    const thumbnailGroup = screen.getByRole("group", { name: "Choose a standee example" });
    expect(mainImage.closest(".po-main-image")).toHaveAttribute("data-product-type", "standee");
    expect(thumbnailGroup).toHaveAttribute("data-product-type", "standee");
    const thumbnails = thumbnailGroup.querySelectorAll("img");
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
    await userEvent.click(screen.getByTestId("pill-product-QR_PDF"));
    expect(screen.getByTestId("selected-product-name")).toHaveTextContent(
      "Unlimited AI Google Reviews QR (Only PDF File, Print Yourself)",
    );
    await userEvent.click(screen.getByTestId("pill-product-NFC_STANDEE"));
    expect(screen.getByTestId("selected-product-name")).toHaveTextContent(
      "Unlimited AI Google Reviews QR Scan & NFC Tap Table Standee",
    );
    expect(screen.queryByTestId("text-gallery-note")).not.toBeInTheDocument();
    expect(screen.queryByTestId("text-product-delivery-copy")).not.toBeInTheDocument();
    expect(screen.queryByText(/custom design|custom QR artwork/i)).not.toBeInTheDocument();
  });

  it("tracks format changes and checkout opening with only the product ID", async () => {
    render(<ProductOffer />);
    await waitFor(() => expect(screen.getByTestId("button-buy-now")).toBeEnabled());

    await userEvent.click(screen.getByTestId("pill-product-QR_PDF"));
    await userEvent.click(screen.getByTestId("button-buy-now"));

    expect(mockState.trackEvent).toHaveBeenNthCalledWith(1, "qr_product_selected", { product_id: "QR_PDF" });
    expect(mockState.trackEvent).toHaveBeenNthCalledWith(2, "qr_checkout_opened", { product_id: "QR_PDF" });
    expect(mockState.trackEvent).toHaveBeenCalledTimes(2);
  });

  it("does not track repeated selections or TEST mode activity", async () => {
    const { unmount } = render(<ProductOffer />);
    await waitFor(() => expect(screen.getByTestId("button-buy-now")).toBeEnabled());
    await userEvent.click(screen.getByTestId("pill-product-NFC_STANDEE"));
    expect(mockState.trackEvent).not.toHaveBeenCalled();
    unmount();

    mockState.mode = "TEST";
    render(<ProductOffer />);
    await waitFor(() => expect(screen.getByTestId("button-buy-now")).toBeEnabled());
    await userEvent.click(screen.getByTestId("pill-product-QR_PDF"));
    await userEvent.click(screen.getByTestId("button-buy-now"));
    expect(mockState.trackEvent).not.toHaveBeenCalled();
  });
});
