import { describe, expect, it } from "vitest";
import {
  businessNeedsKeywords,
  getReviewKeywordPreset,
  REVIEW_CATEGORY_OPTIONS,
  REVIEW_KEYWORD_CATALOG_COUNTS,
  REVIEW_KEYWORD_PRESETS,
  REVIEW_STANDARD_CATEGORIES,
  validateReviewKeywordSelection,
} from "@workspace/product-catalog";

describe("review keyword catalogue", () => {
  it("contains the requested complete category, subcategory, and keyword counts", () => {
    expect(REVIEW_STANDARD_CATEGORIES).toHaveLength(11);
    expect(REVIEW_CATEGORY_OPTIONS).toHaveLength(12);
    expect(REVIEW_CATEGORY_OPTIONS.at(-1)).toBe("Other");
    expect(REVIEW_KEYWORD_PRESETS).toHaveLength(49);
    expect(REVIEW_KEYWORD_CATALOG_COUNTS).toEqual({
      standardCategories: 11,
      subcategories: 49,
      productServiceKeywords: 490,
      experienceKeywords: 272,
      totalKeywords: 762,
    });
  });

  it("keeps the Multispecialty Hospital experience list exact", () => {
    expect(getReviewKeywordPreset("Healthcare", "Multispecialty Hospital")?.experience).toEqual([
      "Ease of admission",
      "Clarity of treatment explanations",
      "Coordination between departments",
      "Ward cleanliness",
      "Discharge instructions",
      "Clean & Hygienic",
    ]);
  });

  it("accepts a user-approved subset and rejects mismatched or duplicate values", () => {
    expect(validateReviewKeywordSelection({
      category: "Food and Beverage",
      subcategory: "Cafe",
      productKeywords: ["Espresso"],
      experienceKeywords: ["Drink taste"],
    })).toMatchObject({ valid: true, value: { needsKeywords: false } });
    expect(validateReviewKeywordSelection({
      category: "Food and Beverage",
      subcategory: "Gym",
      productKeywords: [],
      experienceKeywords: [],
    })).toEqual({ valid: false, error: "SUBCATEGORY_INVALID" });
    expect(validateReviewKeywordSelection({
      category: "Food and Beverage",
      subcategory: "Cafe",
      productKeywords: ["Espresso"],
      experienceKeywords: ["Espresso"],
    })).toEqual({ valid: false, error: "DUPLICATE_KEYWORD" });
  });

  it("accepts Other without a subcategory or presets and flags it for admin keywords", () => {
    const selection = validateReviewKeywordSelection({
      category: "Other",
      subcategory: "",
      productKeywords: [],
      experienceKeywords: [],
    });
    expect(selection).toMatchObject({ valid: true, value: { subcategory: null, needsKeywords: true } });
    expect(validateReviewKeywordSelection({
      category: "Other",
      subcategory: "Cafe",
      productKeywords: [],
      experienceKeywords: [],
    })).toEqual({ valid: false, error: "SUBCATEGORY_INVALID" });
    expect(businessNeedsKeywords("Other", [])).toBe(true);
    expect(businessNeedsKeywords(null, [])).toBe(false);
  });
});
