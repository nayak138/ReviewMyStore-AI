import { act, cleanup, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { FlashSaleBanner } from "./FlashSaleBanner";

describe("FlashSaleBanner", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2030-04-05T06:06:00.000Z"));
  });

  afterEach(() => {
    cleanup();
    vi.useRealTimers();
  });

  it("counts down against the server deadline and hides at expiry", async () => {
    const receivedAt = Date.now();
    const serverNow = new Date(receivedAt).toISOString();
    const endsAt = new Date(receivedAt + 3_000).toISOString();
    const { rerender } = render(
      <FlashSaleBanner
        endsAt={endsAt}
        serverNow={serverNow}
        receivedAt={receivedAt}
        salePrice={149_900}
        originalPrice={199_900}
      />,
    );

    expect(screen.getByTestId("banner-flash-sale")).toBeInTheDocument();
    expect(screen.getByTestId("countdown-sec")).toHaveTextContent("03");
    await act(async () => { await vi.advanceTimersByTimeAsync(3_000); });
    rerender(
      <FlashSaleBanner
        endsAt={endsAt}
        serverNow={serverNow}
        receivedAt={receivedAt}
        salePrice={149_900}
        originalPrice={199_900}
      />,
    );
    expect(screen.queryByTestId("banner-flash-sale")).not.toBeInTheDocument();
  });

  it("stays hidden with no configured deadline", () => {
    const now = new Date().toISOString();
    const { container } = render(
      <FlashSaleBanner
        endsAt={null}
        serverNow={now}
        receivedAt={Date.now()}
        salePrice={149_900}
        originalPrice={199_900}
      />,
    );
    expect(container.firstChild).toBeNull();
  });
});
