import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { ProductOffer } from "@workspace/api-client-react";
import { getCatalogPrice, RestaurantShowcase, ReviewProducts } from "./commerce-sections";
import { RestaurantOnboarding } from "./restaurant-onboarding";

const catalog: ProductOffer = {
  mode: "LIVE", currency: "INR", message: "", shippingArea: "", deliveryEstimate: "",
  checkoutEnabled: true, razorpayKeyId: "key", affordabilityOffer: { offerId: "sample", discountAmount: 20_000 },
  flashSaleEndsAt: null, serverNow: new Date(),
  products: [
    { id: "QR_PDF", name: "QR PDF", price: 99_900, shipping: 0, total: 99_900 },
    { id: "NFC_STANDEE", name: "NFC Standee", price: 149_900, shipping: 0, total: 149_900 },
  ],
};
function jsonResponse(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
}
afterEach(() => { cleanup(); vi.unstubAllGlobals(); vi.restoreAllMocks(); });

describe("homepage conversion pathways", () => {
  it("uses only an enabled live catalog and the existing checkout discount arithmetic", () => {
    expect(getCatalogPrice(catalog, "NFC_STANDEE")).toEqual({ amount: 129_900, original: 199_900, checkoutDiscountApplied: true });
    expect(getCatalogPrice(catalog, "QR_PDF")).toEqual({ amount: 79_900, original: 99_900, checkoutDiscountApplied: true });
    expect(getCatalogPrice({ ...catalog, affordabilityOffer: null }, "NFC_STANDEE")).toEqual({ amount: 149_900, original: 199_900, checkoutDiscountApplied: false });
    expect(getCatalogPrice({ ...catalog, affordabilityOffer: null }, "QR_PDF")).toEqual({ amount: 99_900, original: null, checkoutDiscountApplied: false });
    expect(getCatalogPrice({ ...catalog, mode: "TEST" }, "QR_PDF")).toBeNull();
    expect(getCatalogPrice({ ...catalog, checkoutEnabled: false }, "QR_PDF")).toBeNull();
    expect(getCatalogPrice(null, "NFC_STANDEE")).toBeNull();
  });

  it("renders exact rupee amounts and the same NFC reference price as the product offer", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(jsonResponse(catalog)));
    render(<ReviewProducts />);
    const qrPrice = screen.getByTestId("landing-price-QR_PDF");
    const nfcPrice = screen.getByTestId("landing-price-NFC_STANDEE");

    await waitFor(() => {
      expect(qrPrice.querySelector("strong")?.textContent).toBe("₹799");
      expect(nfcPrice.querySelector("strong")?.textContent).toBe("₹1,299");
    });
    expect(qrPrice.querySelector("s")?.textContent).toBe("₹999");
    expect(nfcPrice.querySelector("s")?.textContent).toBe("₹1,999");
    expect(qrPrice).toHaveTextContent("With current checkout offer");
    expect(nfcPrice).toHaveTextContent("With current checkout offer");
    expect(qrPrice).not.toHaveTextContent("₹79,900");
    expect(nfcPrice).not.toHaveTextContent("₹1,29,900");
  });

  it("shows catalog prices without claiming a checkout discount when no offer is active", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(jsonResponse({ ...catalog, affordabilityOffer: null })));
    render(<ReviewProducts />);
    const qrPrice = screen.getByTestId("landing-price-QR_PDF");
    const nfcPrice = screen.getByTestId("landing-price-NFC_STANDEE");
    await waitFor(() => {
      expect(qrPrice.querySelector("strong")?.textContent).toBe("₹999");
      expect(nfcPrice.querySelector("strong")?.textContent).toBe("₹1,499");
    });
    expect(qrPrice.querySelector("s")).toBeNull();
    expect(nfcPrice.querySelector("s")?.textContent).toBe("₹1,999");
    expect(nfcPrice).not.toHaveTextContent("With current checkout offer");
  });

  it("does not advertise test catalog prices", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(jsonResponse({ ...catalog, mode: "TEST" })));
    render(<ReviewProducts />);
    await waitFor(() => expect(fetch).toHaveBeenCalled());
    expect(screen.getByTestId("landing-price-QR_PDF")).toHaveTextContent("View live price");
    expect(screen.getByTestId("landing-price-NFC_STANDEE")).toHaveTextContent("View live price");
  });

  it("keeps both product cards linked to the existing offer page even if pricing is unavailable", async () => {
    vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new Error("offline")));
    render(<ReviewProducts />);
    expect(screen.getByTestId("link-product-QR_PDF")).toHaveAttribute("href", "/product-offer#qr-pdf");
    expect(screen.getByTestId("link-product-NFC_STANDEE")).toHaveAttribute("href", "/product-offer#nfc-standee");
    await waitFor(() => expect(screen.getByTestId("landing-price-NFC_STANDEE")).toHaveTextContent("View live price"));
  });

  it("advertises the six restaurant guest features and the setup form anchor", () => {
    render(<RestaurantShowcase />);
    for (const title of ["Digital Menu", "Surprise Me", "Guest Wi-Fi", "Table Games", "Offers & Discounts", "Google Reviews"]) {
      expect(screen.getByRole("heading", { name: title })).toBeInTheDocument();
    }
    expect(screen.getByText("Guest engagement analytics")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Set up your restaurant" })).toHaveAttribute("href", "#restaurant-onboarding");
  });
});

function enterContacts() {
  fireEvent.change(screen.getByLabelText("Contact name"), { target: { value: "Test Owner" } });
  fireEvent.change(screen.getByLabelText("Mobile / WhatsApp"), { target: { value: "+91 98765 43210" } });
  fireEvent.change(screen.getByLabelText("Email"), { target: { value: "owner@example.test" } });
}
function enterManualVenue() {
  fireEvent.change(screen.getByLabelText("Find your restaurant on Google"), { target: { value: "Test venue" } });
  fireEvent.change(screen.getByLabelText("City / locality"), { target: { value: "Test city" } });
  enterContacts();
}
describe("restaurant setup request", () => {
  it("submits manual venue details to the existing rate-limited lead endpoint and confirms success", async () => {
    const fetchMock = vi.fn().mockResolvedValue(jsonResponse({ id: "test-lead" }, 201));
    vi.stubGlobal("fetch", fetchMock);
    render(<RestaurantOnboarding />);
    enterManualVenue();
    fireEvent.submit(screen.getByTestId("restaurant-onboarding-form"));
    expect(await screen.findByTestId("restaurant-onboarding-success")).toHaveTextContent("Setup request received");
    const request = fetchMock.mock.calls.find(([url, options]) => String(url).includes("/public/demo-requests") && options?.method === "POST");
    expect(request).toBeDefined();
    const body = JSON.parse(String(request![1].body));
    expect(body).toMatchObject({ name: "Test Owner", company: "Test venue", email: "owner@example.test", phone: "+919876543210", leadType: "SINGLE_SHOP" });
    expect(body.message).toContain("Homepage — café/restaurant setup request");
    expect(body.message).toContain("manual entry");
  });

  it("captures the explicitly selected Google listing in the request, not an inferred venue", async () => {
    const fetchMock = vi.fn((url: unknown, options?: RequestInit) => Promise.resolve(
      options?.method === "POST"
        ? jsonResponse({ id: "test-lead" }, 201)
        : jsonResponse({ suggestions: [{ placeId: "test-place-id", mainText: "Example Café", secondaryText: "Test locality", description: "Example Café, Test locality" }] })
    ));
    vi.stubGlobal("fetch", fetchMock);
    render(<RestaurantOnboarding />);
    fireEvent.change(screen.getByLabelText("Find your restaurant on Google"), { target: { value: "Example" } });
    fireEvent.click(await screen.findByRole("button", { name: /Example Café/ }));
    expect(screen.getByTestId("restaurant-selected-place")).toHaveTextContent("Test locality");
    enterContacts();
    fireEvent.submit(screen.getByTestId("restaurant-onboarding-form"));
    await screen.findByTestId("restaurant-onboarding-success");
    const request = fetchMock.mock.calls.find(([, options]) => options?.method === "POST")!;
    expect(JSON.parse(String(request[1]?.body)).message).toContain("Google Place ID: test-place-id");
  });

  it("keeps the same submit control and search panel mounted during and after successful submission", async () => {
    let deliver!: (response: Response) => void;
    const fetchMock = vi.fn((url: unknown, options?: RequestInit) => {
      if (options?.method === "POST") return new Promise<Response>(resolve => { deliver = resolve; });
      return Promise.resolve(jsonResponse({ suggestions: [] }));
    });
    vi.stubGlobal("fetch", fetchMock);
    render(<RestaurantOnboarding />);
    enterManualVenue();
    await screen.findByText("No matching listings. Enter your venue details below.");
    const panel = screen.getByTestId("restaurant-google-suggestions");
    const button = screen.getByTestId("button-restaurant-setup");
    const form = screen.getByTestId("restaurant-onboarding-form");
    fireEvent.submit(form);
    expect(screen.getByTestId("restaurant-google-suggestions")).toBe(panel);
    expect(screen.getByTestId("button-restaurant-setup")).toBe(button);
    expect(button).toBeDisabled();
    fireEvent.submit(form);
    deliver(jsonResponse({ id: "test-lead" }, 201));
    await screen.findByTestId("restaurant-onboarding-success");
    expect(screen.getByTestId("restaurant-google-suggestions")).toBe(panel);
    expect(screen.getByTestId("button-restaurant-setup")).toBe(button);
    expect(button).toBeDisabled();
    fireEvent.submit(form);
    expect(fetchMock.mock.calls.filter(([, options]) => options?.method === "POST")).toHaveLength(1);
  });

  it("retains details on a rejected request and prevents an overlapping submit", async () => {
    let deliver!: (response: Response) => void;
    const fetchMock = vi.fn(() => new Promise<Response>(resolve => { deliver = resolve; }));
    vi.stubGlobal("fetch", fetchMock);
    render(<RestaurantOnboarding />);
    enterManualVenue();
    const form = screen.getByTestId("restaurant-onboarding-form");
    fireEvent.submit(form);
    fireEvent.submit(form);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    deliver(jsonResponse({}, 429));
    expect(await screen.findByRole("alert")).toHaveTextContent("Too many requests");
    expect(screen.getByLabelText("Contact name")).toHaveValue("Test Owner");
    expect(screen.queryByTestId("restaurant-onboarding-success")).not.toBeInTheDocument();
  });
});
