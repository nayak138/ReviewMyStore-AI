import { act, render, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { Router } from "wouter";
import { memoryLocation } from "wouter/memory-location";
import { MarketingPageViewTracker } from "./marketing-pageview-tracker";

type DataLayerEvent = Record<string, unknown>;

function eventsForPageView(dataLayer: DataLayerEvent[]) {
  return dataLayer.filter((entry) => entry.event === "page_view");
}

function createTrackedLocation(path: string) {
  const location = memoryLocation({ path, record: true });
  const history = [path];
  let historyIndex = 0;

  function navigate(nextPath: string) {
    history.splice(historyIndex + 1);
    history.push(nextPath);
    historyIndex = history.length - 1;
    window.history.replaceState({}, "", nextPath);
    location.navigate(nextPath);
  }

  function back() {
    if (historyIndex === 0) return;
    historyIndex -= 1;
    window.history.replaceState({}, "", history[historyIndex]);
    location.navigate(history[historyIndex]);
  }

  function forward() {
    if (historyIndex >= history.length - 1) return;
    historyIndex += 1;
    window.history.replaceState({}, "", history[historyIndex]);
    location.navigate(history[historyIndex]);
  }

  return { location, navigate, back, forward };
}

describe("marketing Meta PageView route tracking", () => {
  let previousDataLayer: unknown;

  afterEach(() => {
    if (previousDataLayer === undefined) {
      delete (window as Window & { dataLayer?: unknown }).dataLayer;
    } else {
      (window as Window & { dataLayer?: unknown }).dataLayer = previousDataLayer;
    }
  });

  it("leaves direct-load PageViews to GTM DOM Ready without adding a duplicate", () => {
    previousDataLayer = (window as Window & { dataLayer?: unknown }).dataLayer;
    const dataLayer: DataLayerEvent[] = [];
    (window as Window & { dataLayer?: DataLayerEvent[] }).dataLayer = dataLayer;
    window.history.replaceState({}, "", "/product-offer");
    const { location } = createTrackedLocation("/product-offer");

    render(
      <Router hook={location.hook}>
        <MarketingPageViewTracker />
      </Router>,
    );

    expect(eventsForPageView(dataLayer)).toHaveLength(0);
  });

  it("emits one standard page_view for each marketing route change", async () => {
    previousDataLayer = (window as Window & { dataLayer?: unknown }).dataLayer;
    const dataLayer: DataLayerEvent[] = [];
    (window as Window & { dataLayer?: DataLayerEvent[] }).dataLayer = dataLayer;
    window.history.replaceState({}, "", "/");
    const navigation = createTrackedLocation("/");

    render(
      <Router hook={navigation.location.hook}>
        <MarketingPageViewTracker />
      </Router>,
    );

    act(() => navigation.navigate("/product-offer"));
    await waitFor(() => expect(eventsForPageView(dataLayer)).toHaveLength(1));
    expect(eventsForPageView(dataLayer)[0]).toMatchObject({
      event: "page_view",
      page_location: window.location.href,
      page_path: "/product-offer",
    });

    act(() => navigation.navigate("/"));
    await waitFor(() => expect(eventsForPageView(dataLayer)).toHaveLength(2));
    expect(eventsForPageView(dataLayer)[1]).toMatchObject({
      event: "page_view",
      page_location: window.location.href,
      page_path: "/",
    });

    act(() => navigation.navigate("/product-offer"));
    await waitFor(() => expect(eventsForPageView(dataLayer)).toHaveLength(3));
  });

  it("tracks browser back and forward route changes once each", async () => {
    previousDataLayer = (window as Window & { dataLayer?: unknown }).dataLayer;
    const dataLayer: DataLayerEvent[] = [];
    (window as Window & { dataLayer?: DataLayerEvent[] }).dataLayer = dataLayer;
    window.history.replaceState({}, "", "/");
    const navigation = createTrackedLocation("/");

    render(
      <Router hook={navigation.location.hook}>
        <MarketingPageViewTracker />
      </Router>,
    );

    act(() => navigation.navigate("/product-offer"));
    await waitFor(() => expect(eventsForPageView(dataLayer)).toHaveLength(1));
    act(() => navigation.navigate("/about"));
    await waitFor(() => expect(eventsForPageView(dataLayer)).toHaveLength(2));

    act(() => navigation.back());
    await waitFor(() => expect(eventsForPageView(dataLayer)).toHaveLength(3));
    expect(eventsForPageView(dataLayer)[2]).toMatchObject({
      page_path: "/product-offer",
      page_location: window.location.href,
    });

    act(() => navigation.forward());
    await waitFor(() => expect(eventsForPageView(dataLayer)).toHaveLength(4));
    expect(eventsForPageView(dataLayer)[3]).toMatchObject({
      page_path: "/about",
      page_location: window.location.href,
    });
  });

  it("does not emit PageViews for review, redirect, or dashboard routes", async () => {
    previousDataLayer = (window as Window & { dataLayer?: unknown }).dataLayer;
    const dataLayer: DataLayerEvent[] = [];
    (window as Window & { dataLayer?: DataLayerEvent[] }).dataLayer = dataLayer;
    window.history.replaceState({}, "", "/review/business/campaign");
    const navigation = createTrackedLocation("/review/business/campaign");

    render(
      <Router hook={navigation.location.hook}>
        <MarketingPageViewTracker />
      </Router>,
    );

    act(() => navigation.navigate("/r/short-code"));
    act(() => navigation.navigate("/dashboard"));
    await act(async () => Promise.resolve());
    expect(eventsForPageView(dataLayer)).toHaveLength(0);

    act(() => navigation.navigate("/product-offer"));
    await waitFor(() => expect(eventsForPageView(dataLayer)).toHaveLength(1));
  });

  it("does not duplicate events for query-only or normalized same-route changes", async () => {
    previousDataLayer = (window as Window & { dataLayer?: unknown }).dataLayer;
    const dataLayer: DataLayerEvent[] = [];
    (window as Window & { dataLayer?: DataLayerEvent[] }).dataLayer = dataLayer;
    window.history.replaceState({}, "", "/");
    const navigation = createTrackedLocation("/");

    render(
      <Router hook={navigation.location.hook}>
        <MarketingPageViewTracker />
      </Router>,
    );

    act(() => navigation.navigate("/product-offer?utm_source=test"));
    await waitFor(() => expect(eventsForPageView(dataLayer)).toHaveLength(1));
    act(() => navigation.navigate("/product-offer/"));
    await act(async () => Promise.resolve());
    expect(eventsForPageView(dataLayer)).toHaveLength(1);
  });
});
