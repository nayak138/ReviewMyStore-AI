import { cleanup, render, screen, waitFor } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { RazorpayOfferWidget } from "./razorpay-offer-widget";

afterEach(() => {
  cleanup();
  delete window.RazorpayAffordabilitySuite;
});

it("renders only the configured discount and updates the amount when the product changes", async () => {
  const draw = vi.fn(() => {
    document.getElementById("razorpay-affordability-widget")?.appendChild(document.createElement("div"));
  });
  const ctor = vi.fn(function () { return { render: draw }; });
  window.RazorpayAffordabilitySuite = ctor;
  const { rerender, unmount } = render(<RazorpayOfferWidget keyId="rzp_test_fixture" amount={79900} offerId="offer_fixture" />);
  await waitFor(() => expect(draw).toHaveBeenCalledTimes(1));
  expect(ctor).toHaveBeenLastCalledWith({
    key: "rzp_test_fixture", amount: 79900,
    display: { offers: { offerIds: ["offer_fixture"] }, emi: false, cardlessEmi: false, paylater: false },
  });
  rerender(<RazorpayOfferWidget keyId="rzp_test_fixture" amount={189900} offerId="offer_fixture" />);
  await waitFor(() => expect(draw).toHaveBeenCalledTimes(2));
  expect(ctor).toHaveBeenLastCalledWith(expect.objectContaining({ amount: 189900 }));
  expect(document.getElementById("razorpay-affordability-widget")?.childElementCount).toBe(1);
  unmount();
  expect(document.getElementById("razorpay-affordability-widget")).toBeNull();
});

it("keeps checkout available when the native renderer fails", async () => {
  window.RazorpayAffordabilitySuite = vi.fn(function () { throw new Error("unavailable"); });
  render(<RazorpayOfferWidget keyId="rzp_test_fixture" amount={79900} offerId="offer_fixture" />);
  expect(await screen.findByRole("status")).toHaveTextContent("Check availability in Razorpay Checkout");
});
