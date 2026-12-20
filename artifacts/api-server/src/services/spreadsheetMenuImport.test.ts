import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import path from "node:path";
import test from "node:test";
import { deflateRawSync } from "node:zlib";
import ExcelJS from "exceljs";
import { ParseCafeMenuSpreadsheetFileResponse } from "@workspace/api-zod";
import {
  parsePublicGoogleSheet,
  parseSpreadsheetBuffer,
  SPREADSHEET_IMPORT_MAX_BYTES,
  XLSX_MAX_COLUMNS,
  XLSX_MAX_ENTRIES,
} from "./spreadsheetMenuImport";

function buildSyntheticZip(
  entries: Array<{ name: string; data: Buffer; compress?: boolean; spoofExpanded?: number }>,
): Buffer {
  const localParts: Buffer[] = [];
  const centralParts: Buffer[] = [];
  let offset = 0;
  for (const entry of entries) {
    const nameBuf = Buffer.from(entry.name, "utf8");
    const method = entry.compress ? 8 : 0;
    const payload = entry.compress ? deflateRawSync(entry.data) : entry.data;
    const declaredExpanded = entry.spoofExpanded ?? entry.data.length;

    const local = Buffer.alloc(30 + nameBuf.length);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(20, 4);
    local.writeUInt16LE(method, 8);
    local.writeUInt32LE(payload.length, 18);
    local.writeUInt32LE(declaredExpanded, 22);
    local.writeUInt16LE(nameBuf.length, 26);
    nameBuf.copy(local, 30);
    localParts.push(local, payload);

    const central = Buffer.alloc(46 + nameBuf.length);
    central.writeUInt32LE(0x02014b50, 0);
    central.writeUInt16LE(20, 4);
    central.writeUInt16LE(20, 6);
    central.writeUInt16LE(method, 10);
    central.writeUInt32LE(payload.length, 20);
    central.writeUInt32LE(declaredExpanded, 24);
    central.writeUInt16LE(nameBuf.length, 28);
    central.writeUInt32LE(offset, 42);
    nameBuf.copy(central, 46);
    centralParts.push(central);

    offset += local.length + payload.length;
  }
  const centralBuf = Buffer.concat(centralParts);
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0);
  eocd.writeUInt16LE(entries.length, 8);
  eocd.writeUInt16LE(entries.length, 10);
  eocd.writeUInt32LE(centralBuf.length, 12);
  eocd.writeUInt32LE(offset, 16);
  return Buffer.concat([...localParts, centralBuf, eocd]);
}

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
    "Main Course,Plain Dosa,285.,Regular,Veg,Google Sheets integer export format",
    "Beverages,Masala Chai,45,Cup,Egg,Tea with spices",
  ].join("\n")), "csv");

  assert.equal(result.issues.length, 0);
  assert.equal(result.rowsRead, 4);
  assert.equal(result.dishes.length, 3);
  assert.deepEqual(result.dishes[0].variants, [
    { label: "Regular", pricePaise: 12050 },
    { label: "Ghee", pricePaise: 16000 },
  ]);
  const chai = result.dishes.find((dish) => dish.name === "Masala Chai");
  const plainDosa = result.dishes.find((dish) => dish.name === "Plain Dosa");
  assert.equal(chai?.diet, "EGGETARIAN");
  assert.equal(chai?.variants[0].pricePaise, 4500);
  assert.equal(plainDosa?.variants[0].pricePaise, 28500);
});

test("INR prices normalize exactly and consistently across CSV, XLSX, and Google Sheets", async () => {
  const valid = [
    ["Plain", "285", 28500],
    ["Trailing decimal", "285.", 28500],
    ["Two zero decimals", "285.00", 28500],
    ["Paise", "285.50", 28550],
    ["Rupee prefix", "₹285", 28500],
    ["Western grouping", "₹1,250.00", 125000],
    ["INR prefix", "INR 285", 28500],
    ["Indian grouping", "1,23,456.78", 12345678],
    ["Western grouped decimals", "1,234.56", 123456],
  ] as const;
  const invalid = [
    ["Negative", "-285"],
    ["Zero", "0"],
    ["Ambiguous range", "285-300"],
    ["Unsupported currency", "USD 285"],
    ["Excess decimals", "285.123"],
    ["Malformed grouping", "12,34,56"],
    ["Malformed Western grouping", "1234,567"],
    ["Internal whitespace", "1 000"],
    ["Duplicate currency tokens", "INR ₹285"],
    ["Duplicate INR tokens", "INR INR 285"],
    ["Trailing currency token", "285 ₹"],
    ["Missing INR boundary", "INR285"],
    ["Invalid text", "two hundred eighty-five"],
  ] as const;
  const rows = [
    ["Category", "Dish Name", "Price"],
    ...valid.map(([name, price]) => ["Mains", name, price]),
    ...invalid.map(([name, price]) => ["Mains", name, price]),
  ];
  const csvText = rows.map((row) => row.map((cell) =>
    /[",\r\n]/.test(cell) ? `"${cell.replaceAll('"', '""')}"` : cell,
  ).join(",")).join("\n");
  const expectedPaise = new Map(valid.map(([name, _price, paise]) => [name, paise]));
  const rejectedNames = new Set(invalid.map(([name]) => name));

  const csvResult = await parseSpreadsheetBuffer(csv(csvText), "csv");
  const xlsxResult = await parseSpreadsheetBuffer(await workbookBuffer(rows), "xlsx");

  const originalFetch = globalThis.fetch;
  globalThis.fetch = (async () => new Response(csvText, {
    status: 200,
    headers: { "content-type": "text/csv; charset=utf-8" },
  })) as typeof fetch;
  let googleResult;
  try {
    googleResult = await parsePublicGoogleSheet("https://docs.google.com/spreadsheets/d/abcdefghijk123456789/edit");
  } finally {
    globalThis.fetch = originalFetch;
  }

  for (const result of [csvResult, xlsxResult, googleResult]) {
    assert.equal(result.rowsRead, rows.length - 1);
    assert.deepEqual(
      new Map(result.dishes.map((dish) => [dish.name, dish.variants[0].pricePaise])),
      expectedPaise,
    );
    assert.equal(result.issues.length, invalid.length);
    assert.ok(result.issues.every((issue) => issue.code === "INVALID_PRICE"));
    assert.deepEqual(new Set(result.issues.map((issue) => issue.dish)), rejectedNames);
  }
});

test("Excel parser reads the downloadable template through the production importer", async () => {
  const templatePath = path.resolve(
    import.meta.dirname,
    "../../../../artifacts/reviewmystore/public/downloads/5-STAR-AI-Menu-Template.xlsx",
  );
  const template = await readFile(templatePath);
  const result = await parseSpreadsheetBuffer(template, "xlsx");
  const instructionWorkbook = new ExcelJS.Workbook();
  await instructionWorkbook.xlsx.load(
    template as unknown as Parameters<ExcelJS.Workbook["xlsx"]["load"]>[0],
  );
  const instructionSheet = instructionWorkbook.getWorksheet("Instructions");
  assert.ok(instructionSheet);
  const menuSheet = instructionWorkbook.getWorksheet("Menu Import");
  assert.ok(menuSheet);
  assert.equal(menuSheet.getRow(1).cellCount, 17);
  const headerValues = menuSheet.getRow(1).values;
  assert.ok(Array.isArray(headerValues));
  assert.deepEqual(headerValues.slice(1), [
    "Category", "Dish Name", "Price", "Variant", "Diet", "Description", "Course Role",
    "Allergens", "Badge", "Custom Badge", "Minimum People", "Maximum People",
    "Serving Note", "Available", "Variant Minimum People", "Variant Maximum People",
    "Variant Serving Note",
  ]);
  assert.equal(result.issues.length, 0);
  assert.equal(result.dishes.length, 3);
  assert.ok(result.dishes.find((dish) => dish.name === "Sample Paneer Tikka")?.variants.some((variant) => variant.label === "Sharing"));
  const paneer = result.dishes.find((dish) => dish.name === "Sample Paneer Tikka");
  assert.equal(paneer?.courseRole, "STARTER");
  assert.deepEqual(paneer?.allergens, ["Milk"]);
  assert.equal(paneer?.customBadge, "House favorite");
  assert.equal(paneer?.servesPeopleMin, 2);
  assert.equal("sourceDietConfirmed" in (paneer ?? {}), false);
  assert.equal(paneer?.variants[1].servingNote, "Larger sharing portion");
});

test("all 20 legacy columns parse through CSV, XLSX, and public-sheet import while deprecated flags are ignored", async () => {
  const headers = [
    "Category", "Dish Name", "Price", "Variant", "Diet", "Description", "Course Role",
    "Allergens", "Badge", "Custom Badge", "Minimum People", "Maximum People",
    "Serving Note", "Diet Confirmed", "Serving Confirmed", "Available",
    "Variant Minimum People", "Variant Maximum People", "Variant Serving Note",
    "Variant Serving Confirmed",
  ];
  const rows = [
    headers,
    ["Starters", "Sample Paneer", "280.50", "Regular", "Veg", "Chargrilled paneer", "STARTER",
      "Milk, Wheat", "Popular", "Kitchen choice", "2", "4", "Six pieces", "legacy claim", "invalid", "Yes", "1", "2", "Small portion", "legacy claim"],
    ["Starters", "Sample Paneer", "340", "Sharing", "Veg", "Chargrilled paneer", "STARTER",
      "Milk, Wheat", "Popular", "Kitchen choice", "2", "4", "Six pieces", "legacy claim", "invalid", "Yes", "3", "5", "Large portion", "legacy claim"],
  ];
  const csvText = rows.map((row) => row.map((cell) =>
    /[",\r\n]/.test(String(cell)) ? `"${String(cell).replaceAll('"', '""')}"` : String(cell),
  ).join(",")).join("\n");
  const csvResult = await parseSpreadsheetBuffer(csv(csvText), "csv");
  const xlsxResult = await parseSpreadsheetBuffer(await workbookBuffer(rows), "xlsx");

  const originalFetch = globalThis.fetch;
  globalThis.fetch = (async () => new Response(csvText, {
    status: 200,
    headers: { "content-type": "text/csv; charset=utf-8" },
  })) as typeof fetch;
  let sheetResult;
  try {
    sheetResult = await parsePublicGoogleSheet("https://docs.google.com/spreadsheets/d/abcdefghijk123456789/edit");
  } finally {
    globalThis.fetch = originalFetch;
  }

  for (const result of [csvResult, xlsxResult, sheetResult]) {
    assert.equal(result.issues.length, 0);
    assert.equal(result.dishes.length, 1);
    const dish = result.dishes[0];
    assert.equal(dish.courseRole, "STARTER");
    assert.deepEqual(dish.allergens, ["Milk", "Wheat"]);
    assert.equal(dish.badge, "Popular");
    assert.equal(dish.customBadge, "Kitchen choice");
    assert.equal(dish.servesPeopleMin, 2);
    assert.equal(dish.servesPeopleMax, 4);
    assert.equal(dish.servingNote, "Six pieces");
    assert.equal("sourceDietConfirmed" in dish, false);
    assert.equal("sourceServingConfirmed" in dish, false);
    assert.equal(dish.available, true);
    assert.equal(dish.variants[0].pricePaise, 28050);
    assert.equal(dish.variants[1].servesPeopleMin, 3);
    assert.equal(dish.variants[1].servesPeopleMax, 5);
    assert.equal(dish.variants[1].servingNote, "Large portion");
    assert.equal("sourceServingConfirmed" in dish.variants[1], false);
    assert.doesNotThrow(() => ParseCafeMenuSpreadsheetFileResponse.parse(result));
  }
});

test("invalid extended metadata reports the row and exact field", async () => {
  const result = await parseSpreadsheetBuffer(csv([
    "Category,Dish Name,Price,Course Role,Allergens,Minimum People,Maximum People,Available",
    'Mains,Invalid Dish,240,BRUNCH,", ,",6,2,Maybe',
  ].join("\n")), "csv");
  assert.equal(result.dishes.length, 0);
  assert.ok(result.issues.some((issue) => issue.rowNumber === 2 && issue.field === "Course Role"));
  assert.ok(result.issues.some((issue) => issue.rowNumber === 2 && issue.field === "Allergens"));
  assert.ok(result.issues.some((issue) => issue.rowNumber === 2 && issue.field === "Maximum People"));
  assert.ok(result.issues.some((issue) => issue.rowNumber === 2 && issue.field === "Available"));
});

test("a synthetic 50-item sample preserves the requested category counts and metadata", async () => {
  const categories = [
    ["Continental", 7], ["Pizza", 7], ["Burgers", 6], ["Pasta", 6],
    ["Sandwiches & Wraps", 5], ["Cold Coffee", 6], ["Hot Coffee & Tea", 5],
    ["Mocktails & Shakes", 4], ["Desserts", 4],
  ] as const;
  const headers = [
    "Category", "Dish Name", "Price", "Variant", "Diet", "Description", "Course Role",
    "Allergens", "Badge", "Custom Badge", "Minimum People", "Maximum People",
    "Serving Note", "Available", "Variant Minimum People", "Variant Maximum People",
    "Variant Serving Note",
  ];
  const rows: Array<Array<string | number>> = [headers];
  const roles = ["STARTER", "MAIN", "SIDE", "BEVERAGE", "DESSERT"];
  let index = 0;
  for (const [category, count] of categories) {
    for (let withinCategory = 0; withinCategory < count; withinCategory += 1) {
      index += 1;
      const name = `Synthetic Dish ${index}`;
      const common = [
        category, name, 100 + index, "Regular",
        index % 3 === 0 ? "Egg" : index % 2 === 0 ? "Non-Veg" : "Veg",
        `Synthetic description ${index}`, roles[index % roles.length], index % 2 ? "Milk, Wheat" : "Soy",
        "Popular", "Test kitchen", 1, 3, "Sample portion", "Yes", 1, 2, "Variant sample",
      ];
      rows.push(common);
      if (index % 7 === 0) {
        rows.push([...common.slice(0, 3), "Large", ...common.slice(4, 14), 3, 5, "Larger sample"]);
      }
    }
  }
  const csvText = rows.map((row) => row.map((cell) => {
    const s = String(cell);
    return /[",\r\n]/.test(s) ? `"${s.replaceAll('"', '""')}"` : s;
  }).join(",")).join("\n");
  const results = [
    await parseSpreadsheetBuffer(csv(csvText), "csv"),
    await parseSpreadsheetBuffer(await workbookBuffer(rows), "xlsx"),
  ];
  for (const result of results) {
    assert.equal(result.issues.length, 0);
    assert.equal(result.dishes.length, 50);
    assert.deepEqual(
      Object.fromEntries(categories.map(([category]) => [
        category,
        result.dishes.filter((dish) => dish.category === category).length,
      ])),
      Object.fromEntries(categories),
    );
    assert.ok(result.dishes.every((dish) =>
      !("sourceDietConfirmed" in dish) &&
      !("sourceServingConfirmed" in dish) &&
      dish.variants.every((variant) => !("sourceServingConfirmed" in variant)),
    ));
    assert.ok(result.dishes.some((dish) => dish.variants.length === 2));
  }
});

test("200 spreadsheet rows retain every variant and paise price across supported sources", async () => {
  const rows: Array<Array<string>> = [
    ["Category", "Dish Name", "Price", "Variant", "Diet", "Description"],
  ];
  const expected = new Map<string, Array<{ label: string; pricePaise: number }>>();
  const expectedDescriptions = new Map<string, string>();
  for (let dishIndex = 0; dishIndex < 190; dishIndex += 1) {
    const name = `Dish ${dishIndex + 1}`;
    const variantCount = dishIndex < 10 ? 2 : 1;
    expected.set(name, []);
    for (let variantIndex = 0; variantIndex < variantCount; variantIndex += 1) {
      const pricePaise = 10_000 + dishIndex * 100 + variantIndex * 25;
      const whole = Math.floor(pricePaise / 100);
      const fraction = String(pricePaise % 100).padStart(2, "0");
      const label = `Portion ${variantIndex + 1}`;
      const description = variantIndex === 0 && variantCount > 1
        ? ""
        : `Dish description ${dishIndex + 1}, row ${variantIndex + 1}`;
      rows.push([
        `Category ${Math.floor(dishIndex / 50) + 1}`,
        name,
        `${whole}.${fraction}`,
        label,
        "Veg",
        description,
      ]);
      expected.get(name)!.push({ label, pricePaise });
      if (description && !expectedDescriptions.has(name)) expectedDescriptions.set(name, description);
    }
  }
  assert.equal(rows.length - 1, 200);

  const csvText = rows.map((row) => row.map((cell) =>
    /[",\r\n]/.test(cell) ? `"${cell.replaceAll('"', '""')}"` : cell,
  ).join(",")).join("\n");
  const csvResult = await parseSpreadsheetBuffer(csv(csvText), "csv");
  const xlsxResult = await parseSpreadsheetBuffer(await workbookBuffer(rows), "xlsx");
  const originalFetch = globalThis.fetch;
  globalThis.fetch = (async () => new Response(csvText, {
    status: 200,
    headers: { "content-type": "text/csv; charset=utf-8" },
  })) as typeof fetch;
  let googleResult;
  try {
    googleResult = await parsePublicGoogleSheet("https://docs.google.com/spreadsheets/d/abcdefghijk123456789/edit");
  } finally {
    globalThis.fetch = originalFetch;
  }

  for (const result of [csvResult, xlsxResult, googleResult]) {
    assert.equal(result.rowsRead, 200);
    assert.equal(result.dishes.length, 190);
    assert.equal(result.dishes.reduce((total, dish) => total + dish.variants.length, 0), 200);
    assert.equal("warnings" in result, false);
    assert.deepEqual(
      new Map(result.dishes.map((dish) => [dish.name, dish.variants])),
      expected,
    );
    for (const dish of result.dishes) {
      assert.equal(dish.description, expectedDescriptions.get(dish.name) ?? null);
    }
  }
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

test("grouped dishes use the first non-empty description without warning or changing variants", async () => {
  const result = await parseSpreadsheetBuffer(csv([
    "Category,Dish Name,Price,Variant,Diet,Description",
    "Starters,Spring Rolls,180,Regular,Veg,",
    'Starters,Spring Rolls,290,Large,Veg,"Crisp vegetable rolls, 8 pieces."',
    "Starters,Spring Rolls,350,Family,Veg,Different description for this variant.",
    "Starters,Plain Dosa,100,Regular,Veg,",
    "Starters,Plain Dosa,140,Ghee,Veg,Served with ghee.",
    "Starters,Empty Description,80,Regular,Veg,",
    "Starters,Empty Description,100,Large,Veg,",
  ].join("\n")), "csv");

  assert.equal(result.rowsRead, 7);
  assert.equal(result.issues.length, 0);
  assert.equal("warnings" in result, false);
  assert.equal(result.dishes[0].description, "Crisp vegetable rolls, 8 pieces.");
  assert.deepEqual(result.dishes[0].variants, [
    { label: "Regular", pricePaise: 18000 },
    { label: "Large", pricePaise: 29000 },
    { label: "Family", pricePaise: 35000 },
  ]);
  assert.doesNotThrow(() => ParseCafeMenuSpreadsheetFileResponse.parse(result));
  const plainDosa = result.dishes.find((dish) => dish.name === "Plain Dosa");
  assert.equal(plainDosa?.description, "Served with ghee.");
  const emptyDescription = result.dishes.find((dish) => dish.name === "Empty Description");
  assert.equal(emptyDescription?.description, null);
  assert.deepEqual(emptyDescription?.variants, [
    { label: "Regular", pricePaise: 8000 },
    { label: "Large", pricePaise: 10000 },
  ]);
});

test("missing required values and invalid prices remain blocking", async () => {
  const result = await parseSpreadsheetBuffer(csv([
    "Category,Dish Name,Price",
    "Main,,25",
    "Main,Invalid Price,25.123",
  ].join("\n")), "csv");

  assert.deepEqual(new Set(result.issues.map((issue) => issue.code)), new Set(["MISSING_VALUE", "INVALID_PRICE"]));
  assert.equal("warnings" in result, false);
});

test("genuine dietary conflicts remain blocking", async () => {
  const result = await parseSpreadsheetBuffer(csv([
    "Category,Dish Name,Price,Variant,Diet,Description",
    "Main,Special Curry,180,Regular,Veg,Vegetable curry.",
    "Main,Special Curry,220,Large,Non-Veg,Chicken curry.",
  ].join("\n")), "csv");

  assert.ok(result.issues.some((issue) => issue.code === "CONFLICTING_DIET"));
  assert.equal(result.dishes.some((dish) => dish.name === "Special Curry"), false);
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
    const malformed = await parsePublicGoogleSheet("not a URL");
    assert.deepEqual(malformed.issues.map((issue) => issue.code), ["INVALID_SHEETS_URL"]);
    assert.doesNotMatch(malformed.issues.map((issue) => issue.message).join(" "), /spreadsheet is empty/i);

    const result = await parsePublicGoogleSheet("https://docs.google.com.evil.example/spreadsheets/d/abcdefghijk/edit");
    assert.ok(result.issues.some((issue) => issue.code === "INVALID_SHEETS_URL"));
    assert.deepEqual(result.issues.map((issue) => issue.code), ["INVALID_SHEETS_URL"]);
    assert.equal(fetchCount, 0);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("Google Sheets retrieval starts from the fixed approved export host and requests manual redirects", async () => {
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
    assert.equal(redirectMode, "manual");
    assert.ok(result.issues.some((issue) => issue.code === "SHEET_NOT_PUBLIC" && /Anyone with the link/.test(issue.message)));
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("Google Sheets retrieval follows a bounded legitimate Google export redirect and preserves gid", async () => {
  const originalFetch = globalThis.fetch;
  const requested: string[] = [];
  globalThis.fetch = (async (input: Parameters<typeof fetch>[0], init?: RequestInit) => {
    const requestUrl = new URL(String(input));
    requested.push(requestUrl.href);
    assert.equal(init?.redirect, "manual");
    assert.equal(init?.method, "GET");
    if (requestUrl.hostname === "docs.google.com") {
      return new Response(null, {
        status: 307,
        headers: {
          location: "https://doc-0o-3s-sheets.googleusercontent.com/export/test/file/123/456/*/abcdefghijk123456789?format=csv&gid=456",
        },
      });
    }
    return new Response("Category,Dish Name,Price\nBeverages,Tea,25.", {
      status: 200,
      headers: { "content-type": "text/csv; charset=utf-8" },
    });
  }) as typeof fetch;
  try {
    const result = await parsePublicGoogleSheet(
      "https://docs.google.com/spreadsheets/d/abcdefghijk123456789/edit?gid=12#gid=456",
    );
    assert.equal(requested.length, 2);
    assert.equal(new URL(requested[0]).searchParams.get("gid"), "456");
    assert.equal(new URL(requested[1]).hostname, "doc-0o-3s-sheets.googleusercontent.com");
    assert.equal(new URL(requested[1]).searchParams.get("gid"), "456");
    assert.equal(result.issues.length, 0);
    assert.equal(result.rowsRead, 1);
    assert.equal(result.dishes[0].variants[0].pricePaise, 2500);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("Google Sheets retrieval rejects malicious redirects before making a second request", async () => {
  const originalFetch = globalThis.fetch;
  try {
    for (const destination of [
      "http://127.0.0.1:8080/internal",
      "https://evil.googleusercontent.com/export/private",
    ]) {
      let fetchCount = 0;
      globalThis.fetch = (async () => {
        fetchCount += 1;
        return new Response(null, {
          status: 302,
          headers: { location: destination },
        });
      }) as typeof fetch;
      const result = await parsePublicGoogleSheet(
        "https://docs.google.com/spreadsheets/d/abcdefghijk123456789/edit",
      );
      assert.equal(fetchCount, 1);
      assert.deepEqual(result.issues.map((issue) => issue.code), ["SHEET_REDIRECT_REJECTED"]);
      assert.doesNotMatch(result.issues.map((issue) => issue.message).join(" "), /spreadsheet is empty/i);
    }
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("Google Sheets retrieval enforces the redirect hop limit", async () => {
  const originalFetch = globalThis.fetch;
  let fetchCount = 0;
  globalThis.fetch = (async () => {
    fetchCount += 1;
    const next = fetchCount;
    return new Response(null, {
      status: 307,
      headers: { location: `https://doc-node-${next}-sheets.googleusercontent.com/export/test` },
    });
  }) as typeof fetch;
  try {
    const result = await parsePublicGoogleSheet(
      "https://docs.google.com/spreadsheets/d/abcdefghijk123456789/edit",
    );
    assert.equal(fetchCount, 4); // initial request plus the three permitted redirect hops
    assert.deepEqual(result.issues.map((issue) => issue.code), ["SHEET_REDIRECT_REJECTED"]);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("Google Sheets network and access failures are not reported as empty spreadsheets", async () => {
  const originalFetch = globalThis.fetch;
  try {
    globalThis.fetch = (async () => {
      throw new TypeError("network failure");
    }) as typeof fetch;
    const networkFailure = await parsePublicGoogleSheet(
      "https://docs.google.com/spreadsheets/d/abcdefghijk123456789/edit",
    );
    assert.deepEqual(networkFailure.issues.map((issue) => issue.code), ["SHEET_UNAVAILABLE"]);

    globalThis.fetch = (async () => new Response("Forbidden", {
      status: 403,
      headers: { "content-type": "text/html" },
    })) as typeof fetch;
    const accessFailure = await parsePublicGoogleSheet(
      "https://docs.google.com/spreadsheets/d/abcdefghijk123456789/edit",
    );
    assert.deepEqual(accessFailure.issues.map((issue) => issue.code), ["SHEET_NOT_PUBLIC"]);

    globalThis.fetch = (async () => new Response("Category,Dish Name,Price\n", {
      status: 200,
      headers: { "content-type": "text/csv" },
    })) as typeof fetch;
    const emptySheet = await parsePublicGoogleSheet(
      "https://docs.google.com/spreadsheets/d/abcdefghijk123456789/edit",
    );
    assert.deepEqual(emptySheet.issues.map((issue) => issue.code), ["EMPTY_FILE"]);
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

test("Google Sheets selected-worksheet handling prefers active hash gid and reports missing or empty tabs", async () => {
  const originalFetch = globalThis.fetch;
  const requested: string[] = [];
  globalThis.fetch = (async (input: Parameters<typeof fetch>[0]) => {
    const urlStr = String(input);
    requested.push(urlStr);
    const gid = new URL(urlStr).searchParams.get("gid");
    if (gid === "999999") {
      return new Response("Not Found", { status: 400, headers: { "content-type": "text/html" } });
    }
    if (gid === "777") {
      return new Response("", { status: 200, headers: { "content-type": "text/csv" } });
    }
    return new Response("Category,Dish Name,Price\nMains,Idli,60", {
      status: 200,
      headers: { "content-type": "text/csv" },
    });
  }) as typeof fetch;
  try {
    const hashWins = await parsePublicGoogleSheet(
      "https://docs.google.com/spreadsheets/d/abcdefghijk123456789/edit?gid=0#gid=456789",
    );
    assert.equal(hashWins.issues.length, 0);
    assert.equal(new URL(requested[0]).searchParams.get("gid"), "456789");

    const htmlView = await parsePublicGoogleSheet(
      "https://docs.google.com/spreadsheets/d/abcdefghijk123456789/htmlview#gid=123",
    );
    assert.equal(htmlView.issues.length, 0);
    assert.equal(new URL(requested[1]).searchParams.get("gid"), "123");

    const missingTab = await parsePublicGoogleSheet(
      "https://docs.google.com/spreadsheets/d/abcdefghijk123456789/edit#gid=999999",
    );
    assert.deepEqual(missingTab.issues.map((issue) => issue.code), ["WORKSHEET_NOT_FOUND"]);

    const emptyTab = await parsePublicGoogleSheet(
      "https://docs.google.com/spreadsheets/d/abcdefghijk123456789/edit#gid=777",
    );
    assert.ok(emptyTab.issues.some((issue) => issue.code === "EMPTY_FILE"));

    const emptyGid = await parsePublicGoogleSheet(
      "https://docs.google.com/spreadsheets/d/abcdefghijk123456789/edit?gid=",
    );
    assert.deepEqual(emptyGid.issues.map((issue) => issue.code), ["INVALID_SHEETS_URL"]);

    const badGid = await parsePublicGoogleSheet(
      "https://docs.google.com/spreadsheets/d/abcdefghijk123456789/edit#gid=sheet1",
    );
    assert.deepEqual(badGid.issues.map((issue) => issue.code), ["INVALID_SHEETS_URL"]);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("XLSX archive safety limits reject zip bombs, spoofed sizes, excessive entries, macros, external links, path traversal, and wide sheets", async () => {
  const highRatioZip = buildSyntheticZip([
    { name: "xl/worksheets/sheet1.xml", data: Buffer.alloc(512 * 1024, 0x41), compress: true },
  ]);
  const highRatioRes = await parseSpreadsheetBuffer(highRatioZip, "xlsx");
  assert.ok(highRatioRes.issues.some((issue) => issue.code === "UNSAFE_XLSX_ARCHIVE"));

  const spoofedZip = buildSyntheticZip([
    {
      name: "xl/worksheets/sheet1.xml",
      data: Buffer.alloc(21 * 1024 * 1024, 0x42),
      compress: true,
      spoofExpanded: 1024,
    },
  ]);
  const spoofedRes = await parseSpreadsheetBuffer(spoofedZip, "xlsx");
  assert.ok(spoofedRes.issues.some((issue) => issue.code === "UNSAFE_XLSX_ARCHIVE"));

  const tooManyEntriesZip = buildSyntheticZip(
    Array.from({ length: XLSX_MAX_ENTRIES + 1 }, (_, i) => ({
      name: `xl/entry-${i}.xml`,
      data: Buffer.from("<a/>"),
    })),
  );
  const tooManyEntriesRes = await parseSpreadsheetBuffer(tooManyEntriesZip, "xlsx");
  assert.ok(tooManyEntriesRes.issues.some((issue) => issue.code === "UNSAFE_XLSX_ARCHIVE"));

  const macroZip = buildSyntheticZip([
    { name: "xl/vbaProject.bin", data: Buffer.from("macro") },
  ]);
  const macroRes = await parseSpreadsheetBuffer(macroZip, "xlsx");
  assert.ok(macroRes.issues.some((issue) => issue.code === "UNSAFE_XLSX_CONTENT"));

  const externalLinkZip = buildSyntheticZip([
    { name: "xl/externalLinks/externalLink1.xml", data: Buffer.from("<externalLink/>") },
  ]);
  const externalLinkRes = await parseSpreadsheetBuffer(externalLinkZip, "xlsx");
  assert.ok(externalLinkRes.issues.some((issue) => issue.code === "UNSAFE_XLSX_CONTENT"));

  const traversalZip = buildSyntheticZip([
    { name: "../evil.xml", data: Buffer.from("<x/>") },
  ]);
  const traversalRes = await parseSpreadsheetBuffer(traversalZip, "xlsx");
  assert.ok(traversalRes.issues.some((issue) => issue.code === "UNSAFE_XLSX_ARCHIVE"));

  const wideWorkbook = new ExcelJS.Workbook();
  const wideSheet = wideWorkbook.addWorksheet("Sample Menu");
  wideSheet.addRow(["Category", "Dish Name", "Price", ...Array.from({ length: XLSX_MAX_COLUMNS }, (_, i) => `Col${i}`)]);
  const wideBuf = Buffer.from(await wideWorkbook.xlsx.writeBuffer());
  const wideRes = await parseSpreadsheetBuffer(wideBuf, "xlsx");
  assert.ok(wideRes.issues.some((issue) => issue.code === "WORKSHEET_TOO_WIDE"));
});
