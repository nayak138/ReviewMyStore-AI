import { describe, expect, it } from "vitest";
import {
  facebookUrlSchema,
  getMissingBusinessLinks,
  instagramUrlSchema,
  normalizeBusinessContactFields,
  phoneNumberSchema,
  safeWebsiteUrl,
  safePhoneHref,
  safePhoneNumber,
  safeSocialUrl,
  safeWhatsappHref,
  safeWhatsappNumber,
  websiteUrlSchema,
  whatsappNumberSchema,
} from "./urlValidation";

describe("public URL validation", () => {
  it("allows HTTP and HTTPS websites while rejecting unsafe URLs", () => {
    expect(safeWebsiteUrl("https://example.com")).toBe("https://example.com/");
    expect(safeWebsiteUrl("http://example.com")).toBe("http://example.com/");
    expect(safeWebsiteUrl("//example.com")).toBeNull();
    expect(safeWebsiteUrl("javascript:alert(1)")).toBeNull();
    expect(safeWebsiteUrl("ftp://example.com")).toBeNull();
    expect(safeWebsiteUrl("https://user:password@example.com")).toBeNull();
    expect(websiteUrlSchema.safeParse("http://example.com").success).toBe(true);
    expect(websiteUrlSchema.safeParse("javascript:alert(1)").success).toBe(false);
  });

  it("restricts social links to their expected HTTPS hosts", () => {
    expect(safeSocialUrl("https://www.instagram.com/example", "instagram")).toBe(
      "https://www.instagram.com/example",
    );
    expect(safeSocialUrl("http://instagram.com/example", "instagram")).toBeNull();
    expect(safeSocialUrl("https://evil.example/instagram", "instagram")).toBeNull();
    expect(safeSocialUrl("https://instagram.com:444/example", "instagram")).toBeNull();
    expect(safeSocialUrl("https://www.facebook.com/example", "facebook")).toBe(
      "https://www.facebook.com/example",
    );
    expect(safeSocialUrl("https://instagram.com/example", "facebook")).toBeNull();
    expect(instagramUrlSchema.safeParse("https://instagram.com.evil.test/x").success).toBe(false);
    expect(facebookUrlSchema.safeParse("http://facebook.com/example").success).toBe(false);
  });

  it("reports only safe contact link names that need owner attention", () => {
    expect(
      getMissingBusinessLinks({
        website: "javascript:alert('legacy value')",
        instagramUrl: "https://instagram.com.evil.test/store",
        facebookUrl: null,
      }),
    ).toEqual(["Website", "Instagram", "Facebook"]);
    expect(
      getMissingBusinessLinks({
        website: "http://northstar.example",
        instagramUrl: "https://instagram.com/northstar",
        facebookUrl: "https://facebook.com/northstar",
      }),
    ).toEqual([]);
  });

  it("normalizes only safe phone and WhatsApp link destinations", () => {
    expect(safePhoneNumber(" +1 (415) 555-0123 ")).toBe("+14155550123");
    expect(safePhoneHref("+1 (415) 555-0123")).toBe("tel:+14155550123");
    expect(safeWhatsappNumber("+1 (415) 555-0123")).toBe("14155550123");
    expect(safeWhatsappHref("+1 (415) 555-0123")).toBe(
      "https://wa.me/14155550123",
    );

    for (const invalid of [
      "tel:5551234567",
      "123-ABC-4567",
      "123456",
      "1".repeat(16),
    ]) {
      expect(safePhoneNumber(invalid)).toBeNull();
      expect(safePhoneHref(invalid)).toBeNull();
      expect(safeWhatsappHref(invalid)).toBeNull();
      expect(phoneNumberSchema.safeParse(invalid).success).toBe(false);
      expect(whatsappNumberSchema.safeParse(invalid).success).toBe(false);
    }

    expect(safePhoneNumber("(415) 555-0123")).toBe("4155550123");
    expect(safePhoneHref("(415) 555-0123")).toBe("tel:4155550123");
    expect(safeWhatsappNumber("(415) 555-0123")).toBeNull();
    expect(safeWhatsappHref("(415) 555-0123")).toBeNull();
    expect(safeWhatsappNumber("+04155550123")).toBeNull();
    expect(whatsappNumberSchema.safeParse("+04155550123").success).toBe(false);
    expect(phoneNumberSchema.safeParse("(415) 555-0123").success).toBe(true);
    expect(whatsappNumberSchema.safeParse("4155550123").error?.issues[0]?.message).toContain(
      "international WhatsApp number",
    );
  });

  it("converts blank form contact values to null and normalizes valid numbers", () => {
    expect(
      normalizeBusinessContactFields({
        phone: " (415) 555-0123 ",
        website: "",
        instagramUrl: null,
        facebookUrl: "",
        whatsappNumber: "+1 (415) 555-0123",
      }),
    ).toEqual({
      phone: "4155550123",
      website: null,
      instagramUrl: null,
      facebookUrl: null,
      whatsappNumber: "+14155550123",
    });
  });
});