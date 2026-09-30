import { describe, expect, it } from "vitest";
import { formatBusinessRenewalDate } from "./business-renewal-date";

describe("formatBusinessRenewalDate", () => {
  it("formats date-only values without shifting the UTC calendar day", () => {
    expect(formatBusinessRenewalDate("2026-01-01", "en-US")).toBe("Jan 1, 2026");
  });

  it("does not display a placeholder for missing or invalid dates", () => {
    expect(formatBusinessRenewalDate(null)).toBeNull();
    expect(formatBusinessRenewalDate(undefined)).toBeNull();
    expect(formatBusinessRenewalDate("2026-02-30")).toBeNull();
    expect(formatBusinessRenewalDate("not-a-date")).toBeNull();
  });
});