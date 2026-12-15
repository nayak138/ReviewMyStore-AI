import assert from "node:assert/strict";
import { test } from "node:test";
import { parseInrPrice } from "./priceParser";
import { normalizePage, parseExtractionResponse, type RawPage } from "./extraction";
import { isBlocking } from "./itemRules";
import { EXTRACTION_OUTPUT_CEILING, extractionOutputBudget, extractionTimeoutMs } from "./outputBudget";

const price = (text: string | null) => parseInrPrice(text);

test("Indian price formats normalize to paise without changing their source text", () => {
  const cases: Array<[string, number]> = [
    ["₹180", 18000],
    ["Rs. 105", 10500],
    ["INR 105", 10500],
    ["105/-", 10500],
    ["105-00", 10500],
    ["120.50", 12050],
    ["Rs. 1,23,456.78", 12345678],
    ["₹123,456.78", 12345678],
    ["1.5", 150],
    ["१८०", 18000],
    ["९०/- रु.", 9000],
    ["१०५ रुपये", 10500],
    ["୧୨୦", 12000],
    ["୯୦ ଟଙ୍କା", 9000],
    ["૧૦૫ રૂપિયા", 10500],
    ["੧੦੫ ਰੁਪਏ", 10500],
    ["১০৫ রুপি", 10500],
    ["௧௦௫ ரூபாய்", 10500],
    ["౧౦౫ రూపాయలు", 10500],
    ["೧೦೫ ರೂಪಾಯಿ", 10500],
    ["൧൦൫ രൂപ", 10500],
    ["١٠٥", 10500],
    ["๑๐๕", 10500],
    ["１０５", 10500],
  ];
  for (const [raw, pricePaise] of cases) {
    assert.deepEqual(price(raw), { ok: true, pricePaise }, raw);
  }
  const source = " ९०/- रु. ";
  const [staged] = normalizePage(page([dish("Dosa", source)]), null, null);
  assert.equal(staged.rawPriceText, source, "keep the original source representation");
});

test("price parser refuses ranges, unsupported currencies, and malformed grouping", () => {
  for (const raw of [null, "", "market price", "₹ १२ unreadable", ".50", "105-5", "10-20", "105-75", "1,2,34", "1,234,56", "123,45,678", "1.234", "-105"]) {
    assert.equal(price(raw).ok, false, String(raw));
  }
  assert.deepEqual(price("120 - 180"), { ok: false, reason: "AMBIGUOUS" });
  assert.deepEqual(price("105 to 120"), { ok: false, reason: "AMBIGUOUS" });
  assert.deepEqual(price("105/120"), { ok: false, reason: "AMBIGUOUS" });
  assert.deepEqual(price("$12"), { ok: false, reason: "UNSUPPORTED_CURRENCY" });
  assert.deepEqual(price("৳ 105"), { ok: false, reason: "UNSUPPORTED_CURRENCY" });
  assert.deepEqual(price("€105"), { ok: false, reason: "UNSUPPORTED_CURRENCY" });
  assert.deepEqual(price("0"), { ok: false, reason: "NOT_POSITIVE" });
  assert.deepEqual(price("1,000,000.01"), { ok: false, reason: "TOO_LARGE" });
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

test("photo prices need individual verification even when the model repeats its own price", () => {
  const drafts = normalizePage(page([dish("A", "90"), dish("B", "100"), dish("C", "120")]), null, null, false);
  assert.ok(drafts.every((d) => d.warnings.includes("PRICE_REVIEW_REQUIRED")));
});

test("independently grounded text prices may be bulk confirmed", () => {
  const drafts = normalizePage(page([dish("A", "90"), dish("B", "100"), dish("C", "120")]),
    { text: "A 90\nB 100\nC 120", lines: [] }, null);
  assert.ok(drafts.every((d) => d.warnings.length === 0));
});

test("a model quote cannot override the dish association in the actual text", () => {
  const item = dish("Tomato Soup", "120");
  const [draft] = normalizePage(page([item]), {
    text: "Tomato Soup 90\nCorn Soup 120", lines: [],
  }, null);
  assert.ok(draft.warnings.includes("PRICE_REVIEW_REQUIRED"));
  assert.equal(draft.variants[0].pricePaise, 12000);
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

test("a source-line price mismatch and an AI guess require individual review without correction", () => {
  const item = dish("Egg Drop Soup", "11500");
  item.sourceText = "Egg Drop Soup 115-00";
  const [draft] = normalizePage(page([item]), null, null, false);
  assert.equal(draft.variants[0].pricePaise, 1_150_000, "the parser does not silently rewrite the AI value");
  assert.equal(draft.rawPriceText, "11500");
  assert.ok(draft.warnings.includes("PRICE_REVIEW_REQUIRED"));
  assert.ok(isBlocking(draft.warnings));

  const guessed = dish("Mystery Soup", "120");
  guessed.sourceText = "Mystery Soup price unreadable";
  const [guessDraft] = normalizePage(page([guessed]), null, null, false);
  assert.ok(guessDraft.warnings.includes("PRICE_REVIEW_REQUIRED"));
});

test("variant source evidence must tie each price to its own label", () => {
  const raw: RawPage = {
    pageNumber: 1, issues: [], categories: [{
      name: "Mains", items: [{
        name: "Paneer Curry", description: null, diet: null, allergens: [], servingSize: null,
        variants: [{ label: "Half", priceText: "90" }, { label: "Full", priceText: "150" }],
        sourceText: "Paneer Curry Half 150 Full 90",
      }],
    }],
  };
  const [draft] = normalizePage(raw, { text: raw.categories[0].items[0].sourceText, lines: [] }, null, false);
  assert.ok(draft.warnings.includes("PRICE_REVIEW_REQUIRED"), "swapped Half/Full amounts require a person");

  raw.categories[0].items[0].sourceText = "Paneer Curry Half 90 Full 150";
  const [correct] = normalizePage(raw, { text: raw.categories[0].items[0].sourceText, lines: [] }, null, false);
  assert.ok(!correct.warnings.includes("PRICE_REVIEW_REQUIRED"));
});

test("a 100x category price outlier is flagged without being silently corrected", () => {
  const items = [
    dish("Soup A", "100"), dish("Soup B", "110"), dish("Soup C", "115"),
    dish("Soup D", "120"), dish("Egg Drop Soup", "11500"),
  ];
  items[4].sourceText = "Egg Drop Soup 11500";
  const drafts = normalizePage(page(items), null, null, false);
  const suspicious = drafts.find((d) => d.name === "Egg Drop Soup")!;
  assert.equal(suspicious.variants[0].pricePaise, 1_150_000);
  assert.equal(suspicious.rawPriceText, "11500");
  assert.ok(suspicious.warnings.includes("PRICE_REVIEW_REQUIRED"));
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
