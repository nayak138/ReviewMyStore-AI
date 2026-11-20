import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { BusinessSearch } from "./business-search";

vi.mock("@workspace/api-client-react", () => ({
  useAutocompletePlaces: () => ({ data: { suggestions: [] }, isFetching: false }),
  getAutocompletePlacesQueryKey: (params: { input: string }) => ["autocomplete", params],
}));

describe("BusinessSearch accessible label", () => {
  it("names the search field independently of its placeholder", () => {
    render(<BusinessSearch onSelect={vi.fn()} />);

    expect(screen.getByRole("textbox", { name: "Search for your business" }))
      .toHaveAttribute("placeholder", "Search for your business by name...");
  });

  it("keeps the label when the checkout placeholder is used and text is entered", () => {
    render(
      <BusinessSearch
        onSelect={vi.fn()}
        placeholder="Business name and city"
      />,
    );
    const input = screen.getByRole("textbox", { name: "Search for your business" });

    expect(input).toHaveAttribute("placeholder", "Business name and city");
    fireEvent.change(input, { target: { value: "Example shop, Mumbai" } });

    expect(screen.getByRole("textbox", { name: "Search for your business" }))
      .toHaveValue("Example shop, Mumbai");
  });
});
