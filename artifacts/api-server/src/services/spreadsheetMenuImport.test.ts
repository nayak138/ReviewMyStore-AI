import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import path from "node:path";
import test from "node:test";
import ExcelJS from "exceljs";
import {
  parsePublicGoogleSheet,
  parseSpreadsheetBuffer,
  SPREADSHEET_IMPORT_MAX_BYTES,
} from "./spreadsheetMenuImport";

function csv(contents: string) {
  return Buffer.from(contents, "utf8");
}

async function workbookBuffer(rows: Array<Array<string | number | { formula: string }>>) {
  const workbook = new ExcelJS.Workbook();
  const sheet = workbook.addWorksheet("Sample Menu");
  for (const row of rows) sheet.addRow(row);
  const buffer = await workbook.xlsx.writeBuffer();
  return Buffer.from(buffer);
}

test("CSV parser groups named variants and converts INR decimals to integer paise", async () => {
  const result = await parseSpreadsheetBuffer(csv([
    "Category,Dish Name,Price,Variant,Diet,Description",
    "Main Course,Masala Dosa,120.50,Regular,Veg,Crisp rice crepe",
    "Main Course,Masala Dosa,160.00,Ghee,Veg,Crisp rice crepe",
    "Beverages,Masala Chai,45,Cup,Egg,Tea with spices",
  ].join("\n")), "csv");

  assert.equal(result.issues.length, 0);
  assert.equal(result.rowsRead, 3);
  assert.equal(result.dishes.length, 2);
  assert.deepEqual(result.dishes[0].variants, [
    { label: "Regular", pricePaise: 12050 },
    { label: "Ghee", pricePaise: 16000 },
  ]);
  assert.equal(result.dishes[1].diet, "EGGETARIAN");
  assert.equal(result.dishes[1].variants[0].pricePaise, 4500);
});

test("Excel parser reads the downloadable template through the production importer", async () => {
  const templatePath = path.resolve(
    import.meta.dirname,
    "../../../../artifacts/reviewmystore/public/downloads/5-STAR-AI-Menu-Template.xlsx",
  );
  const template = await readFile(templatePath);
  const result = await parseSpreadsheetBuffer(template, "xlsx");
  assert.equal(result.issues.length, 0);
  assert.ok(result.dishes.length >= 8);
  assert.ok(result.dishes.find((dish) => dish.name === "Masala Dosa")?.variants.some((variant) => variant.label === "Ghee"));
  assert.ok(result.dishes.find((dish) => dish.name === "Cold Coffee")?.variants.some((variant) => variant.label === "Large"));
});

test("parser rejects missing headers and missing required values", async () => {
  const missingHeader = await parseSpreadsheetBuffer(csv("Section,Name,Price\nMain,Tea,25"), "csv");
  assert.ok(missingHeader.issues.some((issue) => issue.code === "MISSING_HEADER"));

  const missingValue = await parseSpreadsheetBuffer(csv("Category,Dish Name,Price\nMain,,25"), "csv");
  assert.ok(missingValue.issues.some((issue) => issue.code === "MISSING_VALUE"));
});

test("parser blocks duplicate variants, conflicting prices, and ambiguous repeated dishes", async () => {
  const duplicateRow = await parseSpreadsheetBuffer(csv([
    "Category,Dish Name,Price,Variant",
    "Main,Dosa,120,Regular",
    "Main,Dosa,120,Regular",
  ].join("\n")), "csv");
  assert.ok(duplicateRow.issues.some((issue) => issue.code === "DUPLICATE_ROW"));

  const duplicate = await parseSpreadsheetBuffer(csv([
    "Category,Dish Name,Price,Variant",
    "Main,Dosa,120,Regular",
    "Main,Dosa,120,regular",
  ].join("\n")), "csv");
  assert.ok(duplicate.issues.some((issue) => issue.code === "DUPLICATE_VARIANT"));

  const conflict = await parseSpreadsheetBuffer(csv([
    "Category,Dish Name,Price,Variant",
    "Main,Dosa,120,Regular",
    "Main,Dosa,125,Regular",
  ].join("\n")), "csv");
  assert.ok(conflict.issues.some((issue) => issue.code === "CONFLICTING_PRICE"));

  const ambiguous = await parseSpreadsheetBuffer(csv([
    "Category,Dish Name,Price,Variant",
    "Main,Dosa,120,",
    "Main,Dosa,150,Ghee",
  ].join("\n")), "csv");
  assert.ok(ambiguous.issues.some((issue) => issue.code === "AMBIGUOUS_VARIANTS"));
});

test("malformed, formula-bearing, and oversized files are rejected without evaluation", async () => {
  const malformed = await parseSpreadsheetBuffer(Buffer.from("not a workbook"), "xlsx");
  assert.ok(malformed.issues.some((issue) => issue.code === "MALFORMED_XLSX"));

  const formula = await workbookBuffer([
    ["Category", "Dish Name", "Price", "Variant"],
    ["Main", "Tea", { formula: "1+1" }, "Cup"],
  ]);
  const formulaResult = await parseSpreadsheetBuffer(formula, "xlsx");
  assert.ok(formulaResult.issues.some((issue) => issue.code === "FORMULA_NOT_ALLOWED"));

  const oversized = await parseSpreadsheetBuffer(Buffer.alloc(SPREADSHEET_IMPORT_MAX_BYTES + 1), "csv");
  assert.ok(oversized.issues.some((issue) => issue.code === "FILE_TOO_LARGE"));

  const tooManyRows = await parseSpreadsheetBuffer(
    csv([
      "Category,Dish Name,Price",
      ...Array.from({ length: 501 }, (_, index) => `Category ${index},Dish ${index},25`),
    ].join("\n")),
    "csv",
  );
  assert.ok(tooManyRows.issues.some((issue) => issue.code === "ROW_LIMIT"));
  assert.equal(tooManyRows.dishes.length, 500);
});

test("Google Sheets retrieval rejects unapproved hosts without making a request", async () => {
  const originalFetch = globalThis.fetch;
  let fetchCount = 0;
  globalThis.fetch = (async () => {
    fetchCount += 1;
    throw new Error("unexpected request");
  }) as typeof fetch;
  try {
    const result = await parsePublicGoogleSheet("https://docs.google.com.evil.example/spreadsheets/d/abcdefghijk/edit");
    assert.ok(result.issues.some((issue) => issue.code === "INVALID_SHEETS_URL"));
    assert.equal(fetchCount, 0);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("Google Sheets retrieval uses only the fixed approved export host and gives sharing guidance", async () => {
  const originalFetch = globalThis.fetch;
  let requestedUrl = "";
  let redirectMode = "";
  globalThis.fetch = (async (input: Parameters<typeof fetch>[0], init?: RequestInit) => {
    requestedUrl = String(input);
    redirectMode = init?.redirect ?? "";
    return new Response("<html>Sign in</html>", {
      status: 200,
      headers: { "content-type": "text/html" },
    });
  }) as typeof fetch;
  try {
    const result = await parsePublicGoogleSheet("https://docs.google.com/spreadsheets/d/abcdefghijk123456789/edit?gid=12");
    assert.ok(requestedUrl.startsWith("https://docs.google.com/spreadsheets/d/abcdefghijk123456789/export?"));
    assert.equal(new URL(requestedUrl).searchParams.get("gid"), "12");
    assert.equal(redirectMode, "error");
    assert.ok(result.issues.some((issue) => issue.code === "SHEET_NOT_PUBLIC" && /Anyone with the link/.test(issue.message)));
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("Google Sheets retrieval parses a public CSV response without any synchronization", async () => {
  const originalFetch = globalThis.fetch;
  let requestCount = 0;
  globalThis.fetch = (async () => {
    requestCount += 1;
    return new Response("Category,Dish Name,Price\nBeverages,Tea,25.50", {
      status: 200,
      headers: { "content-type": "text/csv; charset=utf-8" },
    });
  }) as typeof fetch;
  try {
    const result = await parsePublicGoogleSheet("https://docs.google.com/spreadsheets/d/abcdefghijk123456789/edit");
    assert.equal(requestCount, 1);
    assert.equal(result.issues.length, 0);
    assert.equal(result.dishes[0].variants[0].pricePaise, 2550);
  } finally {
    globalThis.fetch = originalFetch;
  }
});
