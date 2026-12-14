import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { CafePublicActions } from "./CafePublicActions";
import type { PublicCafe } from "@workspace/api-client-react";

const emptyContact: PublicCafe["businessContact"] = {
  address: null,
  phone: null,
  website: null,
  instagramUrl: null,
  facebookUrl: null,
  whatsappNumber: null,
  latitude: null,
  longitude: null,
  placeImageUrl: null,
};

describe("Cafe public contact actions", () => {
  it("renders configured icons in the approved order and keeps Share last", () => {
    const { getByTestId } = render(
      <CafePublicActions
        name="Test Cafe"
        contact={{
          ...emptyContact,
          address: "1 Test Street",
          phone: "+911234567890",
          website: "https://example.com",
          instagramUrl: "https://instagram.com/test",
          facebookUrl: "https://facebook.com/test",
          whatsappNumber: "+911234567890",
          latitude: 30.7,
          longitude: 76.8,
        }}
        xUrl="https://x.com/test"
        youtubeUrl="https://youtube.com/@test"
      />,
    );
    const row = getByTestId("cafe-public-action-row");
    const labels = Array.from(row.querySelectorAll("a, button")).map((element) =>
      element.getAttribute("aria-label"),
    );

    expect(labels).toEqual([
      "Call",
      "WhatsApp",
      "Website",
      "Directions",
      "Save contact",
      "Facebook",
      "Instagram",
      "X/Twitter",
      "YouTube",
      "Share",
    ]);
    expect(screen.getByRole("button", { name: "Share" })).toBeInTheDocument();
  });

  it("hides unconfigured contact and social actions but always shows Share", () => {
    const { getByTestId, queryByRole } = render(
      <CafePublicActions name="Test Cafe" contact={emptyContact} />,
    );
    const row = getByTestId("cafe-public-action-row");
    const labels = Array.from(row.querySelectorAll("a, button")).map((element) =>
      element.getAttribute("aria-label"),
    );

    expect(labels).toEqual(["Share"]);
    expect(queryByRole("button", { name: "Save contact" })).not.toBeInTheDocument();
    expect(queryByRole("button", { name: "Share" })).toBeInTheDocument();
  });
});
