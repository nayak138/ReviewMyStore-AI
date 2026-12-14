import assert from "node:assert/strict";
import { test } from "node:test";
import { parseInrPrice } from "./priceParser";
import { normalizePage, parseExtractionResponse, type RawPage } from "./extraction";
import { isBlocking } from "./itemRules";
import { EXTRACTION_OUTPUT_CEILING, extractionOutputBudget, extractionTimeoutMs } from "./outputBudget";

const price = (text: string | null) => parseInrPrice(text);

test("prices parse exactly and never guess", () => {
  assert.deepEqual(price("₹180"), { ok: true, pricePaise: 18000 });
  assert.deepEqual(price("Rs. 120/-"), { ok: true, pricePaise: 12000 });
  assert.deepEqual(price("120.50"), { ok: true, pricePaise: 12050 });
  assert.deepEqual(price("१८०"), { ok: true, pricePaise: 18000 }, "Devanagari digits");
  assert.deepEqual(price("୧୨୦"), { ok: true, pricePaise: 12000 }, "Odia digits");
  assert.equal(price("९०/- रु.").ok, false, "a rupee word in Devanagari is not read as a price; the dish is flagged instead");
  assert.equal(price("105-00").ok, false, "rupee-paise written with a hyphen is treated as ambiguous and flagged");
  assert.equal(price(null).ok, false);
  assert.equal(price("").ok, false);
  assert.equal(price("0").ok, false, "zero is never a valid price");
  assert.equal(price("$12").ok, false, "foreign currency is refused");
  assert.equal(price("120 - 180").ok, false, "ranges are ambiguous");
  assert.equal(price("market price").ok, false);
});

const dish = (name: string, priceText: string | null) => ({
  name, description: null, diet: null, allergens: [], servingSize: null,
  variants: [{ label: "Regular", priceText }], sourceText: `${name} ${priceText ?? ""}`,
});
const page = (items: ReturnType<typeof dish>[]): RawPage => ({
  pageNumber: 1, issues: [], categories: [{ name: "Mains", items }],
});

test("a photographed page with a missing price flags every dish on it", () => {
  const drafts = normalizePage(page([dish("A", null), dish("B", "100"), dish("C", "120")]), null, null, false);
  assert.ok(drafts.every((d) => d.warnings.includes("PRICE_ROWS_MISALIGNED")));
  assert.ok(drafts.every((d) => isBlocking(d.warnings)));
});

test("a clean photographed page is not flagged", () => {
  const drafts = normalizePage(page([dish("A", "90"), dish("B", "100"), dish("C", "120")]), null, null, false);
  assert.ok(drafts.every((d) => d.warnings.length === 0));
});

test("a blurry photo blocks every dish until its price is checked", () => {
  const drafts = normalizePage(page([dish("A", "90"), dish("B", "100")]), null, null, true);
  assert.ok(drafts.every((d) => d.warnings.includes("PAGE_LOW_QUALITY") && isBlocking(d.warnings)));
});

test("a price missing from a text page is flagged without affecting other pages' dishes", () => {
  const text = { text: "Mains\nA 90\nB 100", lines: [] };
  const drafts = normalizePage(page([dish("A", "90"), dish("B", "777")]), text, null, false);
  assert.ok(!drafts[0].warnings.includes("PRICE_NOT_IN_SOURCE"));
  assert.ok(drafts[1].warnings.includes("PRICE_NOT_IN_SOURCE"));
});

test("malformed model output is rejected instead of trusted", () => {
  assert.throws(() => parseExtractionResponse("not json"));
  assert.throws(() => parseExtractionResponse(JSON.stringify({ nope: [] })));
  assert.throws(() => parseExtractionResponse(JSON.stringify({ pages: [{ pageNumber: 1 }] })));
});

test("reply budgets fit a dense page without raising the fallback model's reservation", () => {
  assert.equal(extractionOutputBudget({ pageCount: 1, primary: true, afterTruncation: false }), EXTRACTION_OUTPUT_CEILING);
  assert.equal(extractionOutputBudget({ pageCount: 1, primary: false, afterTruncation: false }), 8192);
  assert.equal(extractionOutputBudget({ pageCount: 5, primary: false, afterTruncation: false }), 12_500);
  assert.equal(extractionOutputBudget({ pageCount: 1, primary: false, afterTruncation: true }), EXTRACTION_OUTPUT_CEILING);
  assert.equal(extractionTimeoutMs(EXTRACTION_OUTPUT_CEILING), 300_000);
  assert.equal(extractionTimeoutMs(8192), 120_000);
});
