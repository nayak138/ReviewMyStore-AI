import { describe, expect, it } from "vitest";
import {
  isoToLocalDateTime,
  localDateTimeToIso,
} from "./cafeMenuTimeZone";

describe("Cafe menu timezone conversion", () => {
  it("uses the editable restaurant timezone rather than the browser timezone", () => {
    const iso = localDateTimeToIso("2026-01-20T11:15", "Asia/Kolkata");
    expect(iso).toBe("2026-01-20T05:45:00.000Z");
    expect(isoToLocalDateTime(iso, "Asia/Kolkata")).toBe("2026-01-20T11:15");
  });

  it("rejects local times skipped by a daylight-saving clock change", () => {
    expect(() =>
      localDateTimeToIso("2026-03-08T02:30", "America/New_York"),
    ).toThrow(/does not exist/);
  });

  it("chooses the earlier instant when a local time repeats", () => {
    expect(localDateTimeToIso("2026-11-01T01:30", "America/New_York")).toBe(
      "2026-11-01T05:30:00.000Z",
    );
  });
});
