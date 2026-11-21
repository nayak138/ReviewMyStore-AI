import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import type { ProductOrderStatus } from "@workspace/api-client-react";
import { OrderStatusPanel, SUCCESS_TEXT } from "./order-status";

const base: ProductOrderStatus = {
  id: "po_123", productId: "NFC_STANDEE", productName: "NFC + QR Standee", amount: 189900, shippingAmount: 10000,
  currency: "INR", mode: "LIVE", paymentStatus: "PENDING", provisioningStatus: "PENDING",
  fulfilmentStatus: "CONFIGURATION_PENDING", reviewPath: null, message: "Waiting for the bank.", createdAt: "2025-01-01T00:00:00Z",
};
const handlers = () => ({
  onCheck: vi.fn(),
  onResumePayment: vi.fn(),
  onCancelCheckout: vi.fn().mockResolvedValue(true),
  onStartOver: vi.fn(),
});
const renderPanel = (status: ProductOrderStatus | null, extra: Partial<Parameters<typeof OrderStatusPanel>[0]> = {}) =>
  render(<OrderStatusPanel status={status} loading={false} loadError={null} paymentStarted lastFailure={null} checking={false} resuming={false} cancelling={false} {...handlers()} {...extra} />);

describe("OrderStatusPanel", () => {
  it("shows and copies the real review link on success and after reload", async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, "clipboard", { value: { writeText }, configurable: true });
    const ready = { ...base, paymentStatus: "PAID" as const, provisioningStatus: "READY" as const, reviewPath: "/review/test-store/share-your-experience" };
    const { unmount } = renderPanel(ready);
    const link = screen.getByRole("link", { name: "Open review page" });
    expect(link.getAttribute("href")).toContain(ready.reviewPath);
    expect(screen.getByTestId("section-success-reference")).toBeInTheDocument();
    expect(screen.getByTestId("notice-email-folders")).toHaveTextContent("Spam, Promotions, Updates, or Junk");
    expect(screen.queryByTestId("text-order-product")).toBeNull();
    expect(screen.queryByTestId("text-save-reference")).toBeNull();
    fireEvent.click(screen.getByTestId("button-copy-review-link"));
    await waitFor(() => expect(writeText).toHaveBeenCalledWith(link.getAttribute("href")));
    unmount();
    renderPanel(ready);
    expect(screen.getByLabelText("Your review page link")).toHaveValue(link.getAttribute("href"));
    expect(screen.queryByTestId("button-resume-payment")).toBeNull();
  });

  it("keeps pending setup link-free and offers a visible refresh and error", () => {
    renderPanel({ ...base, paymentStatus: "PAID", provisioningStatus: "NEEDS_REVIEW" }, { loadError: "Try again shortly." });
    expect(screen.queryByTestId("link-review-page")).toBeNull();
    expect(screen.getByTestId("button-check-payment")).toHaveTextContent("Refresh setup status");
    expect(screen.getByRole("alert")).toHaveTextContent("Try again shortly.");
  });
  it("shows the exact success text once paid", () => {
    renderPanel({ ...base, paymentStatus: "PAID", message: SUCCESS_TEXT });
    expect(screen.getByTestId("text-status-message")).toHaveTextContent(SUCCESS_TEXT);
    expect(screen.getByTestId("text-status-message")).toHaveTextContent("campaign link and QR PDF");
    expect(screen.queryByTestId("text-save-reference")).toBeNull();
  });

  it("lets a cancelled pending payment be reopened, with a do-not-pay-twice warning", () => {
    renderPanel(base);
    expect(screen.getByTestId("button-check-payment")).toBeInTheDocument();
    expect(screen.getByTestId("button-resume-payment")).toHaveTextContent("Reopen payment window");
    expect(screen.getByTestId("text-pending-help")).toHaveTextContent("do not pay again");
  });

  it("offers a guarded cancel action for an unpaid checkout", async () => {
    const onCancelCheckout = vi.fn().mockResolvedValue(true);
    renderPanel(base, { onCancelCheckout });
    fireEvent.click(screen.getByTestId("button-cancel-checkout"));
    expect(screen.getByTestId("dialog-cancel-checkout")).toBeInTheDocument();
    expect(screen.getByTestId("dialog-cancel-checkout")).toHaveTextContent("cannot cancel a payment already submitted to Razorpay");
    fireEvent.click(screen.getByTestId("button-confirm-cancel-checkout"));
    await waitFor(() => expect(onCancelCheckout).toHaveBeenCalledOnce());
  });

  it("never offers payment for authorized or paid orders", () => {
    const { unmount } = renderPanel({ ...base, paymentStatus: "AUTHORIZED" });
    expect(screen.queryByTestId("button-resume-payment")).toBeNull();
    expect(screen.queryByTestId("button-cancel-checkout")).toBeNull();
    unmount();
    renderPanel({ ...base, paymentStatus: "PAID" });
    expect(screen.queryByTestId("button-resume-payment")).toBeNull();
    expect(screen.queryByTestId("button-cancel-checkout")).toBeNull();
    expect(screen.getByTestId("text-provisioning-pending")).toBeInTheDocument();
  });

  it("offers retry after a failed payment", () => {
    renderPanel({ ...base, paymentStatus: "FAILED" }, { lastFailure: "Card declined" });
    expect(screen.getByTestId("button-resume-payment")).toHaveTextContent("Try payment again");
    expect(screen.getByTestId("text-last-failure")).toHaveTextContent("Card declined");
  });

  it("shows a retryable error for a reloaded order that could not load", () => {
    renderPanel(null, { loadError: "The connection dropped." });
    expect(screen.getByTestId("button-retry-status")).toBeInTheDocument();
  });

  it("marks test orders", () => {
    renderPanel({ ...base, mode: "TEST", paymentStatus: "PAID" });
    expect(screen.getByTestId("banner-test-order")).toBeInTheDocument();
  });
});
