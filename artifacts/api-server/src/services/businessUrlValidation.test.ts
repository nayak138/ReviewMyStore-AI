import assert from "node:assert/strict";
import { test } from "node:test";
import { CreateBusinessBody, UpdateBusinessBody } from "@workspace/api-zod";
import {
  InvalidBusinessContactError,
  invalidLegacyBusinessUrls,
  normalizeBusinessUrls,
  normalizeCheckoutPhoneNumber,
  normalizeCheckoutWhatsappNumber,
  safePublicHttpUrl,
  safePublicPhoneNumber,
  safePublicSocialUrl,
  safePublicWhatsappNumber,
} from "./businessUrlValidation";

test("normalizes valid contact URLs and phone numbers", () => {
  assert.deepEqual(
    normalizeBusinessUrls({
      website: " https://example.com/contact ",
      instagramUrl: "https://www.instagram.com/example",
      facebookUrl: "https://fb.com/example",
      phone: " +1 (415) 555-0123 ",
      whatsappNumber: "+1 (415) 555-0123",
    }),
    {
      website: "https://example.com/contact",
      instagramUrl: "https://www.instagram.com/example",
      facebookUrl: "https://fb.com/example",
      phone: "+14155550123",
      whatsappNumber: "+14155550123",
    },
  );
  assert.equal(
    normalizeBusinessUrls({ website: " http://example.com/contact " }).website,
    "http://example.com/contact",
  );
});

test("rejects unsafe URL schemes, protocol-relative URLs, credentials, and social lookalikes", () => {
  for (const website of [
    "ftp://example.com",
    "javascript:alert(1)",
    "//example.com/path",
    "https://owner:secret@example.com",
    "https://",
    "https://exa mple.com",
  ]) {
    assert.throws(
      () => normalizeBusinessUrls({ website }),
      InvalidBusinessContactError,
      website,
    );
  }

  for (const instagramUrl of [
    "http://instagram.com/example",
    "https://instagram.com.evil.test/x",
    "https://instagram.com:444/example",
  ]) {
    assert.throws(
      () => normalizeBusinessUrls({ instagramUrl }),
      InvalidBusinessContactError,
      instagramUrl,
    );
  }

  assert.throws(
    () => normalizeBusinessUrls({ facebookUrl: "https://notfacebook.com/x" }),
    InvalidBusinessContactError,
  );
});

test("normalizes phone and WhatsApp values only when safely dialable", () => {
  assert.throws(
    () => normalizeBusinessUrls({ phone: "javascript:alert(1)" }),
    InvalidBusinessContactError,
  );
  assert.throws(
    () => normalizeBusinessUrls({ phone: "123-ABC-4567" }),
    InvalidBusinessContactError,
  );
  assert.throws(
    () => normalizeBusinessUrls({ phone: "123456" }),
    InvalidBusinessContactError,
  );
  assert.throws(
    () => normalizeBusinessUrls({ whatsappNumber: "1".repeat(16) }),
    InvalidBusinessContactError,
  );
  assert.throws(
    () => normalizeBusinessUrls({ whatsappNumber: "4155550123" }),
    /international number with a country calling code, starting with \+/,
  );
  assert.throws(
    () => normalizeBusinessUrls({ whatsappNumber: "+04155550123" }),
    /international number with a country calling code, starting with \+/,
  );
  assert.equal(safePublicPhoneNumber(" +1 (415) 555-0123 "), "+14155550123");
  assert.equal(safePublicPhoneNumber("(415) 555-0123"), "4155550123");
  assert.equal(safePublicPhoneNumber("tel:5551234567"), null);
  assert.equal(
    safePublicWhatsappNumber("+1 (415) 555-0123"),
    "+14155550123",
  );
  assert.equal(safePublicWhatsappNumber("4155550123"), null);
  assert.equal(safePublicWhatsappNumber("+04155550123"), null);
  assert.equal(safePublicWhatsappNumber("abc 415 555 0123"), null);
});

test("generated create and update contracts reject unsafe links and numbers", () => {
  const createBase = { name: "Store", category: "Retail", slug: "store" };
  assert.equal(
    CreateBusinessBody.safeParse({
      ...createBase,
      website: "https://example.com",
      instagramUrl: "https://www.instagram.com/store",
      facebookUrl: "https://fb.com/store",
      phone: "+1 (415) 555-0123",
      whatsappNumber: "+1 (415) 555-0123",
    }).success,
    true,
  );
  assert.equal(
    CreateBusinessBody.safeParse({
      ...createBase,
      whatsappNumber: "4155550123",
    }).success,
    false,
  );
  assert.equal(
    CreateBusinessBody.safeParse({
      ...createBase,
      website: "http://example.com",
      instagramUrl: "https://www.instagram.com/store",
      facebookUrl: "https://fb.com/store",
      phone: "+1 (415) 555-0123",
      whatsappNumber: "+1 (415) 555-0123",
    }).success,
    true,
  );
  assert.equal(
    CreateBusinessBody.safeParse({
      ...createBase,
      website: "javascript:alert(1)",
    }).success,
    false,
  );
  assert.equal(
    CreateBusinessBody.safeParse({
      ...createBase,
      instagramUrl: "https://instagram.com.evil.test/store",
    }).success,
    false,
  );
  assert.equal(
    CreateBusinessBody.safeParse({
      ...createBase,
      phone: "123-ABC-4567",
    }).success,
    false,
  );

  assert.equal(
    UpdateBusinessBody.safeParse({ website: "http://example.com" }).success,
    true,
  );
  assert.equal(
    UpdateBusinessBody.safeParse({ website: "//example.com" }).success,
    false,
  );
  assert.equal(
    UpdateBusinessBody.safeParse({ facebookUrl: "http://facebook.com/store" })
      .success,
    false,
  );
  assert.equal(
    UpdateBusinessBody.safeParse({ whatsappNumber: "call-me" }).success,
    false,
  );
  assert.equal(
    UpdateBusinessBody.safeParse({ whatsappNumber: "4155550123" }).success,
    false,
  );
});

test("public rendering filters legacy contact values and keeps valid HTTP or HTTPS URLs", () => {
  assert.equal(safePublicHttpUrl("http://example.com"), "http://example.com/");
  assert.equal(safePublicHttpUrl("https://example.com"), "https://example.com/");
  assert.equal(safePublicHttpUrl("data:text/html,unsafe"), null);
  assert.equal(
    safePublicSocialUrl("https://facebook.com.evil.test/business", "facebook"),
    null,
  );
  assert.equal(
    safePublicSocialUrl("https://m.instagram.com/business", "instagram"),
    "https://m.instagram.com/business",
  );
});

test("legacy URL cleanup only nulls invalid website and social fields", () => {
  const valid = {
    website: "https://example.com/keep?ref=profile",
    instagramUrl: "https://www.instagram.com/example",
    facebookUrl: "https://fb.com/example",
  };
  assert.deepEqual(invalidLegacyBusinessUrls(valid), {});
  assert.deepEqual(
    invalidLegacyBusinessUrls({
      ...valid,
      website: "http://example.com/keep?ref=profile",
    }),
    {},
  );
  assert.deepEqual(
    invalidLegacyBusinessUrls({
      website: "javascript:alert(1)",
      instagramUrl: "//instagram.com/example",
      facebookUrl: "https://facebook.com.evil.test/example",
    }),
    { website: null, instagramUrl: null, facebookUrl: null },
  );
  const cleaned = {
    ...valid,
    ...invalidLegacyBusinessUrls({
      website: "javascript:alert(1)",
      instagramUrl: "javascript:alert(1)",
      facebookUrl: "https://facebook.com.evil.test/example",
    }),
  };
  assert.deepEqual(invalidLegacyBusinessUrls(cleaned), {});
  assert.equal(cleaned.website, null);
  assert.equal(cleaned.instagramUrl, null);
  assert.equal(cleaned.facebookUrl, null);
});

test("checkout phone and WhatsApp normalizers handle autofill Unicode chars and Indian mobile formats", () => {
  const variants = [
    "9876543210",
    "09876543210",
    "919876543210",
    "+91 98765 43210",
    "(+91) 98765–43210",
    "\u202A+91\u00A098765\u202F43210\u202C",
    "\u200B0\u00A098765\u201443210\uFEFF",
    "+91 09876543210",
    "0091 98765 43210",
  ];
  for (const raw of variants) {
    assert.equal(normalizeCheckoutPhoneNumber(raw), "+919876543210", raw);
    assert.equal(normalizeCheckoutWhatsappNumber(raw), "+919876543210", raw);
  }
  assert.equal(normalizeCheckoutWhatsappNumber("+1 (415) 555–0123"), "+14155550123");
  assert.equal(normalizeCheckoutWhatsappNumber("4155550123"), null);
  assert.equal(normalizeCheckoutPhoneNumber(" \u00A0\u200B "), null);
  assert.equal(normalizeCheckoutWhatsappNumber("\uFEFF"), null);
});