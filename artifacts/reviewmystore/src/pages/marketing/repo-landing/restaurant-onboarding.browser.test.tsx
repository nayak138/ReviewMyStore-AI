import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { RestaurantOnboarding } from "./restaurant-onboarding";
import "./landing-refresh.css";

afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
}

describe("restaurant onboarding touch layout", () => {
  it("keeps the submit button under the original tap during a delayed search, submission and successful confirmation", async () => {
    let completeLookup!: (response: Response) => void;
    let completePost!: (response: Response) => void;
    const fetchMock = vi.fn((url: unknown, options?: RequestInit) => {
      if (options?.method === "POST") return new Promise<Response>((resolve) => { completePost = resolve; });
      return new Promise<Response>((resolve) => { completeLookup = resolve; });
    });
    vi.stubGlobal("fetch", fetchMock);

    render(<div className="landing-v2-light" style={{ maxWidth: 480, margin: "0 auto", padding: 16 }}>
      <RestaurantOnboarding />
    </div>);
    for (const [label, value] of [
      ["Find your restaurant on Google", "Test venue"],
      ["City / locality", "Test city"],
      ["Contact name", "Test Owner"],
      ["Mobile / WhatsApp", "+91 98765 43210"],
      ["Email", "owner@example.test"],
    ]) {
      fireEvent.change(screen.getByLabelText(label), { target: { value } });
    }
    await waitFor(() => expect(completeLookup).toBeTypeOf("function"));

    const form = screen.getByTestId("restaurant-onboarding-form");
    const button = screen.getByTestId("button-restaurant-setup");
    button.scrollIntoView({ block: "center" });
    const original = button.getBoundingClientRect();
    expect(original.height).toBeGreaterThanOrEqual(44);
    const tapX = original.left + original.width / 2;
    const tapY = original.top + original.height / 2;
    const assertStableTap = () => {
      const current = button.getBoundingClientRect();
      expect(Math.abs(current.top - original.top)).toBeLessThanOrEqual(1);
      expect(Math.abs(current.left - original.left)).toBeLessThanOrEqual(1);
      expect(Math.abs(current.width - original.width)).toBeLessThanOrEqual(1);
      expect(Math.abs(current.height - original.height)).toBeLessThanOrEqual(1);
      expect(document.elementFromPoint(tapX, tapY)?.closest("button")).toBe(button);
    };
    expect(original.height).toBe(64);
    assertStableTap();
    fireEvent.submit(form);
    await waitFor(() => expect(button).toBeDisabled());
    assertStableTap();

    // Search results arriving after the first tap must not shift the controls.
    completeLookup(json({ suggestions: [
      { placeId: "fixture-1", mainText: "Test venue one", secondaryText: "Test locality", description: "Test venue one, Test locality" },
      { placeId: "fixture-2", mainText: "Test venue two", secondaryText: "Test locality", description: "Test venue two, Test locality" },
      { placeId: "fixture-3", mainText: "Test venue three", secondaryText: "Test locality", description: "Test venue three, Test locality" },
    ] }));
    await screen.findByText("Test venue three");
    assertStableTap();
    fireEvent.submit(form);
    expect(fetchMock.mock.calls.filter(([, options]) => options?.method === "POST")).toHaveLength(1);

    completePost(json({ id: "fixture-lead" }, 201));
    await screen.findByTestId("restaurant-onboarding-success");
    expect(button).toBeDisabled();
    assertStableTap();
    fireEvent.submit(form);
    expect(fetchMock.mock.calls.filter(([, options]) => options?.method === "POST")).toHaveLength(1);
  });
});
