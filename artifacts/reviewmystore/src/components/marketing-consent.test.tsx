import { act, fireEvent, render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { StrictMode } from "react";
import { Router } from "wouter";
import { memoryLocation } from "wouter/memory-location";
import { MarketingConsent, MarketingCookiePreferences, readMarketingConsent } from "./marketing-consent";

const KEY = "5star-marketing-consent-v1";
const events = () => (window as Window & { dataLayer: Record<string, unknown>[] }).dataLayer;
const views = () => events().filter(e => e.event === "marketing_page_view");
const updates = () => events().filter(e => e.event === "marketing_consent_update");
function mount(path = "/product-offer") {
  window.history.replaceState({}, "", path);
  const location = memoryLocation({ path });
  render(<StrictMode><Router hook={location.hook}><MarketingConsent /><MarketingCookiePreferences /></Router></StrictMode>);
  return (next: string) => act(() => {
    window.history.replaceState({}, "", next);
    location.navigate(next);
  });
}
function stored(choice: string, at = Date.now()) {
  localStorage.setItem(KEY, JSON.stringify({ version: 1, choice, at }));
}

describe("marketing cookie consent", () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    localStorage.clear();
    (window as Window & { dataLayer?: unknown[] }).dataLayer = [];
  });

  it("starts denied and does not send a marketing view before a choice", () => {
    mount();
    expect(screen.getByTestId("marketing-consent-banner")).toBeVisible();
    expect(updates()).toEqual([{ event: "marketing_consent_update", marketing_consent: "denied" }]);
    expect(views()).toHaveLength(0);
  });

  it("rejects, persists the choice, and never emits a marketing view", () => {
    const navigate = mount();
    fireEvent.click(screen.getByRole("button", { name: "Reject", exact: true }));
    expect(readMarketingConsent()).toBe("denied");
    expect(screen.queryByTestId("marketing-consent-banner")).not.toBeInTheDocument();
    navigate("/");
    expect(views()).toHaveLength(0);
  });

  it("accepts once, publishes exact destination URLs, and deduplicates same-path changes", () => {
    const navigate = mount();
    fireEvent.click(screen.getByRole("button", { name: "Accept marketing cookies" }));
    expect(readMarketingConsent()).toBe("granted");
    expect(views()).toHaveLength(1);
    expect(views()[0]).toMatchObject({ page_path: "/product-offer", page_location: window.location.href });
    navigate("/product-offer?source=example");
    navigate("/product-offer/");
    expect(views()).toHaveLength(1);
    navigate("/");
    expect(views()).toHaveLength(2);
    expect(views()[1]).toMatchObject({ page_path: "/", page_location: window.location.href });
  });

  it("restores accepted consent without StrictMode duplicating the initial view", () => {
    stored("granted");
    mount();
    expect(views()).toHaveLength(1);
    expect(screen.queryByTestId("marketing-consent-banner")).not.toBeInTheDocument();
  });

  it("allows withdrawal through the footer, and blocks subsequent views", () => {
    stored("granted");
    const navigate = mount();
    fireEvent.click(screen.getByRole("button", { name: "Cookie preferences" }));
    fireEvent.click(screen.getByRole("button", { name: "Reject", exact: true }));
    expect(updates().at(-1)?.marketing_consent).toBe("denied");
    navigate("/");
    expect(views()).toHaveLength(1);
  });

  it("hides on excluded routes and revokes effective permission until returning", () => {
    stored("granted");
    const navigate = mount();
    for (const path of ["/review/shop/campaign", "/r/example", "/admin/portal"]) {
      navigate(path);
      expect(screen.queryByTestId("marketing-consent-banner")).not.toBeInTheDocument();
    }
    expect(views()).toHaveLength(1);
    expect(updates().at(-1)?.marketing_consent).toBe("denied");
    navigate("/");
    expect(views()).toHaveLength(2);
    expect(updates().at(-1)?.marketing_consent).toBe("granted");
  });

  it("expires saved choices and fails closed on invalid storage", () => {
    stored("granted", Date.now() - 181 * 86400000);
    expect(readMarketingConsent()).toBeNull();
    localStorage.setItem(KEY, "{invalid");
    mount();
    expect(views()).toHaveLength(0);
    expect(screen.getByTestId("marketing-consent-banner")).toBeVisible();
  });

  it("handles blocked storage explicitly and synchronizes cross-tab withdrawal", () => {
    stored("granted");
    const navigate = mount();
    stored("denied");
    act(() => window.dispatchEvent(new StorageEvent("storage", { key: KEY })));
    navigate("/");
    expect(views()).toHaveLength(1);
    expect(updates().at(-1)?.marketing_consent).toBe("denied");
    fireEvent.click(screen.getByRole("button", { name: "Cookie preferences" }));
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => { throw new Error("blocked"); });
    fireEvent.click(screen.getByRole("button", { name: "Reject", exact: true }));
    expect(screen.getByRole("status")).toHaveTextContent("could not save");
    expect(views()).toHaveLength(1);
  });
});
