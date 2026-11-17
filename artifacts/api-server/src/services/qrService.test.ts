import test from "node:test";
import assert from "node:assert/strict";
import { generateQrPdf } from "./qrService";

test("Canva QR template stays a single print-ready 4 x 6 inch page for every name length", async () => {
  for (const businessName of [
    "Mirchi Masala",
    "Bright Smile Dental",
    "Bright Smile Dental and Advanced Multispeciality Healthcare Centre",
    "A".repeat(500),
    "  ",
    "First line\nSecond line",
  ]) {
    const pdf = await generateQrPdf({
      businessName,
      url: "https://example.com/review/business/campaign",
      campaignName: "default",
    });
    const contents = pdf.toString("latin1");
    assert.match(contents, /^%PDF-/);
    assert.match(contents, /\/MediaBox \[0 0 288 432\]/);
    assert.equal((contents.match(/\/Type \/Page\b/g) ?? []).length, 1);
    assert.match(contents, /\/Subtype \/Image/);
  }
});
