import type { AnchorHTMLAttributes } from "react";
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { Footer, PolicyModal } from "./policy-footer";

vi.mock("wouter", () => ({
  Link: ({ href, children, ...props }: AnchorHTMLAttributes<HTMLAnchorElement>) => (
    <a href={href} {...props}>{children}</a>
  ),
}));

afterEach(cleanup);

describe("standalone landing footer", () => {
  it("provides crawlable links to the full content hubs and purchase page", () => {
    render(<Footer onRequestTrial={vi.fn()} />);
    for (const [name, href] of [
      ["About 5-Star.AI", "/about"],
      ["Best Practices & Resources", "/resources"],
      ["Google Reviews & Local SEO Blog", "/blog"],
      ["Buy a Google Review QR", "/product-offer"],
    ]) {
      expect(screen.getByRole("link", { name })).toHaveAttribute("href", href);
    }
  });

  it.each(["about", "resources"] as const)("links the retained %s popup to its full page", (type) => {
    render(<PolicyModal type={type} onClose={vi.fn()} />);
    expect(screen.getByRole("link")).toHaveAttribute("href", `/${type}`);
  });

  it("shows the official social destinations with safe new-tab links", () => {
    render(<Footer onRequestTrial={vi.fn()} />);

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
});
