import type { AnchorHTMLAttributes, ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { MarketingLayout } from "./layout";
import { clearAttempt, saveAttempt } from "../product-offer/offer-model";

const docsUrl = "https://docs.5-star.ai/";
const mockReadOrder = vi.hoisted(() => vi.fn());

vi.mock("wouter", () => ({
  Link: ({ href, children, ...props }: AnchorHTMLAttributes<HTMLAnchorElement>) => (
    <a href={href} {...props}>{children}</a>
  ),
  useLocation: () => ["/", vi.fn()],
}));

vi.mock("@workspace/api-client-react", () => ({
  readProductOrder: mockReadOrder,
}));

vi.mock("@/components/book-demo-dialog-lazy", () => ({
  BookDemoDialog: ({ children }: { children: ReactNode }) => children,
}));

beforeEach(() => {
  window.scrollTo = vi.fn() as unknown as typeof window.scrollTo;
  window.sessionStorage.clear();
  mockReadOrder.mockReset();
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

describe("MarketingLayout footer", () => {
  it("shows the official Facebook, Instagram, and WhatsApp destinations", () => {
    render(<MarketingLayout><div /></MarketingLayout>);
    const expected = [
      ["5-Star.AI on Facebook", "https://www.facebook.com/p/5-StarAI-61594646582019/"],
      ["5-Star.AI on Instagram", "https://www.instagram.com/5_star.ai/"],
      ["5-Star.AI on WhatsApp", "https://wa.me/918260958168"],
    ] as const;

    for (const [label, href] of expected) {
      const link = screen.getByRole("link", { name: label });
      expect(link).toHaveAttribute("href", href);
      expect(link).toHaveAttribute("target", "_blank");
      expect(link).toHaveAttribute("rel", "noopener noreferrer");
    }
  });

  it("links to the public Docs page in a safe new tab", () => {
    render(<MarketingLayout><div /></MarketingLayout>);
    const docsLink = screen.getByRole("link", { name: "Docs" });
    expect(docsLink).toHaveAttribute("href", docsUrl);
    expect(docsLink).toHaveAttribute("target", "_blank");
    expect(docsLink).toHaveAttribute("rel", "noopener noreferrer");
    ["Blog", "Privacy", "Terms", "Contact", "About 5-STAR.AI"].forEach((name) =>
      expect(screen.getByRole("link", { name })).toBeInTheDocument(),
    );
    expect(screen.getByRole("link", { name: "Contact" })).toHaveAttribute(
      "href",
      "/contactus",
    );
  });

  it("is not dark unless the homepage opts in", () => {
    render(<MarketingLayout><div /></MarketingLayout>);
    expect(screen.getByTestId("marketing-root")).not.toHaveClass("marketing-dark");
    expect(screen.queryByTestId("button-floating-start-free")).not.toBeInTheDocument();
  });
});

describe("Mobile menu", () => {
  it("opens with expanded semantics and closes on Escape, restoring focus", () => {
    vi.useFakeTimers();
    render(<MarketingLayout><div /></MarketingLayout>);
    const toggle = screen.getByTestId("button-mobile-menu");
    expect(toggle).toHaveAttribute("aria-expanded", "false");
    fireEvent.click(toggle);
    expect(toggle).toHaveAttribute("aria-expanded", "true");
    expect(toggle).toHaveAttribute("aria-controls", "marketing-mobile-menu");
    expect(screen.getByTestId("mobile-menu")).toBeInTheDocument();
    fireEvent.keyDown(document, { key: "Escape" });
    expect(screen.queryByTestId("mobile-menu")).not.toBeInTheDocument();
    act(() => { vi.runAllTimers(); });
    expect(toggle).toHaveFocus();
  });

  it("closes on a same-page anchor and scrolls below the fixed header", () => {
    render(
      <MarketingLayout>
        <section id="pricing">Pricing</section>
      </MarketingLayout>,
    );
    fireEvent.click(screen.getByTestId("button-mobile-menu"));
    fireEvent.click(screen.getByTestId("link-mobile-pricing"));
    expect(screen.queryByTestId("mobile-menu")).not.toBeInTheDocument();
    expect(window.scrollTo).toHaveBeenCalledWith(expect.objectContaining({ behavior: expect.any(String) }));
    expect(window.location.hash).toBe("#pricing");
  });

  it("routes the Product header link to the product offer on desktop and mobile", () => {
    render(<MarketingLayout><div /></MarketingLayout>);
    expect(screen.getByTestId("link-nav-product")).toHaveAttribute("href", "/product-offer");

    fireEvent.click(screen.getByTestId("button-mobile-menu"));
    const mobileNavigation = within(screen.getByRole("navigation", { name: "Mobile navigation" }));
    expect(mobileNavigation.getByRole("link", { name: "Product" })).toHaveAttribute("href", "/product-offer");
  });

  it("uses instant scrolling when reduced motion is preferred", () => {
    window.matchMedia = vi.fn().mockReturnValue({ matches: true }) as unknown as typeof window.matchMedia;
    render(<MarketingLayout><section id="how-it-works" /></MarketingLayout>);
    fireEvent.click(screen.getByTestId("link-nav-how-it-works"));
    expect(window.scrollTo).toHaveBeenCalledWith(expect.objectContaining({ behavior: "auto" }));
  });
});

describe("pending order header control", () => {
  const savedAttempt = {
    requestId: "request-1",
    accessToken: "a".repeat(64),
    fingerprint: "fingerprint",
    orderId: "order-1",
    input: {
      productId: "QR_PDF" as const,
      business: { name: "Fixture shop", category: "Cafe", phone: "+91911112222" },
      acceptedTerms: true as const,
    },
  };
  const serverOrder = (paymentStatus: string, id = "order-1") => ({
    id,
    paymentStatus,
    productId: "QR_PDF",
    productName: "QR Code PDF",
    amount: 99900,
    shippingAmount: 0,
    currency: "INR",
    mode: "TEST",
    provisioningStatus: "PENDING",
    fulfilmentStatus: "CONFIGURATION_PENDING",
    reviewPath: null,
    message: "Awaiting payment",
    createdAt: new Date("2025-01-01T00:00:00Z"),
  });

  it("checks only the saved order through the guest-authorized status endpoint", async () => {
    saveAttempt(savedAttempt);
    mockReadOrder.mockResolvedValue(serverOrder("PENDING"));
    render(<MarketingLayout><div /></MarketingLayout>);

    const resume = await screen.findByRole("link", { name: "Resume your order" });
    expect(mockReadOrder).toHaveBeenCalledWith("order-1", {
      accessToken: "a".repeat(64),
    });
    expect(resume).toHaveAttribute("href", "/product-offer");
    expect(resume.getAttribute("href")).not.toContain("accessToken");
    expect(resume).toHaveClass("lg:hidden");
    expect(screen.getByTestId("mobile-header-actions").lastElementChild).toBe(
      screen.getByTestId("button-mobile-menu"),
    );
  });

  it.each(["PENDING", "FAILED"])("shows recovery for retryable %s orders", async (paymentStatus) => {
    saveAttempt(savedAttempt);
    mockReadOrder.mockResolvedValue(serverOrder(paymentStatus));
    render(<MarketingLayout><div /></MarketingLayout>);

    expect(await screen.findByRole("link", { name: "Resume your order" })).toBeInTheDocument();
  });

  it("shows and hides recovery when this tab saves or clears an order", async () => {
    const attemptBeforeOrderExists = { ...savedAttempt, orderId: undefined };
    saveAttempt(attemptBeforeOrderExists);
    mockReadOrder.mockResolvedValue(serverOrder("PENDING"));
    render(<MarketingLayout><div /></MarketingLayout>);

    await act(async () => {
      saveAttempt(savedAttempt);
    });
    expect(await screen.findByRole("link", { name: "Resume your order" })).toBeInTheDocument();

    await act(async () => {
      clearAttempt();
    });
    expect(screen.queryByRole("link", { name: "Resume your order" })).not.toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Recover an order" })).toHaveAttribute("href", "/product-offer#recover-order");
  });

  it.each(["PAID", "AUTHORIZED", "REVIEW_REQUIRED", "REFUNDED", "CANCELLED"])(
    "keeps recovery hidden for %s orders",
    async (paymentStatus) => {
      saveAttempt(savedAttempt);
      mockReadOrder.mockResolvedValue(serverOrder(paymentStatus));
      render(<MarketingLayout><div /></MarketingLayout>);

      await waitFor(() => expect(mockReadOrder).toHaveBeenCalledOnce());
      expect(screen.queryByRole("link", { name: "Resume your order" })).not.toBeInTheDocument();
    },
  );

  it("keeps a safe status-check link when the saved order cannot be verified", async () => {
    saveAttempt(savedAttempt);
    mockReadOrder.mockRejectedValue(new Error("Order unavailable"));
    const { rerender } = render(<MarketingLayout><div /></MarketingLayout>);
    await waitFor(() => expect(mockReadOrder).toHaveBeenCalledOnce());
    expect(screen.getByRole("link", { name: "Check saved order" })).toHaveAttribute("href", "/product-offer");
    rerender(<MarketingLayout><div /></MarketingLayout>);
    expect(mockReadOrder).toHaveBeenCalledOnce();
  });

  it("keeps recovery hidden when the server returns a different order", async () => {
    saveAttempt(savedAttempt);
    mockReadOrder.mockResolvedValue(serverOrder("PENDING", "different-order"));
    render(<MarketingLayout><div /></MarketingLayout>);

    await waitFor(() => expect(mockReadOrder).toHaveBeenCalledOnce());
    expect(screen.queryByRole("link", { name: "Resume your order" })).not.toBeInTheDocument();
  });

  it("does not query the server when this tab has no saved order", async () => {
    render(<MarketingLayout><div /></MarketingLayout>);
    await act(async () => {});

    expect(mockReadOrder).not.toHaveBeenCalled();
    expect(screen.queryByRole("link", { name: "Resume your order" })).not.toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Recover an order" })).toHaveAttribute("href", "/product-offer#recover-order");
  });

  it("is keyboard accessible and preserves the narrow mobile header touch targets", async () => {
    saveAttempt(savedAttempt);
    mockReadOrder.mockResolvedValue(serverOrder("FAILED"));
    render(<MarketingLayout><div /></MarketingLayout>);

    const resume = await screen.findByRole("link", { name: "Resume your order" });
    resume.focus();
    expect(resume).toHaveFocus();
    expect(resume).toHaveClass("min-h-[44px]", "min-w-[44px]");
    expect(screen.getByTestId("button-mobile-menu")).toHaveClass("min-h-[44px]", "min-w-[44px]");
    expect(screen.getByTestId("mobile-header-actions")).toHaveClass("shrink-0");
    expect(document.querySelector("[data-marketing-header] > div")).toHaveClass("gap-2", "px-3");
  });
});

describe("Mobile overlay containment", () => {
  const renderOpen = () => {
    render(
      <MarketingLayout>
        <a href="/behind" data-testid="behind">Behind</a>
      </MarketingLayout>,
    );
    fireEvent.click(screen.getByTestId("button-mobile-menu"));
  };

  it("makes main and footer inert and hidden while open, restoring on close", () => {
    renderOpen();
    const main = screen.getByRole("main", { hidden: true });
    const footer = document.querySelector("footer")!;
    expect(main).toHaveAttribute("inert");
    expect(main).toHaveAttribute("aria-hidden", "true");
    expect(footer).toHaveAttribute("inert");
    fireEvent.click(screen.getByTestId("button-mobile-menu"));
    expect(main).not.toHaveAttribute("inert");
    expect(footer).not.toHaveAttribute("aria-hidden");
  });

  it("loops Tab between the toggle and the last menu control in both directions", () => {
    renderOpen();
    const toggle = screen.getByTestId("button-mobile-menu");
    const last = screen.getByTestId("button-mobile-trial");
    last.focus();
    fireEvent.keyDown(document, { key: "Tab" });
    expect(toggle).toHaveFocus();
    fireEvent.keyDown(document, { key: "Tab", shiftKey: true });
    expect(last).toHaveFocus();
    screen.getByTestId("behind").focus();
    fireEvent.keyDown(document, { key: "Tab" });
    expect(toggle).toHaveFocus();
  });

  it("does not close the menu or trap Tab while a dialog is open", () => {
    renderOpen();
    const dialog = document.createElement("div");
    dialog.setAttribute("role", "dialog");
    dialog.setAttribute("data-state", "open");
    const field = document.createElement("input");
    dialog.appendChild(field);
    document.body.appendChild(dialog);
    field.focus();
    fireEvent.keyDown(document, { key: "Tab" });
    expect(field).toHaveFocus();
    fireEvent.keyDown(document, { key: "Escape" });
    expect(screen.getByTestId("mobile-menu")).toBeInTheDocument();
    dialog.remove();
    fireEvent.keyDown(document, { key: "Escape" });
    expect(screen.queryByTestId("mobile-menu")).not.toBeInTheDocument();
  });

  it("keeps native behaviour for modified clicks on section links", () => {
    render(<MarketingLayout><section id="pricing" /></MarketingLayout>);
    const link = screen.getByTestId("link-nav-pricing");
    const allowed = fireEvent.click(link, { metaKey: true });
    expect(allowed).toBe(true);
    expect(window.scrollTo).not.toHaveBeenCalled();
    const middle = fireEvent.click(link, { ctrlKey: true });
    expect(middle).toBe(true);
  });
});
