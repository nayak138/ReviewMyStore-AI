import { describe, expect, it } from "vitest";
import type { PlaceDetails } from "@workspace/api-client-react";
import {
  applyPlaceDetails,
  buildPayload,
  duplicateKeywordKeys,
  emptyFormValues,
  liveErrors,
  missingRequiredFromPlace,
  type ManagedFormValues,
} from "./form-model";

const place = (over: Partial<PlaceDetails> = {}): PlaceDetails => ({
  placeId: "place-new",
  name: "Sharma Sweets",
  category: null,
  formattedAddress: null,
  phone: null,
  website: null,
  latitude: null,
  longitude: null,
  rating: null,
  userRatingCount: null,
  photoName: null,
  ...over,
});

const filled = (): ManagedFormValues => ({
  ...emptyFormValues(),
  name: "Old Shop",
  category: "Bakery",
  phone: "+91 141 236 7788",
  googlePlaceId: "place-old",
  address: "Old address",
  website: "https://old.example",
  instagramUrl: "https://instagram.com/old",
  facebookUrl: "https://facebook.com/old",
  whatsappNumber: "+91 98290 12345",
  latitude: "26.9",
  longitude: "75.8",
  googleRating: "4.1",
  googleReviewCount: "200",
  campaignName: "Diwali push",
  keywords: [{ key: "k1", label: "Ghewar", category: "PRODUCT_SERVICE" }],
});

describe("applyPlaceDetails", () => {
  it("clears Google-derived fields the new place lacks and social extras for a different place", () => {
    const next = applyPlaceDetails(filled(), place());
    expect(next).toMatchObject({
      name: "Sharma Sweets",
      category: "",
      phone: "",
      address: "",
      website: "",
      latitude: "",
      longitude: "",
      googleRating: "",
      googleReviewCount: "",
      googlePlaceId: "place-new",
      instagramUrl: "",
      facebookUrl: "",
      whatsappNumber: "",
    });
    expect(next.campaignName).toBe("Diwali push");
    expect(next.keywords).toHaveLength(1);
  });

  it("keeps social extras when the same place is re-selected", () => {
    const next = applyPlaceDetails(filled(), place({ placeId: "place-old" }));
    expect(next.instagramUrl).toBe("https://instagram.com/old");
  });

  it("reports required fields missing from Google", () => {
    expect(missingRequiredFromPlace(place())).toEqual(["Category", "Phone"]);
    expect(missingRequiredFromPlace(place({ category: "Sweet shop", phone: "+91 141 236 7788" }))).toEqual([]);
  });
});

describe("validation", () => {
  it("accepts HTTP website URLs in business details", () => {
    const result = buildPayload({ ...filled(), website: "http://old.example" });
    expect(result.errors.website).toBeUndefined();
    expect(result.payload?.business.website).toBe("http://old.example/");
  });

  it("flags duplicate keywords within the same category only", () => {
    const values = {
      ...filled(),
      keywords: [
        { key: "a", label: "Ghewar", category: "PRODUCT_SERVICE" as const },
        { key: "b", label: " ghewar ", category: "PRODUCT_SERVICE" as const },
        { key: "c", label: "Ghewar", category: "EXPERIENCE" as const },
      ],
    };
    expect([...duplicateKeywordKeys(values.keywords)]).toEqual(["b"]);
    expect(liveErrors(values).keywords).toMatch(/duplicate/i);
    expect(buildPayload(values).payload).toBeUndefined();
  });

  it("flags overlong business and campaign fields", () => {
    const values = { ...filled(), name: "x".repeat(201), campaignName: "y".repeat(121) };
    const errors = liveErrors(values);
    expect(errors.name).toMatch(/201 of 200/);
    expect(errors.campaignName).toMatch(/121 of 120/);
    expect(buildPayload(values).payload).toBeUndefined();
  });
});
