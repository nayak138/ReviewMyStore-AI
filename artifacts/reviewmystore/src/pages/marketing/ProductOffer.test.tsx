import type { ReactNode } from "react";
import { act, cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import ProductOffer from "./ProductOffer";

const mockState = vi.hoisted(() => ({
  mode: "LIVE" as "LIVE" | "TEST",
  nativeOffer: false,
  flashSaleEndsAt: null as string | null,
  trackEvent: vi.fn(),
  fetch: vi.fn(),
}));

vi.mock("@/lib/analytics", () => ({ trackEvent: mockState.trackEvent }));
vi.mock("./layout", () => ({ MarketingLayout: ({ children }: { children: ReactNode }) => <>{children}</> }));
vi.mock("./use-page-meta", () => ({ usePageMeta: vi.fn() }));
beforeEach(() => {
  mockState.mode = "LIVE";
  mockState.nativeOffer = false;
  mockState.flashSaleEndsAt = null;
  mockState.trackEvent.mockReset();
  window.history.replaceState({}, "", "/product-offer");
  sessionStorage.clear();
  localStorage.clear();
  mockState.fetch.mockReset();
  mockState.fetch.mockResolvedValue({
    ok: true,
    json: async () => ({
      products: [
        { id: "QR_PDF", name: "Standard QR PDF", price: 99900, shipping: 0, total: 99900 },
        { id: "NFC_STANDEE", name: "NFC Standee", price: 149900, shipping: 0, total: 149900 },
      ],
      currency: "INR",
      checkoutEnabled: true,
      mode: mockState.mode,
      message: "",
      shippingArea: "India",
      deliveryEstimate: "7–10 days",
      razorpayKeyId: "rzp_live_fixture",
      affordabilityOffer: mockState.nativeOffer ? { offerId: "offer_fixture", discountAmount: 20000 } : null,
      flashSaleEndsAt: mockState.flashSaleEndsAt,
      serverNow: new Date().toISOString(),
    }),
  });
  vi.stubGlobal("fetch", mockState.fetch);
  window.scrollTo = vi.fn() as unknown as typeof window.scrollTo;
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

async function renderProductOfferReady() {
  const result = render(<ProductOffer />);
  await waitFor(() =>
    expect(screen.getByTestId("button-buy-now")).toHaveTextContent("Buy Now"),
  );
  return result;
}

describe("product-offer funnel analytics", () => {
  it("shows the native ₹200 offer and free standee shipping", async () => {
    mockState.nativeOffer = true;
    await renderProductOfferReady();
    const banner = await screen.findByTestId("banner-razorpay-offer");
    expect(banner).toHaveTextContent("Flat ₹200 extra Discount at Checkout");
    expect(screen.queryByText(/Subject to Razorpay’s offer validity/)).not.toBeInTheDocument();
    expect(screen.queryByTestId("razorpay-offer-widget-host")).not.toBeInTheDocument();
    expect(screen.getByTestId("pill-product-NFC_STANDEE")).toHaveAttribute("aria-checked", "true");
    expect(screen.getByTestId("button-buy-now")).toHaveTextContent("Buy Now — ₹1,299");
    await userEvent.click(screen.getByTestId("pill-product-QR_PDF"));
    expect(screen.getByTestId("button-buy-now")).toHaveTextContent("Buy Now — ₹799");
    expect(screen.queryByTestId("razorpay-offer-widget-host")).not.toBeInTheDocument();
    await userEvent.click(screen.getByTestId("pill-product-NFC_STANDEE"));
    expect(banner).toHaveTextContent("Flat ₹200 extra Discount at Checkout");
    expect(screen.queryByTestId("razorpay-offer-widget-host")).not.toBeInTheDocument();
    expect(screen.getByTestId("pill-product-NFC_STANDEE")).toHaveTextContent("₹1,999");
    expect(screen.getByTestId("pill-product-NFC_STANDEE")).toHaveTextContent("FREE Delivery");
  });

  it("preselects QR PDF from the homepage product fragment, with the correct amount", async () => {
    mockState.nativeOffer = true;
    window.history.replaceState({}, "", "/product-offer#qr-pdf");
    await renderProductOfferReady();
    expect(screen.getByTestId("pill-product-QR_PDF")).toHaveAttribute("aria-checked", "true");
    expect(screen.getByTestId("pill-product-NFC_STANDEE")).toHaveAttribute("aria-checked", "false");
    expect(screen.getByTestId("product-info-column")).toHaveAttribute("data-product-type", "pdf");
    expect(screen.getByTestId("button-buy-now")).toHaveTextContent("Buy Now — ₹799");
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    await userEvent.click(screen.getByTestId("pill-product-NFC_STANDEE"));
    expect(screen.getByTestId("button-buy-now")).toHaveTextContent("Buy Now — ₹1,299");
  });

  it("keeps the NFC standee selected for its product fragment", async () => {
    window.history.replaceState({}, "", "/product-offer#nfc-standee");
    await renderProductOfferReady();
    expect(screen.getByTestId("pill-product-NFC_STANDEE")).toHaveAttribute("aria-checked", "true");
    expect(screen.getByTestId("product-info-column")).toHaveAttribute("data-product-type", "standee");
  });

  it("keeps checkout closed until a buyer opens it", async () => {
    await renderProductOfferReady();

    expect(mockState.fetch).toHaveBeenCalledWith(
      `${import.meta.env.BASE_URL}api/v1/product-offer`,
      expect.objectContaining({ method: "GET", credentials: "same-origin" }),
    );
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();

    const buyButton = screen.getByTestId("button-buy-now");
    expect(buyButton).toBeEnabled();
    await userEvent.click(buyButton);
    expect(mockState.trackEvent).toHaveBeenCalledWith("qr_checkout_opened", {
      product_id: "NFC_STANDEE",
    });
    await act(async () => {
      await vi.dynamicImportSettled();
    });
    expect(screen.getByTestId("dialog-checkout")).toBeInTheDocument();
  });

  it("opens email-verified recovery directly from the recovery link", async () => {
    window.history.replaceState({}, "", "/product-offer#recover-order");
    await renderProductOfferReady();
    await act(async () => {
      await vi.dynamicImportSettled();
    });

    expect(screen.getByTestId("dialog-order-recovery")).toBeInTheDocument();
    expect(screen.getByLabelText("Checkout email")).toBeInTheDocument();
  });

  it("shows the separately configured test offer without leaving test mode", async () => {
    mockState.mode = "TEST";
    mockState.nativeOffer = true;
    await renderProductOfferReady();
    await screen.findByTestId("banner-test-mode");
    expect(await screen.findByTestId("banner-razorpay-offer")).toHaveTextContent("Flat ₹200 extra Discount at Checkout");
    expect(screen.queryByTestId("razorpay-offer-widget-host")).not.toBeInTheDocument();
  });

  it("uses standard list prices and no longer advertises the retired coupon", async () => {
    await renderProductOfferReady();

    expect(screen.getByTestId("text-product-price-QR_PDF")).toHaveTextContent("₹999");
    expect(screen.getByTestId("text-product-price-NFC_STANDEE")).toHaveTextContent("₹1,999");
    expect(screen.getByTestId("text-product-price-NFC_STANDEE")).not.toHaveTextContent("₹1,499");
    expect(screen.getByTestId("text-product-price-NFC_STANDEE").querySelector("s")).toHaveTextContent("₹1,999");
    expect(screen.queryByText(/SAVE200/)).not.toBeInTheDocument();
    expect(screen.queryByTestId("banner-save200")).not.toBeInTheDocument();
    expect(screen.getByTestId("pill-product-NFC_STANDEE")).toHaveTextContent("FREE Delivery");
  });

  it("shows the persisted flash-sale deadline only while the NFC standee is selected", async () => {
    mockState.flashSaleEndsAt = new Date(Date.now() + 120_000).toISOString();
    await renderProductOfferReady();

    const banner = screen.getByTestId("banner-flash-sale");
    expect(banner).toHaveTextContent("FLASH SALE");
    expect(banner).toHaveTextContent("Limited Offer");
    expect(banner).toHaveTextContent("₹1,299");
    expect(banner).not.toHaveTextContent("₹1,499");
    expect(banner).toHaveTextContent("₹1,999");
    const savedDeadline = banner.getAttribute("data-ends-at");

    await userEvent.click(screen.getByTestId("pill-product-QR_PDF"));
    expect(screen.queryByTestId("banner-flash-sale")).not.toBeInTheDocument();
    await userEvent.click(screen.getByTestId("pill-product-NFC_STANDEE"));
    expect(screen.getByTestId("banner-flash-sale")).toHaveAttribute("data-ends-at", savedDeadline);
  });

  it("shows a compact feature checklist without the duplicate product walkthroughs", async () => {
    await renderProductOfferReady();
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

  it("puts gallery, quick links, product choices, and Buy Now in the requested order", async () => {
    await renderProductOfferReady();

    const orderedBlocks = [
      screen.getByTestId("gallery-product"),
      screen.getByRole("heading", { level: 1, name: "Unlimited AI Google Reviews" }),
      screen.getByTestId("product-choice-group"),
      screen.getByTestId("button-buy-now"),
      screen.getByTestId("product-quick-links"),
    ];

    for (let index = 0; index < orderedBlocks.length - 1; index += 1) {
      expect(orderedBlocks[index].compareDocumentPosition(orderedBlocks[index + 1]) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    }

    expect(screen.getByTestId("product-quick-links")).toHaveClass("grid-cols-2");
    expect(screen.getByTestId("product-choice-group")).toHaveClass("grid-cols-2");
    expect(screen.queryByTestId("selected-product-name")).not.toBeInTheDocument();
    expect(screen.getByTestId("pill-product-NFC_STANDEE")).toHaveAttribute("aria-checked", "true");
    expect(screen.getByTestId("link-review-demo")).toHaveTextContent(/^AI Review Demo$/);
    expect(screen.getByTestId("link-review-demo")).toHaveAttribute("href", "https://5-star.ai/r/X6HKzATQBt");
    expect(screen.getByTestId("link-review-demo").querySelector(".rv-sparkles")).toHaveAttribute("aria-hidden", "true");
    expect(screen.getByTestId("link-review-demo").querySelectorAll(".rv-sparkles i")).toHaveLength(3);
    expect(screen.getByTestId("link-review-demo")).toHaveClass("whitespace-normal", "sm:whitespace-nowrap");
    expect(screen.getByTestId("link-whatsapp-support")).toHaveTextContent("WhatsApp Support");
    const whatsappUrl = new URL(screen.getByTestId("link-whatsapp-support").getAttribute("href")!);
    expect(`${whatsappUrl.origin}${whatsappUrl.pathname}`).toBe("https://wa.me/918260958168");
    expect(whatsappUrl.searchParams.get("text")).toBe(
      "Tell me more about 5-STAR.AI Google Reviews Product Offer",
    );
    expect(screen.getByTestId("text-product-price-QR_PDF")).toHaveTextContent("₹999");
    expect(screen.getByTestId("text-product-price-QR_PDF")).toHaveClass("text-lg", "font-extrabold");
    expect(screen.getByTestId("pill-product-QR_PDF")).toHaveTextContent("One-Time-Payment");
    expect(screen.getByTestId("pill-product-QR_PDF")).toHaveTextContent("Unlimited AI Reviews");
    expect(screen.getByTestId("pill-product-QR_PDF")).toHaveTextContent("Print Ready Softcopy");
    expect(screen.getByTestId("pill-product-QR_PDF")).toHaveTextContent(
      "Google Reviews QR PDF file. Print it yourself for customers to scan.",
    );
    expect(screen.getByTestId("pill-product-QR_PDF")).not.toHaveTextContent("FREE Delivery");
    expect(screen.getByTestId("pill-product-NFC_STANDEE")).toHaveTextContent("FREE Delivery");
    expect(screen.getByTestId("pill-product-NFC_STANDEE")).toHaveTextContent(
      "Table standee for Google Reviews with QR scan and NFC tap.",
    );
    expect(screen.queryByTestId("product-details")).not.toBeInTheDocument();
    for (const productId of ["QR_PDF", "NFC_STANDEE"] as const) {
      const card = screen.getByTestId(`pill-product-${productId}`);
      const description = card.querySelector(`[data-testid="description-product-${productId}"]`)!;
      expect(card.querySelector(".text-xs")?.compareDocumentPosition(description) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
      expect(description.compareDocumentPosition(screen.getByTestId(`text-product-price-${productId}`)) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    }
    await waitFor(() => expect(screen.getByTestId("button-buy-now")).toHaveTextContent("Buy Now"));
    expect(screen.getByTestId("button-banner-buy")).toHaveTextContent("Buy Now");
    expect(screen.getByTestId("button-buy-now")).toHaveClass("bg-success", "text-success-foreground");
  });

  it("shows QR PDF examples in the carousel with title-cased business names", async () => {
    await renderProductOfferReady();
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
    expect(firstQrImage).toHaveAttribute("sizes", "(min-width: 700px) 512px, 92vw");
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
    await renderProductOfferReady();
    expect(screen.getByTestId("pill-product-NFC_STANDEE")).toHaveAttribute("aria-checked", "true");
    expect(screen.getByTestId("product-info-column")).toHaveAttribute("data-product-type", "standee");
    const mainImage = screen.getByTestId("img-gallery-0");
    expect(mainImage).toHaveAttribute("alt", "Illustrative NFC standee for a dental practice");
    expect(mainImage).toHaveAttribute("src", "/product-offer/standee-examples/brightsmile-720.webp");
    expect(mainImage).toHaveAttribute(
      "srcset",
      "/product-offer/standee-examples/brightsmile-720.webp 720w, /product-offer/standee-examples/brightsmile-1200.webp 1200w",
    );
    const thumbnailGroup = screen.getByRole("group", { name: "Choose a standee example" });
    expect(mainImage.closest(".po-main-image")).toHaveAttribute("data-product-type", "standee");
    expect(thumbnailGroup).toHaveAttribute("data-product-type", "standee");
    const thumbnails = thumbnailGroup.querySelectorAll("img");
    expect(Array.from(thumbnails, (image) => image.getAttribute("src"))).toEqual([
      "/product-offer/standee-examples/brightsmile-160.webp",
      "/product-offer/standee-examples/mirchi-masala-160.webp",
      "/product-offer/standee-examples/blush-glow-160.webp",
      "/product-offer/standee-examples/fitzone-160.webp",
    ]);
    expect(screen.getByTestId("button-gallery-previous")).toBeInTheDocument();
    expect(screen.getByTestId("button-gallery-next")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Show Restaurant standee example" })).toBeInTheDocument();
    await userEvent.click(screen.getByTestId("button-gallery-next"));
    expect(screen.getByTestId("img-gallery-1")).toHaveAttribute("alt", "Illustrative NFC standee for an Indian restaurant");
    await userEvent.click(screen.getByTestId("pill-product-QR_PDF"));
    expect(screen.getByTestId("pill-product-QR_PDF")).toHaveAttribute("aria-checked", "true");
    await userEvent.click(screen.getByTestId("pill-product-NFC_STANDEE"));
    expect(screen.getByTestId("pill-product-NFC_STANDEE")).toHaveAttribute("aria-checked", "true");
    expect(screen.queryByTestId("text-gallery-note")).not.toBeInTheDocument();
    expect(screen.queryByTestId("text-product-delivery-copy")).not.toBeInTheDocument();
    expect(screen.queryByText(/custom design|custom QR artwork/i)).not.toBeInTheDocument();
  });

  it("tracks format changes and checkout opening with only the product ID", async () => {
    await renderProductOfferReady();
    await waitFor(() => expect(screen.getByTestId("button-buy-now")).toBeEnabled());

    await userEvent.click(screen.getByTestId("pill-product-QR_PDF"));
    await userEvent.click(screen.getByTestId("button-buy-now"));

    expect(mockState.trackEvent).toHaveBeenNthCalledWith(1, "qr_product_selected", { product_id: "QR_PDF" });
    expect(mockState.trackEvent).toHaveBeenNthCalledWith(2, "qr_checkout_opened", { product_id: "QR_PDF" });
    expect(mockState.trackEvent).toHaveBeenCalledTimes(2);
  });

  it("does not track repeated selections or TEST mode activity", async () => {
    const { unmount } = await renderProductOfferReady();
    await waitFor(() => expect(screen.getByTestId("button-buy-now")).toBeEnabled());
    await userEvent.click(screen.getByTestId("pill-product-NFC_STANDEE"));
    expect(mockState.trackEvent).not.toHaveBeenCalled();
    unmount();

    mockState.mode = "TEST";
    await renderProductOfferReady();
    await waitFor(() => expect(screen.getByTestId("button-buy-now")).toBeEnabled());
    await userEvent.click(screen.getByTestId("pill-product-QR_PDF"));
    await userEvent.click(screen.getByTestId("button-buy-now"));
    expect(mockState.trackEvent).not.toHaveBeenCalled();
  });
});
