import { createHash } from "node:crypto";
import { inflateRawSync } from "node:zlib";
import ExcelJS from "exceljs";
import { pool } from "@workspace/db";
import { itemSourceFingerprint } from "./cafeSurpriseMeLogic";

export const SPREADSHEET_IMPORT_MAX_BYTES = 5 * 1024 * 1024;
export const SPREADSHEET_IMPORT_MAX_ROWS = 500;
export const SPREADSHEET_IMPORT_MAX_DISHES = 500;
export const SPREADSHEET_IMPORT_MAX_PRICE_PAISE = 100_000_000;
export const XLSX_MAX_ENTRIES = 200;
export const XLSX_MAX_EXPANDED_BYTES = 20 * 1024 * 1024;
export const XLSX_MAX_COMPRESSION_RATIO = 100;
export const XLSX_MAX_COLUMNS = 50;
export const XLSX_PARSE_TIMEOUT_MS = 5_000;
const XLSX_MIME =
  "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";

export type SpreadsheetImportMode = "MERGE" | "REPLACE";
export type SpreadsheetDiet = "VEG" | "NON_VEG" | "EGGETARIAN";
export type SpreadsheetCourseRole = "STARTER" | "MAIN" | "SIDE" | "BEVERAGE" | "DESSERT";
export type SpreadsheetVariant = {
  label: string;
  pricePaise: number;
  servesPeopleMin?: number;
  servesPeopleMax?: number;
  servingNote?: string;
};
export type SpreadsheetDish = {
  category: string;
  name: string;
  description: string | null;
  diet: SpreadsheetDiet | null;
  courseRole?: SpreadsheetCourseRole;
  allergens?: string[];
  badge?: string;
  customBadge?: string;
  servesPeopleMin?: number;
  servesPeopleMax?: number;
  servingNote?: string;
  available?: boolean;
  variants: SpreadsheetVariant[];
};
export type SpreadsheetIssue = {
  rowNumber: number;
  code: string;
  message: string;
  field?: string;
  category?: string;
  dish?: string;
};
export type SpreadsheetParseResult = {
  dishes: SpreadsheetDish[];
  issues: SpreadsheetIssue[];
  rowsRead: number;
};

export class SpreadsheetMenuImportError extends Error {
  constructor(
    readonly code: string,
    message: string,
    readonly status: number,
  ) {
    super(message);
    this.name = "SpreadsheetMenuImportError";
  }
}

export function canManageSpreadsheetMenuImport(access: {
  isOwner: boolean;
  permission: string | null;
}): boolean {
  return access.isOwner || access.permission === "MANAGE";
}

type RawCell = string | number | null;
type RawRow = { rowNumber: number; values: RawCell[]; formulaColumns: number[] };

function cleanCell(value: RawCell): string {
  return value === null ? "" : String(value).trim();
}

function normalized(value: string): string {
  return value.normalize("NFKC").trim().replace(/\s+/g, " ").toLocaleLowerCase("en-IN");
}

function parsePrice(value: string): number | null {
  let amount = value.trim();
  if (amount.startsWith("₹")) {
    amount = amount.slice(1).trimStart();
  } else if (/^INR\s+/i.test(amount)) {
    amount = amount.replace(/^INR\s+/i, "");
  }

  const groupedDigits = String.raw`(?:\d+|\d{1,3}(?:,\d{3})+|\d{1,2}(?:,\d{2})+,\d{3})`;
  if (!new RegExp(`^${groupedDigits}(?:\\.\\d{0,2})?$`).test(amount)) return null;
  const [wholeText, fractionText = ""] = amount.replace(/,/g, "").split(".");
  const whole = Number(wholeText);
  if (!Number.isSafeInteger(whole)) return null;
  const paise = whole * 100 + Number(fractionText.padEnd(2, "0"));
  return Number.isSafeInteger(paise) && paise > 0 && paise <= SPREADSHEET_IMPORT_MAX_PRICE_PAISE
    ? paise
    : null;
}

function parseDiet(value: string): SpreadsheetDiet | null | undefined {
  if (!value) return null;
  const key = normalized(value).replace(/[\s_-]+/g, "");
  if (key === "veg" || key === "vegetarian") return "VEG";
  if (key === "nonveg" || key === "nonvegetarian") return "NON_VEG";
  if (key === "egg" || key === "eggetarian") return "EGGETARIAN";
  return undefined;
}

function parseCourseRole(value: string): SpreadsheetCourseRole | null | undefined {
  if (!value) return null;
  const key = normalized(value).replace(/[\s_-]+/g, "");
  const roles: Record<string, SpreadsheetCourseRole> = {
    starter: "STARTER",
    main: "MAIN",
    side: "SIDE",
    beverage: "BEVERAGE",
    dessert: "DESSERT",
  };
  return roles[key];
}

function parseYesNo(value: string): boolean | null | undefined {
  if (!value) return undefined;
  const key = normalized(value);
  if (["yes", "y", "true"].includes(key)) return true;
  if (["no", "n", "false"].includes(key)) return false;
  return null;
}

function parsePeople(value: string): number | null | undefined {
  if (!value) return undefined;
  if (!/^\d+$/.test(value)) return null;
  const count = Number(value);
  return Number.isInteger(count) && count >= 1 && count <= 50 ? count : null;
}

function parseCsv(text: string): { rows: RawRow[]; issue: SpreadsheetIssue | null } {
  const input = text.replace(/^\uFEFF/, "");
  const rows: RawRow[] = [];
  let cells: string[] = [];
  let field = "";
  let quoted = false;
  let rowNumber = 1;
  for (let i = 0; i < input.length; i += 1) {
    const char = input[i];
    if (quoted) {
      if (char === '"' && input[i + 1] === '"') {
        field += '"';
        i += 1;
      } else if (char === '"') {
        quoted = false;
      } else {
        field += char;
      }
      continue;
    }
    if (char === '"' && field.length === 0) {
      quoted = true;
    } else if (char === ",") {
      cells.push(field);
      field = "";
    } else if (char === "\n" || char === "\r") {
      cells.push(field);
      field = "";
      if (char === "\r" && input[i + 1] === "\n") i += 1;
      if (cells.some((cell) => cell.trim() !== "")) {
        rows.push({ rowNumber, values: cells, formulaColumns: [] });
      }
      cells = [];
      rowNumber += 1;
    } else {
      field += char;
    }
  }
  if (quoted) {
    return {
      rows: [],
      issue: {
        rowNumber,
        code: "MALFORMED_CSV",
        message: "A quoted cell was not closed. Fix the CSV and upload it again.",
      },
    };
  }
  cells.push(field);
  if (cells.some((cell) => cell.trim() !== "")) {
    rows.push({ rowNumber, values: cells, formulaColumns: [] });
  }
  return { rows, issue: null };
}

function xlsxCell(cell: ExcelJS.Cell): { value: RawCell; formula: boolean } {
  const value = cell.value;
  if (value === null || value === undefined) return { value: null, formula: false };
  if (typeof value === "string" || typeof value === "number") {
    return { value, formula: false };
  }
  if (typeof value === "object" && ("formula" in value || "sharedFormula" in value)) {
    return { value: null, formula: true };
  }
  if (typeof value === "object" && "richText" in value) {
    return {
      value: value.richText.map((part) => part.text).join(""),
      formula: false,
    };
  }
  return { value: null, formula: false };
}

function inspectXlsxArchive(buffer: Buffer): SpreadsheetIssue | null {
  const minEocd = Math.max(0, buffer.length - 65_557);
  let eocd = -1;
  for (let offset = buffer.length - 22; offset >= minEocd; offset -= 1) {
    if (buffer.readUInt32LE(offset) === 0x06054b50) {
      eocd = offset;
      break;
    }
  }
  if (eocd < 0 || eocd + 22 > buffer.length) {
    return { rowNumber: 1, code: "MALFORMED_XLSX", message: "This Excel workbook has an invalid ZIP structure." };
  }
  const entries = buffer.readUInt16LE(eocd + 10);
  const directorySize = buffer.readUInt32LE(eocd + 12);
  const directoryOffset = buffer.readUInt32LE(eocd + 16);
  if (
    entries < 1 ||
    entries > XLSX_MAX_ENTRIES ||
    directoryOffset + directorySize > eocd ||
    directoryOffset + directorySize > buffer.length
  ) {
    return { rowNumber: 1, code: "UNSAFE_XLSX_ARCHIVE", message: "The workbook contains too many or invalid compressed entries." };
  }
  let cursor = directoryOffset;
  let declaredExpandedBytes = 0;
  let actualExpandedBytes = 0;
  let totalCompressedBytes = 0;
  const names: string[] = [];
  for (let index = 0; index < entries; index += 1) {
    if (cursor + 46 > directoryOffset + directorySize || buffer.readUInt32LE(cursor) !== 0x02014b50) {
      return { rowNumber: 1, code: "MALFORMED_XLSX", message: "This Excel workbook has an invalid ZIP directory." };
    }
    const method = buffer.readUInt16LE(cursor + 10);
    const compressed = buffer.readUInt32LE(cursor + 20);
    const expanded = buffer.readUInt32LE(cursor + 24);
    const nameLength = buffer.readUInt16LE(cursor + 28);
    const extraLength = buffer.readUInt16LE(cursor + 30);
    const commentLength = buffer.readUInt16LE(cursor + 32);
    const localHeaderOffset = buffer.readUInt32LE(cursor + 42);
    if (
      compressed === 0xffffffff ||
      expanded === 0xffffffff ||
      localHeaderOffset === 0xffffffff ||
      (compressed === 0 && expanded > 0) ||
      (method !== 0 && method !== 8) ||
      nameLength === 0 ||
      cursor + 46 + nameLength + extraLength + commentLength > directoryOffset + directorySize
    ) {
      return { rowNumber: 1, code: "UNSAFE_XLSX_ARCHIVE", message: "The workbook uses unsupported ZIP features." };
    }
    const name = buffer.toString("utf8", cursor + 46, cursor + 46 + nameLength);
    if (name.includes("..") || name.startsWith("/") || name.startsWith("\\")) {
      return { rowNumber: 1, code: "UNSAFE_XLSX_ARCHIVE", message: "The workbook contains invalid archive paths." };
    }
    names.push(name);
    totalCompressedBytes += compressed;
    declaredExpandedBytes += expanded;
    if (declaredExpandedBytes > XLSX_MAX_EXPANDED_BYTES) {
      return { rowNumber: 1, code: "UNSAFE_XLSX_ARCHIVE", message: "The workbook expands beyond the supported size limit." };
    }
    if (expanded > 64 * 1024 && expanded / Math.max(compressed, 1) > XLSX_MAX_COMPRESSION_RATIO) {
      return { rowNumber: 1, code: "UNSAFE_XLSX_ARCHIVE", message: "The workbook compression ratio exceeds the supported safety limit." };
    }
    if (localHeaderOffset + 30 > directoryOffset || buffer.readUInt32LE(localHeaderOffset) !== 0x04034b50) {
      return { rowNumber: 1, code: "MALFORMED_XLSX", message: "This Excel workbook has an invalid ZIP entry header." };
    }
    const localNameLength = buffer.readUInt16LE(localHeaderOffset + 26);
    const localExtraLength = buffer.readUInt16LE(localHeaderOffset + 28);
    const dataStart = localHeaderOffset + 30 + localNameLength + localExtraLength;
    const dataEnd = dataStart + compressed;
    if (dataEnd > directoryOffset || dataEnd > buffer.length) {
      return { rowNumber: 1, code: "MALFORMED_XLSX", message: "This Excel workbook has a truncated ZIP entry." };
    }
    const remainingBudget = XLSX_MAX_EXPANDED_BYTES - actualExpandedBytes;
    if (method === 0) {
      if (compressed > remainingBudget) {
        return { rowNumber: 1, code: "UNSAFE_XLSX_ARCHIVE", message: "The workbook expands beyond the supported size limit." };
      }
      actualExpandedBytes += compressed;
    } else {
      try {
        const inflated = inflateRawSync(buffer.subarray(dataStart, dataEnd), {
          maxOutputLength: remainingBudget,
        });
        if (inflated.length > 64 * 1024 && inflated.length / Math.max(compressed, 1) > XLSX_MAX_COMPRESSION_RATIO) {
          return { rowNumber: 1, code: "UNSAFE_XLSX_ARCHIVE", message: "The workbook compression ratio exceeds the supported safety limit." };
        }
        actualExpandedBytes += inflated.length;
      } catch (error) {
        const code = (error as NodeJS.ErrnoException | null)?.code;
        if (code === "ERR_BUFFER_TOO_LARGE" || /maxOutputLength|length/i.test(String(error))) {
          return { rowNumber: 1, code: "UNSAFE_XLSX_ARCHIVE", message: "The workbook expands beyond the supported size limit." };
        }
        return { rowNumber: 1, code: "MALFORMED_XLSX", message: "This Excel workbook could not be decompressed safely." };
      }
    }
    cursor += 46 + nameLength + extraLength + commentLength;
  }
  if (
    actualExpandedBytes > XLSX_MAX_EXPANDED_BYTES ||
    (actualExpandedBytes > 256 * 1024 && actualExpandedBytes / Math.max(totalCompressedBytes, 1) > XLSX_MAX_COMPRESSION_RATIO)
  ) {
    return { rowNumber: 1, code: "UNSAFE_XLSX_ARCHIVE", message: "The workbook expands beyond the supported safety limit." };
  }
  const blockedFragments = [
    "externallinks/",
    "vbaproject",
    "activex/",
    "embeddings/",
    "xl/macrosheets/",
    "xl/dialogsheets/",
  ];
  if (names.some((name) => blockedFragments.some((fragment) => name.toLowerCase().includes(fragment)))) {
    return { rowNumber: 1, code: "UNSAFE_XLSX_CONTENT", message: "External workbook links, macros, and embedded objects are not supported." };
  }
  return null;
}

async function parseXlsx(buffer: Buffer): Promise<{ rows: RawRow[]; issue: SpreadsheetIssue | null }> {
  if (buffer.length < 4 || buffer[0] !== 0x50 || buffer[1] !== 0x4b) {
    return {
      rows: [],
      issue: {
        rowNumber: 1,
        code: "MALFORMED_XLSX",
        message: "This is not a valid Excel workbook. Choose a real .xlsx file.",
      },
    };
  }
  const archiveIssue = inspectXlsxArchive(buffer);
  if (archiveIssue) return { rows: [], issue: archiveIssue };
  const startedAt = Date.now();
  try {
    const workbook = new ExcelJS.Workbook();
    await workbook.xlsx.load(
      buffer as unknown as Parameters<ExcelJS.Workbook["xlsx"]["load"]>[0],
    );
    const sheet =
      workbook.getWorksheet("Sample Menu") ??
      workbook.worksheets.find((candidate) => candidate.state === "visible") ??
      workbook.worksheets[0];
    if (!sheet) {
      return {
        rows: [],
        issue: {
          rowNumber: 1,
          code: "MISSING_WORKSHEET",
          message: "The workbook does not contain a readable worksheet.",
        },
      };
    }
    if (sheet.columnCount > XLSX_MAX_COLUMNS) {
      return {
        rows: [],
        issue: {
          rowNumber: 1,
          code: "WORKSHEET_TOO_WIDE",
          message: `The worksheet has more than ${XLSX_MAX_COLUMNS} columns. Keep only the menu columns and upload again.`,
        },
      };
    }
    const rows: RawRow[] = [];
    let rowLimitExceeded = false;
    let columnLimitExceeded = false;
    let timedOut = false;
    let overflowRowNumber = SPREADSHEET_IMPORT_MAX_ROWS + 2;
    sheet.eachRow({ includeEmpty: false }, (row, rowNumber) => {
      if (timedOut || columnLimitExceeded) return;
      if (Date.now() - startedAt > XLSX_PARSE_TIMEOUT_MS) {
        timedOut = true;
        return;
      }
      if (rows.length > SPREADSHEET_IMPORT_MAX_ROWS) {
        rowLimitExceeded = true;
        overflowRowNumber = rowNumber;
        return;
      }
      const values: RawCell[] = [];
      const formulaColumns: number[] = [];
      row.eachCell({ includeEmpty: true }, (cell, columnNumber) => {
        if (columnNumber > XLSX_MAX_COLUMNS) {
          columnLimitExceeded = true;
          return;
        }
        const result = xlsxCell(cell);
        values[columnNumber - 1] = result.value;
        if (result.formula) formulaColumns.push(columnNumber - 1);
      });
      if (!columnLimitExceeded) {
        rows.push({ rowNumber, values, formulaColumns });
      }
    });
    if (timedOut) {
      return {
        rows: [],
        issue: {
          rowNumber: 1,
          code: "XLSX_PARSE_TIMEOUT",
          message: "The workbook took too long to read. Simplify the sheet and try again.",
        },
      };
    }
    if (columnLimitExceeded) {
      return {
        rows: [],
        issue: {
          rowNumber: 1,
          code: "WORKSHEET_TOO_WIDE",
          message: `The worksheet has more than ${XLSX_MAX_COLUMNS} columns. Keep only the menu columns and upload again.`,
        },
      };
    }
    if (rowLimitExceeded) {
      return {
        rows,
        issue: {
          rowNumber: overflowRowNumber,
          code: "ROW_LIMIT",
          message: `The limit is ${SPREADSHEET_IMPORT_MAX_ROWS} menu rows. Remove extra rows and upload again.`,
        },
      };
    }
    return { rows, issue: null };
  } catch {
    return {
      rows: [],
      issue: {
        rowNumber: 1,
        code: "MALFORMED_XLSX",
        message: "Excel could not read this workbook. Save it as .xlsx and try again.",
      },
    };
  }
}

function validateRows(rows: RawRow[], initialIssue: SpreadsheetIssue | null): SpreadsheetParseResult {
  const issues: SpreadsheetIssue[] = initialIssue ? [initialIssue] : [];
  const header = rows[0];
  if (!header) {
    issues.push({ rowNumber: 1, code: "EMPTY_FILE", message: "The spreadsheet is empty." });
    return { dishes: [], issues, rowsRead: 0 };
  }
  const aliases: Record<string, string> = {
    category: "category",
    "dish name": "dish",
    price: "price",
    variant: "variant",
    diet: "diet",
    description: "description",
    "course role": "courseRole",
    allergens: "allergens",
    badge: "badge",
    "custom badge": "customBadge",
    "minimum people": "servesMin",
    "maximum people": "servesMax",
    "serving note": "servingNote",
    "diet confirmed": "deprecatedDietConfirmed",
    "serving confirmed": "deprecatedServingConfirmed",
    available: "available",
    "variant minimum people": "variantServesMin",
    "variant maximum people": "variantServesMax",
    "variant serving note": "variantServingNote",
    "variant serving confirmed": "deprecatedVariantServingConfirmed",
  };
  const columns = new Map<string, number>();
  header.values.forEach((value, index) => {
    const label = cleanCell(value);
    const key = aliases[normalized(label)];
    if (!key) return;
    if (columns.has(key)) {
      issues.push({
        rowNumber: header.rowNumber,
        code: "DUPLICATE_HEADER",
        field: label,
        message: `The ${label} column appears more than once.`,
      });
    } else {
      columns.set(key, index);
    }
  });
  for (const required of ["category", "dish", "price"]) {
    if (!columns.has(required)) {
      const label = required === "dish" ? "Dish Name" : required[0].toUpperCase() + required.slice(1);
      issues.push({
        rowNumber: header.rowNumber,
        code: "MISSING_HEADER",
        field: label,
        message: `Add the required ${label} column.`,
      });
    }
  }
  if (issues.some((issue) => issue.code === "MISSING_HEADER" || issue.code === "DUPLICATE_HEADER")) {
    return { dishes: [], issues, rowsRead: Math.max(0, rows.length - 1) };
  }

  const dataRows = rows.slice(1);
  if (dataRows.length === 0) {
    issues.push({
      rowNumber: header.rowNumber,
      code: "EMPTY_FILE",
      message: "The spreadsheet has headers but no menu rows.",
    });
    return { dishes: [], issues, rowsRead: 0 };
  }
  if (dataRows.length > SPREADSHEET_IMPORT_MAX_ROWS) {
    issues.push({
      rowNumber: dataRows[SPREADSHEET_IMPORT_MAX_ROWS]?.rowNumber ?? header.rowNumber + SPREADSHEET_IMPORT_MAX_ROWS + 1,
      code: "ROW_LIMIT",
      message: `The limit is ${SPREADSHEET_IMPORT_MAX_ROWS} menu rows. Remove extra rows and upload again.`,
    });
  }

  type ParsedRowDish = SpreadsheetDish & { rowNumber: number; variantSpecified: boolean };
  const rawDishes: ParsedRowDish[] = [];
  const cell = (row: RawRow, key: string) =>
    columns.has(key) ? cleanCell(row.values[columns.get(key)!]) : "";
  const fieldIssue = (row: RawRow, category: string, name: string, field: string, code: string, message: string) => {
    issues.push({
      rowNumber: row.rowNumber,
      code,
      field,
      message,
      ...(category ? { category } : {}),
      ...(name ? { dish: name } : {}),
    });
  };
  const readRange = (
    row: RawRow,
    category: string,
    name: string,
    minKey: string,
    maxKey: string,
    minField: string,
    maxField: string,
  ): { min?: number; max?: number } | null => {
    const minText = cell(row, minKey);
    const maxText = cell(row, maxKey);
    if (!minText && !maxText) return {};
    const min = parsePeople(minText);
    const max = parsePeople(maxText);
    let invalid = false;
    if (min === null) {
      fieldIssue(row, category, name, minField, "INVALID_SERVING_RANGE", `${minField} must be a whole number from 1 to 50.`);
      invalid = true;
    } else if (min === undefined) {
      fieldIssue(row, category, name, minField, `${minField.toUpperCase().replaceAll(" ", "_")}_REQUIRED`, `Enter ${minField} when ${maxField} is provided.`);
      invalid = true;
    }
    if (max === null) {
      fieldIssue(row, category, name, maxField, "INVALID_SERVING_RANGE", `${maxField} must be a whole number from 1 to 50.`);
      invalid = true;
    } else if (max === undefined) {
      fieldIssue(row, category, name, maxField, `${maxField.toUpperCase().replaceAll(" ", "_")}_REQUIRED`, `Enter ${maxField} when ${minField} is provided.`);
      invalid = true;
    }
    if (!invalid && min !== null && min !== undefined && max !== null && max !== undefined && max < min) {
      fieldIssue(row, category, name, maxField, "INVALID_SERVING_RANGE", `${maxField} must be greater than or equal to ${minField}.`);
      invalid = true;
    }
    return invalid ? null : { min: min!, max: max! };
  };

  for (const row of dataRows.slice(0, SPREADSHEET_IMPORT_MAX_ROWS)) {
    const before = issues.length;
    const category = cell(row, "category");
    const name = cell(row, "dish");
    const priceText = cell(row, "price");
    const variant = cell(row, "variant");
    const description = cell(row, "description") || null;
    if (row.formulaColumns.length) {
      fieldIssue(row, category, name, "Spreadsheet row", "FORMULA_NOT_ALLOWED", "Replace formulas with plain values before importing.");
      continue;
    }
    if (!category) fieldIssue(row, category, name, "Category", "MISSING_VALUE", "Category is required on every menu row.");
    if (!name) fieldIssue(row, category, name, "Dish Name", "MISSING_VALUE", "Dish Name is required on every menu row.");
    if (!priceText) fieldIssue(row, category, name, "Price", "MISSING_VALUE", "Price is required on every menu row.");
    if (!category || !name || !priceText) continue;

    if (category.length > 80) fieldIssue(row, category, name, "Category", "VALUE_TOO_LONG", "Category must be 80 characters or fewer.");
    if (name.length > 120) fieldIssue(row, category, name, "Dish Name", "VALUE_TOO_LONG", "Dish Name must be 120 characters or fewer.");
    if (variant.length > 80) fieldIssue(row, category, name, "Variant", "VALUE_TOO_LONG", "Variant must be 80 characters or fewer.");
    if ((description?.length ?? 0) > 500) fieldIssue(row, category, name, "Description", "VALUE_TOO_LONG", "Description must be 500 characters or fewer.");
    const pricePaise = parsePrice(priceText);
    if (pricePaise === null) fieldIssue(row, category, name, "Price", "INVALID_PRICE", "Enter a positive INR price with no more than two decimal places.");

    const diet = parseDiet(cell(row, "diet"));
    if (diet === undefined) fieldIssue(row, category, name, "Diet", "INVALID_DIET", "Diet must be Veg, Non-Veg, or Egg.");
    const roleText = cell(row, "courseRole");
    const courseRole = parseCourseRole(roleText);
    if (courseRole === undefined) fieldIssue(row, category, name, "Course Role", "INVALID_COURSE_ROLE", "Course Role must be STARTER, MAIN, SIDE, BEVERAGE, or DESSERT.");
    const allergensText = cell(row, "allergens");
    const allergens = allergensText
      ? [...new Set(allergensText.split(",").map((entry) => entry.trim()).filter(Boolean))]
      : undefined;
    if (allergensText && !allergens?.length) {
      fieldIssue(row, category, name, "Allergens", "INVALID_ALLERGENS", "Enter one or more allergen labels separated by commas.");
    }
    if (allergens && allergens.length > 20) fieldIssue(row, category, name, "Allergens", "TOO_MANY_ALLERGENS", "Enter no more than 20 comma-separated allergens.");
    if (allergens?.some((entry) => entry.length > 40)) fieldIssue(row, category, name, "Allergens", "ALLERGEN_TOO_LONG", "Each allergen must be 40 characters or fewer.");

    const badge = cell(row, "badge") || undefined;
    const customBadge = cell(row, "customBadge") || undefined;
    if (badge && badge.length > 40) fieldIssue(row, category, name, "Badge", "VALUE_TOO_LONG", "Badge must be 40 characters or fewer.");
    if (customBadge && customBadge.length > 40) fieldIssue(row, category, name, "Custom Badge", "VALUE_TOO_LONG", "Custom Badge must be 40 characters or fewer.");
    const servingNote = cell(row, "servingNote") || undefined;
    const variantServingNote = cell(row, "variantServingNote") || undefined;
    if (servingNote && servingNote.length > 240) fieldIssue(row, category, name, "Serving Note", "VALUE_TOO_LONG", "Serving Note must be 240 characters or fewer.");
    if (variantServingNote && variantServingNote.length > 240) fieldIssue(row, category, name, "Variant Serving Note", "VALUE_TOO_LONG", "Variant Serving Note must be 240 characters or fewer.");

    const available = parseYesNo(cell(row, "available"));
    const yesNoFields: Array<[string, boolean | null | undefined]> = [
      ["Available", available],
    ];
    for (const [field, parsed] of yesNoFields) {
      if (parsed === null) fieldIssue(row, category, name, field, "INVALID_YES_NO", `${field} must be Yes or No.`);
    }

    const dishRange = readRange(row, category, name, "servesMin", "servesMax", "Minimum People", "Maximum People");
    const variantRange = readRange(row, category, name, "variantServesMin", "variantServesMax", "Variant Minimum People", "Variant Maximum People");
    if (issues.length !== before) continue;
    rawDishes.push({
      category,
      name,
      description,
      diet: diet ?? null,
      ...(courseRole ? { courseRole } : {}),
      ...(allergens ? { allergens } : {}),
      ...(badge ? { badge } : {}),
      ...(customBadge ? { customBadge } : {}),
      ...(dishRange?.min !== undefined ? { servesPeopleMin: dishRange.min } : {}),
      ...(dishRange?.max !== undefined ? { servesPeopleMax: dishRange.max } : {}),
      ...(servingNote ? { servingNote } : {}),
      ...(available !== undefined ? { available: available as boolean } : {}),
      variants: [{
        label: variant,
        pricePaise: pricePaise!,
        ...(variantRange?.min !== undefined ? { servesPeopleMin: variantRange.min } : {}),
        ...(variantRange?.max !== undefined ? { servesPeopleMax: variantRange.max } : {}),
        ...(variantServingNote ? { servingNote: variantServingNote } : {}),
      }],
      rowNumber: row.rowNumber,
      variantSpecified: variant !== "",
    });
  }

  const groups = new Map<string, ParsedRowDish[]>();
  const rowSignatures = new Map<string, number>();
  for (const dish of rawDishes) {
    const groupKey = `${normalized(dish.category)}\u0000${normalized(dish.name)}`;
    const rowVariant = dish.variants[0];
    const signature = [
      groupKey,
      normalized(rowVariant.label),
      rowVariant.pricePaise,
      normalized(dish.description ?? ""),
      dish.diet ?? "",
      dish.courseRole ?? "",
      JSON.stringify(dish.allergens ?? []),
      dish.badge ?? "",
      dish.customBadge ?? "",
      dish.servesPeopleMin ?? "",
      dish.servesPeopleMax ?? "",
      dish.servingNote ?? "",
      dish.available ?? "",
      rowVariant.servesPeopleMin ?? "",
      rowVariant.servesPeopleMax ?? "",
      rowVariant.servingNote ?? "",
    ].join("\u0000");
    const firstDuplicate = rowSignatures.get(signature);
    if (firstDuplicate !== undefined) {
      issues.push({
        rowNumber: dish.rowNumber,
        code: "DUPLICATE_ROW",
        message: `This row duplicates row ${firstDuplicate}. Remove the duplicate or correct it.`,
        category: dish.category,
        dish: dish.name,
      });
    } else {
      rowSignatures.set(signature, dish.rowNumber);
    }
    groups.set(groupKey, [...(groups.get(groupKey) ?? []), dish]);
  }

  const dishes: SpreadsheetDish[] = [];
  for (const group of groups.values()) {
    const first = group[0];
    const seenVariants = new Map<string, { rowNumber: number; pricePaise: number }>();
    const variants: SpreadsheetVariant[] = [];
    const description = group.find((row) => row.description)?.description ?? null;
    const firstDiet = group.find((row) => row.diet)?.diet ?? null;
    const rowIssue = (row: ParsedRowDish, field: string) => issues.push({
      rowNumber: row.rowNumber,
      code: "CONFLICTING_DISH_FIELD",
      field,
      message: `Repeated rows for "${first.name}" must use the same ${field} value.`,
      category: first.category,
      dish: first.name,
    });
    const pickShared = <T,>(
      field: string,
      get: (row: ParsedRowDish) => T | null | undefined,
      keyOf: (value: T) => string = (value) => JSON.stringify(value),
    ): T | undefined => {
      let chosen: T | undefined;
      let chosenKey: string | undefined;
      for (const row of group) {
        const value = get(row);
        if (value === undefined || value === null) continue;
        const key = keyOf(value);
        if (chosenKey === undefined) {
          chosen = value;
          chosenKey = key;
        } else if (key !== chosenKey) rowIssue(row, field);
      }
      return chosen;
    };
    const courseRole = pickShared("Course Role", (row) => row.courseRole);
    const allergens = pickShared("Allergens", (row) => row.allergens, (value) => value.map(normalized).sort().join(","));
    const badge = pickShared("Badge", (row) => row.badge);
    const customBadge = pickShared("Custom Badge", (row) => row.customBadge);
    const available = pickShared("Available", (row) => row.available);
    const dishRanges = group.filter((row) => row.servesPeopleMin !== undefined || row.servesPeopleMax !== undefined);
    const dishRange = dishRanges.length
      ? pickShared("Minimum People / Maximum People", (row) =>
          row.servesPeopleMin !== undefined || row.servesPeopleMax !== undefined
            ? { min: row.servesPeopleMin, max: row.servesPeopleMax }
            : undefined)
      : undefined;
    if (group.length > 1 && group.some((row) => !row.variantSpecified)) {
      issues.push({
        rowNumber: group.find((row) => !row.variantSpecified)?.rowNumber ?? first.rowNumber,
        code: "AMBIGUOUS_VARIANTS",
        field: "Variant",
        message: `Repeated dish "${first.name}" needs a distinct Variant on every row.`,
        category: first.category,
        dish: first.name,
      });
      continue;
    }
    if (new Set(group.map((row) => row.diet).filter((value) => !!value)).size > 1) {
      issues.push({
        rowNumber: group[1]?.rowNumber ?? first.rowNumber,
        code: "CONFLICTING_DIET",
        field: "Diet",
        message: `Repeated dish "${first.name}" has conflicting dietary classifications.`,
        category: first.category,
        dish: first.name,
      });
      continue;
    }
    for (const row of group) {
      const sourceVariant = row.variants[0];
      const label = sourceVariant.label || "Regular";
      const key = normalized(label);
      const previous = seenVariants.get(key);
      if (previous) {
        issues.push({
          rowNumber: row.rowNumber,
          code: previous.pricePaise === sourceVariant.pricePaise ? "DUPLICATE_VARIANT" : "CONFLICTING_PRICE",
          field: "Variant",
          message: previous.pricePaise === sourceVariant.pricePaise
            ? `Variant "${label}" duplicates row ${previous.rowNumber}.`
            : `Variant "${label}" has a different price than row ${previous.rowNumber}.`,
          category: first.category,
          dish: first.name,
        });
        continue;
      }
      seenVariants.set(key, { rowNumber: row.rowNumber, pricePaise: sourceVariant.pricePaise });
      const variant: SpreadsheetVariant = { label, pricePaise: sourceVariant.pricePaise };
      if (sourceVariant.servesPeopleMin !== undefined) variant.servesPeopleMin = sourceVariant.servesPeopleMin;
      if (sourceVariant.servesPeopleMax !== undefined) variant.servesPeopleMax = sourceVariant.servesPeopleMax;
      if (sourceVariant.servingNote) variant.servingNote = sourceVariant.servingNote;
      variants.push(variant);
    }
    const dish: SpreadsheetDish = {
      category: first.category,
      name: first.name,
      description,
      diet: firstDiet,
      variants,
    };
    if (courseRole) dish.courseRole = courseRole;
    if (allergens) dish.allergens = allergens;
    if (badge) dish.badge = badge;
    if (customBadge) dish.customBadge = customBadge;
    if (dishRange?.min !== undefined) dish.servesPeopleMin = dishRange.min;
    if (dishRange?.max !== undefined) dish.servesPeopleMax = dishRange.max;
    if (group.some((row) => row.servingNote)) dish.servingNote = pickShared("Serving Note", (row) => row.servingNote);
    if (available !== undefined) dish.available = available;
    dishes.push(dish);
  }

  return {
    dishes,
    issues: issues.sort((a, b) => a.rowNumber - b.rowNumber || a.code.localeCompare(b.code)),
    rowsRead: dataRows.length,
  };
}

export async function parseSpreadsheetBuffer(buffer: Buffer, format: "xlsx" | "csv") {
  if (buffer.length === 0) {
    return validateRows([], { rowNumber: 1, code: "EMPTY_FILE", message: "Choose a non-empty spreadsheet." });
  }
  if (buffer.length > SPREADSHEET_IMPORT_MAX_BYTES) {
    return validateRows([], {
      rowNumber: 1,
      code: "FILE_TOO_LARGE",
      message: `The file must be ${Math.floor(SPREADSHEET_IMPORT_MAX_BYTES / 1024 / 1024)} MB or smaller.`,
    });
  }
  if (format === "csv") {
    const csv = parseCsv(buffer.toString("utf8"));
    return validateRows(csv.rows, csv.issue);
  }
  const parsed = await parseXlsx(buffer);
  return validateRows(parsed.rows, parsed.issue);
}

export async function parsePublicGoogleSheet(rawUrl: string): Promise<SpreadsheetParseResult> {
  let url: URL;
  try {
    url = new URL(rawUrl);
  } catch {
    return failedGoogleSheetResult({ rowNumber: 1, code: "INVALID_SHEETS_URL", message: "Enter a valid Google Sheets URL." });
  }
  const match = url.pathname.match(/^\/spreadsheets\/d\/([A-Za-z0-9_-]{10,200})(?:\/(?:edit|view|htmlview))?\/?$/);
  if (
    url.protocol !== "https:" ||
    url.hostname !== "docs.google.com" ||
    url.port !== "" ||
    url.username !== "" ||
    url.password !== "" ||
    !match
  ) {
    return failedGoogleSheetResult({
      rowNumber: 1,
      code: "INVALID_SHEETS_URL",
      message: "Use a public Google Sheets link from docs.google.com/spreadsheets/d/…",
    });
  }
  const hashParams = new URLSearchParams(url.hash.replace(/^#/, ""));
  const hashGid = hashParams.has("gid") ? hashParams.get("gid")?.trim() ?? "" : null;
  const queryGid = url.searchParams.has("gid") ? url.searchParams.get("gid")?.trim() ?? "" : null;
  // Google Sheets updates the URL hash (#gid=...) when switching tabs while keeping any initial ?gid=...
  const gid = (hashGid && hashGid.length > 0 ? hashGid : null) ??
    (queryGid && queryGid.length > 0 ? queryGid : null) ??
    undefined;
  if ((hashGid !== null && hashGid === "") || (queryGid !== null && queryGid === "" && !hashGid)) {
    return failedGoogleSheetResult({ rowNumber: 1, code: "INVALID_SHEETS_URL", message: "The sheet tab identifier is invalid." });
  }
  if (gid && !/^\d{1,12}$/.test(gid)) {
    return failedGoogleSheetResult({ rowNumber: 1, code: "INVALID_SHEETS_URL", message: "The sheet tab identifier is invalid." });
  }
  const fetchUrl = new URL(`https://docs.google.com/spreadsheets/d/${match[1]}/export`);
  fetchUrl.searchParams.set("format", "csv");
  if (gid) fetchUrl.searchParams.set("gid", gid);
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 8_000);
  try {
    const response = await fetchGoogleSheetExport(fetchUrl, controller.signal);
    if (gid && (response.status === 400 || response.status === 404)) {
      return failedGoogleSheetResult({
        rowNumber: 1,
        code: "WORKSHEET_NOT_FOUND",
        message: "The selected worksheet tab could not be found or is unavailable. Open the menu tab in Google Sheets and copy its link again.",
      });
    }
    if (response.status === 401 || response.status === 403) {
      return failedGoogleSheetResult({
        rowNumber: 1,
        code: "SHEET_NOT_PUBLIC",
        message: "This sheet could not be read as public CSV. In Google Sheets, use Share → General access → Anyone with the link → Viewer, then retry.",
      });
    }
    if (!response.ok) {
      const isClientError = response.status >= 400 && response.status < 500;
      return failedGoogleSheetResult({
        rowNumber: 1,
        code: isClientError ? "SHEET_NOT_PUBLIC" : "SHEET_UNAVAILABLE",
        message: isClientError
          ? "Google Sheets denied or could not find this public sheet. Confirm the link is correct and sharing is set to Anyone with the link → Viewer."
          : `Google Sheets returned HTTP ${response.status}. Try again later.`,
      });
    }
    if (!response.headers.get("content-type")?.toLowerCase().includes("text/csv")) {
      return failedGoogleSheetResult({
        rowNumber: 1,
        code: "SHEET_NOT_PUBLIC",
        message: "This sheet could not be read as public CSV. In Google Sheets, use Share → General access → Anyone with the link → Viewer, then retry.",
      });
    }
    const reader = response.body?.getReader();
    if (!reader) {
      return failedGoogleSheetResult({
        rowNumber: 1,
        code: "SHEET_UNAVAILABLE",
        message: "Google Sheets returned no readable response body.",
      });
    }
    const chunks: Uint8Array[] = [];
    let total = 0;
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      total += value.byteLength;
      if (total > SPREADSHEET_IMPORT_MAX_BYTES) {
        await reader.cancel();
        return failedGoogleSheetResult({
          rowNumber: 1,
          code: "FILE_TOO_LARGE",
          message: `The sheet must export to ${Math.floor(SPREADSHEET_IMPORT_MAX_BYTES / 1024 / 1024)} MB or less.`,
        });
      }
      chunks.push(value);
    }
    return await parseSpreadsheetBuffer(Buffer.concat(chunks), "csv");
  } catch (error) {
    if (error instanceof GoogleSheetRedirectError) {
      return failedGoogleSheetResult({
        rowNumber: 1,
        code: "SHEET_REDIRECT_REJECTED",
        message: "Google Sheets redirected to an unsupported destination. The import was blocked for security.",
      });
    }
    return failedGoogleSheetResult({
      rowNumber: 1,
      code: "SHEET_UNAVAILABLE",
      message: "Google Sheets could not be reached. Check that the sheet is public and try again.",
    });
  } finally {
    clearTimeout(timeout);
  }
}

const GOOGLE_EXPORT_MAX_REDIRECTS = 3;
const GOOGLE_SHEETS_EXPORT_HOST = /^doc-[a-z0-9-]+-sheets\.googleusercontent\.com$/;

class GoogleSheetRedirectError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "GoogleSheetRedirectError";
  }
}

function isAllowedGoogleExportUrl(url: URL): boolean {
  if (
    url.protocol !== "https:" ||
    url.port !== "" ||
    url.username !== "" ||
    url.password !== ""
  ) {
    return false;
  }
  if (
    url.hostname === "docs.google.com" &&
    /^\/spreadsheets\/d\/[A-Za-z0-9_-]{10,200}\/export\/?$/.test(url.pathname)
  ) {
    return true;
  }
  return GOOGLE_SHEETS_EXPORT_HOST.test(url.hostname) && url.pathname.startsWith("/export/");
}

function failedGoogleSheetResult(issue: SpreadsheetIssue): SpreadsheetParseResult {
  // Retrieval failures must not be passed through validateRows(), which would
  // append EMPTY_FILE and misreport a network/access failure as empty data.
  return { dishes: [], issues: [issue], rowsRead: 0 };
}

async function fetchGoogleSheetExport(url: URL, signal: AbortSignal): Promise<Response> {
  let currentUrl = url;
  let redirectCount = 0;
  while (true) {
    const response = await fetch(currentUrl, {
      method: "GET",
      redirect: "manual",
      signal,
      headers: { Accept: "text/csv" },
    });
    if (![301, 302, 303, 307, 308].includes(response.status)) return response;

    const location = response.headers.get("location");
    if (!location || redirectCount >= GOOGLE_EXPORT_MAX_REDIRECTS) {
      throw new GoogleSheetRedirectError("Missing redirect destination or redirect limit exceeded");
    }
    let nextUrl: URL;
    try {
      nextUrl = new URL(location, currentUrl);
    } catch {
      throw new GoogleSheetRedirectError("Invalid redirect destination");
    }
    if (!isAllowedGoogleExportUrl(nextUrl)) {
      throw new GoogleSheetRedirectError("Redirect destination is not an approved Google export host");
    }
    currentUrl = nextUrl;
    redirectCount += 1;
  }
}

type Queryable = {
  query<R extends Record<string, unknown> = Record<string, unknown>>(
    text: string,
    values?: unknown[],
  ): Promise<{ rows: R[]; rowCount: number | null }>;
};
type ReleasableQueryable = Queryable & { release(): void };
type PoolLike = Queryable & { connect(): Promise<ReleasableQueryable> };

type ExistingCategory = { id: string; name: string; sort_order: number };
type ExistingItem = {
  id: string;
  category_id: string;
  name: string;
  description: string | null;
  diet: SpreadsheetDiet | null;
  allergens: string[];
  course_role: SpreadsheetCourseRole | null;
  badge: string | null;
  custom_badge: string | null;
  serves_people_min: number | null;
  serves_people_max: number | null;
  serving_note: string | null;
  image_object_path: string | null;
  available: boolean;
  sort_order: number;
};
type ExistingVariant = {
  id: string;
  item_id: string;
  label: string;
  price_paise: number;
  sort_order: number;
  serves_people_min: number | null;
  serves_people_max: number | null;
  serving_note: string | null;
};
type CategoryPlan = { name: string; index: number; existingId: string | null };
type ItemPlan = { dish: SpreadsheetDish; categoryId: string | null; existing: ExistingItem | null };

export type SpreadsheetImportPlan = {
  mode: SpreadsheetImportMode;
  fingerprint: string;
  categories: CategoryPlan[];
  existingCategories: ExistingCategory[];
  existingItems: ExistingItem[];
  add: ItemPlan[];
  update: ItemPlan[];
  remove: ExistingItem[];
  variantsRemoved: number;
  categoriesToRemove: ExistingCategory[];
  chefSpecial: { itemLinksRemoved: number; specialsRemoved: number; affectedItemNames: string[] };
  problems: string[];
};

async function fingerprintMenu(q: Queryable, profileId: string): Promise<string> {
  const hash = createHash("sha256");
  const result = await Promise.all([
    q.query(
      `SELECT id, name, sort_order, updated_at FROM cafe_restaurant_menu_categories
        WHERE profile_id = $1 ORDER BY id`,
      [profileId],
    ),
    q.query(
      `SELECT id, category_id, name, description, diet::text, diet_verified_at,
              course_role::text, course_role_verified_at, allergens, badge, custom_badge,
              serves_people_min, serves_people_max, serving_note, serving_verified_at,
              serving_source_fingerprint, available, sort_order, image_object_path, updated_at
         FROM cafe_restaurant_menu_items WHERE profile_id = $1 ORDER BY id`,
      [profileId],
    ),
    q.query(
      `SELECT v.id, v.item_id, v.label, v.price_paise, v.sort_order,
              v.serves_people_min, v.serves_people_max, v.serving_note,
              v.serving_verified_at, v.serving_source_fingerprint, v.updated_at
         FROM cafe_restaurant_menu_variants v
         JOIN cafe_restaurant_menu_items i ON i.id = v.item_id
        WHERE i.profile_id = $1 ORDER BY v.id`,
      [profileId],
    ),
    q.query(
      `SELECT id, special_id, item_id, special_price_paise, sort_order
         FROM cafe_restaurant_chef_special_items WHERE profile_id = $1 ORDER BY id`,
      [profileId],
    ),
  ]);
  for (const part of result) hash.update(JSON.stringify(part.rows)).update("|");
  return hash.digest("hex");
}

function nameKey(value: string) {
  return normalized(value);
}

function categoryDishKey(dish: Pick<SpreadsheetDish, "category" | "name">) {
  return `${nameKey(dish.category)}\u0000${nameKey(dish.name)}`;
}

export async function buildSpreadsheetImportPlan(
  q: Queryable,
  profileId: string,
  dishes: SpreadsheetDish[],
  mode: SpreadsheetImportMode,
): Promise<SpreadsheetImportPlan> {
  const problems: string[] = [];
  if (!dishes.length || dishes.length > SPREADSHEET_IMPORT_MAX_DISHES) {
    problems.push(`Import between 1 and ${SPREADSHEET_IMPORT_MAX_DISHES} dishes.`);
  }
  const categoriesRows = (await q.query<ExistingCategory>(
    `SELECT id, name, sort_order FROM cafe_restaurant_menu_categories
      WHERE profile_id = $1 ORDER BY sort_order, id`,
    [profileId],
  )).rows;
  const itemRows = (await q.query<ExistingItem>(
    `SELECT id, category_id, name, description, diet::text, allergens, course_role::text,
            badge, custom_badge, serves_people_min, serves_people_max, serving_note,
            image_object_path, available, sort_order
       FROM cafe_restaurant_menu_items WHERE profile_id = $1`,
    [profileId],
  )).rows;
  const variants = (await q.query<ExistingVariant>(
    `SELECT v.id, v.item_id, v.label, v.price_paise, v.sort_order,
            v.serves_people_min, v.serves_people_max, v.serving_note
       FROM cafe_restaurant_menu_variants v
       JOIN cafe_restaurant_menu_items i ON i.id = v.item_id
      WHERE i.profile_id = $1`,
    [profileId],
  )).rows;

  const categoryIndex = new Map<string, CategoryPlan>();
  const categories: CategoryPlan[] = [];
  for (const dish of dishes) {
    const key = nameKey(dish.category);
    if (!categoryIndex.has(key)) {
      const matches = categoriesRows.filter((category) => nameKey(category.name) === key);
      if (matches.length > 1) {
        problems.push(`More than one existing category matches "${dish.category}". Rename the duplicate category before importing.`);
      }
      const planned = { name: dish.category.trim(), index: categories.length, existingId: matches[0]?.id ?? null };
      categories.push(planned);
      categoryIndex.set(key, planned);
    }
  }

  const itemIndex = new Map<string, ExistingItem[]>();
  for (const item of itemRows) {
    const key = `${item.category_id}\u0000${nameKey(item.name)}`;
    itemIndex.set(key, [...(itemIndex.get(key) ?? []), item]);
  }
  const plannedItems: ItemPlan[] = [];
  const touchedIds = new Set<string>();
  for (const dish of dishes) {
    const category = categoryIndex.get(nameKey(dish.category))!;
    const sameCategory = category.existingId
      ? (itemIndex.get(`${category.existingId}\u0000${nameKey(dish.name)}`) ?? [])
      : [];
    if (sameCategory.length > 1) {
      problems.push(`More than one existing "${dish.name}" matches in "${dish.category}". Resolve the duplicate before importing.`);
    }
    const existing = sameCategory[0] ?? null;
    const key = existing?.id ?? `${nameKey(dish.category)}\u0000${nameKey(dish.name)}`;
    if (touchedIds.has(key)) {
      problems.push(`The spreadsheet contains more than one "${dish.name}" in "${dish.category}".`);
    }
    touchedIds.add(key);
    if (dish.variants.length < 1 || dish.variants.length > 12) {
      problems.push(`"${dish.name}" must have between 1 and 12 price options.`);
    }
    const validateRange = (min: number | undefined, max: number | undefined, label: string) => {
      if (min === undefined && max === undefined) return;
      if (
        min === undefined || max === undefined ||
        !Number.isInteger(min) || !Number.isInteger(max) ||
        min < 1 || max < min || max > 50
      ) problems.push(`"${dish.name}" has an invalid ${label}; enter both whole numbers from 1 to 50.`);
    };
    validateRange(dish.servesPeopleMin, dish.servesPeopleMax, "dish serving range");
    if (dish.servingNote && dish.servingNote.length > 240) {
      problems.push(`"${dish.name}" has a Serving Note longer than 240 characters.`);
    }
    if (dish.badge && dish.badge.length > 40) problems.push(`"${dish.name}" has a Badge longer than 40 characters.`);
    if (dish.customBadge && dish.customBadge.length > 40) problems.push(`"${dish.name}" has a Custom Badge longer than 40 characters.`);
    if ((dish.allergens?.length ?? 0) > 20 || dish.allergens?.some((allergen) => !allergen.trim() || allergen.length > 40)) {
      problems.push(`"${dish.name}" has invalid allergens; use at most 20 labels of 1 to 40 characters.`);
    }
    const variantKeys = new Set<string>();
    for (const variant of dish.variants) {
      const label = nameKey(variant.label);
      if (!label || variantKeys.has(label)) problems.push(`"${dish.name}" has a missing or duplicate variant name.`);
      variantKeys.add(label);
      if (!Number.isSafeInteger(variant.pricePaise) || variant.pricePaise < 1 || variant.pricePaise > SPREADSHEET_IMPORT_MAX_PRICE_PAISE) {
        problems.push(`"${dish.name}" has an invalid price.`);
      }
      validateRange(variant.servesPeopleMin, variant.servesPeopleMax, `serving range for ${variant.label}`);
      if (variant.servingNote && variant.servingNote.length > 240) {
        problems.push(`"${dish.name}" has a variant Serving Note longer than 240 characters.`);
      }
    }
    plannedItems.push({ dish, categoryId: category.existingId, existing });
  }

  const update = plannedItems.filter((item) => item.existing !== null);
  const add = plannedItems.filter((item) => item.existing === null);
  const removedIds = new Set(
    mode === "REPLACE" ? itemRows.filter((item) => !touchedIds.has(item.id)).map((item) => item.id) : [],
  );
  const remove = mode === "REPLACE" ? itemRows.filter((item) => removedIds.has(item.id)) : [];
  const keptCategoryIds = new Set(
    categories.map((category) => category.existingId).filter((id): id is string => !!id),
  );
  const categoriesToRemove = mode === "REPLACE"
    ? categoriesRows.filter((category) => !keptCategoryIds.has(category.id))
    : [];

  const chefSpecial = { itemLinksRemoved: 0, specialsRemoved: 0, affectedItemNames: [] as string[] };
  if (remove.length) {
    const links = (await q.query<{ special_id: string; item_id: string }>(
      `SELECT special_id, item_id FROM cafe_restaurant_chef_special_items WHERE profile_id = $1`,
      [profileId],
    )).rows;
    const bySpecial = new Map<string, string[]>();
    for (const link of links) {
      bySpecial.set(link.special_id, [...(bySpecial.get(link.special_id) ?? []), link.item_id]);
    }
    for (const itemIds of bySpecial.values()) {
      const removed = itemIds.filter((id) => removedIds.has(id));
      if (!removed.length) continue;
      chefSpecial.itemLinksRemoved += removed.length;
      if (removed.length === itemIds.length) chefSpecial.specialsRemoved += 1;
      for (const id of removed) chefSpecial.affectedItemNames.push(itemRows.find((item) => item.id === id)?.name ?? "");
    }
  }

  let variantsRemoved = 0;
  for (const item of update) {
    const existingLabels = variants
      .filter((variant) => variant.item_id === item.existing!.id)
      .map((variant) => nameKey(variant.label));
    const incoming = item.dish.variants.map((variant) => nameKey(variant.label));
    if (new Set(existingLabels).size !== existingLabels.length) {
      problems.push(`"${item.dish.name}" already has duplicate price options. Fix them before importing.`);
    }
    const resultingLabels = mode === "REPLACE" ? incoming : [...existingLabels, ...incoming];
    if (new Set(resultingLabels).size > 12) {
      problems.push(`"${item.dish.name}" would have more than 12 price options.`);
    }
    if (mode === "REPLACE") {
      variantsRemoved += variants.filter((variant) =>
        variant.item_id === item.existing!.id && !incoming.includes(nameKey(variant.label)),
      ).length;
    }
  }

  return {
    mode,
    fingerprint: await fingerprintMenu(q, profileId),
    categories,
    existingCategories: categoriesRows,
    existingItems: itemRows,
    add,
    update,
    remove,
    variantsRemoved,
    categoriesToRemove,
    chefSpecial,
    problems: [...new Set(problems)],
  };
}

export function spreadsheetPreviewDto(plan: SpreadsheetImportPlan) {
  return {
    mode: plan.mode,
    fingerprint: plan.fingerprint,
    canImport: plan.problems.length === 0,
    problems: plan.problems,
    counts: {
      added: plan.add.length,
      matchedUpdated: plan.update.length,
      removed: plan.remove.length,
        variantsRemoved: plan.variantsRemoved,
      categoriesAdded: plan.categories.filter((category) => !category.existingId).length,
      categoriesRemoved: plan.categoriesToRemove.length,
      excluded: 0,
    },
    addedNames: plan.add.map((item) => item.dish.name).slice(0, 200),
    updatedNames: plan.update.map((item) => item.dish.name).slice(0, 200),
    removedNames: plan.remove.map((item) => item.name).slice(0, 200),
    chefSpecialImpact: plan.chefSpecial,
    publishNote: "This changes your private draft only. It will not publish until you publish the menu separately.",
  };
}

const LOCKED_TABLES = [
  "cafe_restaurant_chef_special_items",
  "cafe_restaurant_chef_specials",
  "cafe_restaurant_menu_categories",
  "cafe_restaurant_menu_items",
  "cafe_restaurant_menu_variants",
];

export async function previewSpreadsheetImport(
  profileId: string,
  dishes: SpreadsheetDish[],
  mode: SpreadsheetImportMode,
  database: Queryable = pool,
) {
  return spreadsheetPreviewDto(await buildSpreadsheetImportPlan(database, profileId, dishes, mode));
}

async function refreshSpreadsheetServingFingerprints(
  client: Queryable,
  profileId: string,
  itemIds: string[],
) {
  if (!itemIds.length) return;
  const items = (await client.query<{
    id: string;
    categoryId: string;
    categoryName: string;
    name: string;
    description: string | null;
    diet: SpreadsheetDiet | null;
    allergens: string[] | null;
    portionLabel: string | null;
    available: boolean;
    servingVerifiedAt: Date | null;
  }>(
    `SELECT i.id, i.category_id AS "categoryId", c.name AS "categoryName",
            i.name, i.description, i.diet::text AS diet, i.allergens,
            i.portion_label AS "portionLabel", i.available,
            i.serving_verified_at AS "servingVerifiedAt"
       FROM cafe_restaurant_menu_items i
       JOIN cafe_restaurant_menu_categories c ON c.id = i.category_id
      WHERE i.profile_id = $1 AND i.id = ANY($2::text[])`,
    [profileId, itemIds],
  )).rows;
  const variants = (await client.query<{
    id: string;
    itemId: string;
    label: string;
    pricePaise: number;
    servingVerifiedAt: Date | null;
  }>(
    `SELECT id, item_id AS "itemId", label, price_paise AS "pricePaise",
            serving_verified_at AS "servingVerifiedAt"
       FROM cafe_restaurant_menu_variants
      WHERE item_id = ANY($1::text[])`,
    [itemIds],
  )).rows;
  for (const item of items) {
    const itemVariants = variants
      .filter((variant) => variant.itemId === item.id)
      .map((variant) => ({
        id: variant.id,
        label: variant.label,
        pricePaise: Number(variant.pricePaise),
      }));
    const fingerprintItem = {
      id: item.id,
      name: item.name,
      description: item.description,
      diet: item.diet,
      allergens: item.allergens ?? [],
      portionLabel: item.portionLabel,
      available: item.available,
      variants: itemVariants,
    };
    const category = { id: item.categoryId, name: item.categoryName };
    if (item.servingVerifiedAt) {
      await client.query(
        `UPDATE cafe_restaurant_menu_items
            SET serving_source_fingerprint = $1
          WHERE id = $2 AND profile_id = $3`,
        [itemSourceFingerprint(fingerprintItem, category, null), item.id, profileId],
      );
    }
    for (const variant of variants.filter((candidate) => candidate.itemId === item.id)) {
      if (!variant.servingVerifiedAt) continue;
      await client.query(
        `UPDATE cafe_restaurant_menu_variants
            SET serving_source_fingerprint = $1
          WHERE id = $2 AND item_id = $3`,
        [itemSourceFingerprint(fingerprintItem, category, {
          id: variant.id,
          label: variant.label,
          pricePaise: Number(variant.pricePaise),
        }), variant.id, item.id],
      );
    }
  }
}

export async function applySpreadsheetImport(
  profileId: string,
  dishes: SpreadsheetDish[],
  mode: SpreadsheetImportMode,
  fingerprint: string,
  confirmImport: boolean,
  confirmReplace: boolean,
  database: PoolLike = pool,
  managerUserId?: string,
) {
  if (!confirmImport) {
    throw new SpreadsheetMenuImportError(
      "CONFIRMATION_REQUIRED",
      "Confirm that you reviewed the spreadsheet preview before importing.",
      400,
    );
  }
  if (mode === "REPLACE" && !confirmReplace) {
    throw new SpreadsheetMenuImportError(
      "REPLACE_NOT_CONFIRMED",
      "Confirm that you want to replace the current draft menu.",
      400,
    );
  }
  const client = await database.connect();
  try {
    await client.query("BEGIN");
    await client.query("SET LOCAL lock_timeout = '10s'");
    await client.query(`LOCK TABLE ${LOCKED_TABLES.join(", ")} IN SHARE ROW EXCLUSIVE MODE`);
    const plan = await buildSpreadsheetImportPlan(client, profileId, dishes, mode);
    if (plan.fingerprint !== fingerprint) {
      throw new SpreadsheetMenuImportError(
        "MENU_CHANGED",
        "The draft menu changed since the preview. Review the preview again before importing.",
        409,
      );
    }
    if (plan.problems.length) {
      throw new SpreadsheetMenuImportError("IMPORT_BLOCKED", plan.problems[0], 422);
    }
    const dishOrder = new Map<string, number>();
    const touchedItemIds = new Set<string>();
    const nextOrderByCategory = new Map<string, number>();
    for (const dish of dishes) {
      const categoryKey = nameKey(dish.category);
      const order = nextOrderByCategory.get(categoryKey) ?? 0;
      dishOrder.set(categoryDishKey(dish), order);
      nextOrderByCategory.set(categoryKey, order + 1);
    }
    const categoryTargets = new Map<string, string>();
    const firstCategoryOrder = await client.query<{ n: number }>(
      `SELECT COALESCE(max(sort_order) + 1, 0) AS n
         FROM cafe_restaurant_menu_categories WHERE profile_id = $1`,
      [profileId],
    );
    let nextCategoryOrder = Number(firstCategoryOrder.rows[0]?.n ?? 0);
    for (const category of plan.categories) {
      if (category.existingId) {
        categoryTargets.set(nameKey(category.name), category.existingId);
        await client.query(
          `UPDATE cafe_restaurant_menu_categories
              SET name = $2, sort_order = $3, updated_at = now()
            WHERE id = $1 AND profile_id = $4`,
          [category.existingId, category.name, category.index, profileId],
        );
      } else {
        const created = await client.query<{ id: string }>(
          `INSERT INTO cafe_restaurant_menu_categories (profile_id, name, sort_order)
           VALUES ($1, $2, $3) RETURNING id`,
          [profileId, category.name, mode === "REPLACE" ? category.index : nextCategoryOrder++],
        );
        categoryTargets.set(nameKey(category.name), created.rows[0].id);
      }
    }
    if (mode === "MERGE") {
      const importedCategoryIds = new Set(
        plan.categories.map((category) => category.existingId).filter((id): id is string => !!id),
      );
      const untouchedCategories = plan.existingCategories
        .filter((category) => !importedCategoryIds.has(category.id))
        .sort((a, b) => a.sort_order - b.sort_order || a.id.localeCompare(b.id));
      for (const [index, category] of untouchedCategories.entries()) {
        await client.query(
          `UPDATE cafe_restaurant_menu_categories SET sort_order = $3, updated_at = now()
            WHERE id = $1 AND profile_id = $2`,
          [category.id, profileId, plan.categories.length + index],
        );
      }
    }

    for (const item of plan.update) {
      const existing = item.existing!;
      const categoryId = categoryTargets.get(nameKey(item.dish.category));
      const sortOrder = dishOrder.get(categoryDishKey(item.dish));
      if (!categoryId || sortOrder === undefined) {
        throw new Error("The spreadsheet dish order could not be resolved.");
      }
      touchedItemIds.add(existing.id);
      const hasServingValues =
        item.dish.servesPeopleMin !== undefined ||
        item.dish.servesPeopleMax !== undefined ||
        item.dish.servingNote !== undefined;
      await client.query(
        `UPDATE cafe_restaurant_menu_items
            SET description = COALESCE($3, description),
                diet = COALESCE($4::cafe_menu_diet, diet),
                diet_verified_by_user_id = CASE
                  WHEN $4::cafe_menu_diet IS NOT NULL THEN COALESCE($16, diet_verified_by_user_id)
                  ELSE diet_verified_by_user_id END,
                diet_verified_at = CASE
                  WHEN $4::cafe_menu_diet IS NOT NULL THEN now()
                  ELSE diet_verified_at END,
                course_role = COALESCE($5::cafe_menu_course, course_role),
                course_role_verified_by_user_id = CASE
                  WHEN $5::cafe_menu_course IS NOT NULL THEN COALESCE($16, course_role_verified_by_user_id)
                  ELSE course_role_verified_by_user_id END,
                course_role_verified_at = CASE
                  WHEN $5::cafe_menu_course IS NOT NULL THEN now()
                  ELSE course_role_verified_at END,
                allergens = COALESCE($6::text[], allergens),
                badge = COALESCE($7, badge),
                custom_badge = COALESCE($8, custom_badge),
                serves_people_min = COALESCE($9, serves_people_min),
                serves_people_max = COALESCE($10, serves_people_max),
                serving_note = COALESCE($11, serving_note),
                serving_source_fingerprint = CASE WHEN $15 THEN NULL ELSE serving_source_fingerprint END,
                serving_verified_by_user_id = CASE
                  WHEN $15 THEN COALESCE($16, serving_verified_by_user_id)
                  ELSE serving_verified_by_user_id END,
                serving_verified_at = CASE
                  WHEN $15 THEN now() ELSE serving_verified_at END,
                available = COALESCE($12, available),
                category_id = $13, sort_order = $14, updated_at = now()
          WHERE id = $1 AND profile_id = $2`,
        [
          existing.id, profileId, item.dish.description, item.dish.diet,
          item.dish.courseRole ?? null, item.dish.allergens ?? null,
          item.dish.badge ?? null, item.dish.customBadge ?? null,
          item.dish.servesPeopleMin ?? null, item.dish.servesPeopleMax ?? null,
          item.dish.servingNote ?? null, item.dish.available ?? null,
          categoryId, sortOrder, hasServingValues, managerUserId ?? null,
        ],
      );
      const current = (await client.query<ExistingVariant>(
        `SELECT id, item_id, label, price_paise, sort_order,
                serves_people_min, serves_people_max, serving_note
           FROM cafe_restaurant_menu_variants WHERE item_id = $1`,
        [existing.id],
      )).rows;
      let sort = current.reduce((max, variant) => Math.max(max, variant.sort_order + 1), 0);
      for (const [incomingOrder, incoming] of item.dish.variants.entries()) {
        const matched = current.find((variant) => nameKey(variant.label) === nameKey(incoming.label));
        if (matched) {
          const hasVariantServing =
            incoming.servesPeopleMin !== undefined ||
            incoming.servesPeopleMax !== undefined ||
            incoming.servingNote !== undefined;
          if (mode === "REPLACE") {
            await client.query(
              `UPDATE cafe_restaurant_menu_variants
                  SET price_paise = $2, sort_order = $3,
                      serves_people_min = COALESCE($4, serves_people_min),
                      serves_people_max = COALESCE($5, serves_people_max),
                      serving_note = COALESCE($6, serving_note),
                      serving_source_fingerprint = CASE WHEN $8 THEN NULL ELSE serving_source_fingerprint END,
                      serving_verified_by_user_id = CASE
                        WHEN $8 THEN COALESCE($7, serving_verified_by_user_id)
                        ELSE serving_verified_by_user_id END,
                      serving_verified_at = CASE
                        WHEN $8 THEN now() ELSE serving_verified_at END,
                      updated_at = now()
                WHERE id = $1`,
              [
                matched.id, incoming.pricePaise, incomingOrder,
                incoming.servesPeopleMin ?? null, incoming.servesPeopleMax ?? null,
                incoming.servingNote ?? null, managerUserId ?? null, hasVariantServing,
              ],
            );
          } else {
            await client.query(
              `UPDATE cafe_restaurant_menu_variants
                  SET price_paise = $2,
                      serves_people_min = COALESCE($3, serves_people_min),
                      serves_people_max = COALESCE($4, serves_people_max),
                      serving_note = COALESCE($5, serving_note),
                      serving_source_fingerprint = CASE WHEN $7 THEN NULL ELSE serving_source_fingerprint END,
                      serving_verified_by_user_id = CASE
                        WHEN $7 THEN COALESCE($6, serving_verified_by_user_id)
                        ELSE serving_verified_by_user_id END,
                      serving_verified_at = CASE
                        WHEN $7 THEN now() ELSE serving_verified_at END,
                      updated_at = now()
                WHERE id = $1`,
              [
                matched.id, incoming.pricePaise, incoming.servesPeopleMin ?? null,
                incoming.servesPeopleMax ?? null, incoming.servingNote ?? null,
                managerUserId ?? null, hasVariantServing,
              ],
            );
          }
        } else {
          const newVariantSort = mode === "REPLACE" ? incomingOrder : sort++;
          await client.query(
            `INSERT INTO cafe_restaurant_menu_variants
                 (item_id, label, price_paise, sort_order, serves_people_min, serves_people_max,
                  serving_note, serving_verified_by_user_id, serving_verified_at)
               VALUES ($1, $2, $3, $4, $5, $6, $7,
                       CASE WHEN $9 THEN $8 ELSE NULL END,
                       CASE WHEN $9 THEN now() ELSE NULL END)`,
            [
              existing.id, incoming.label.trim(), incoming.pricePaise, newVariantSort,
              incoming.servesPeopleMin ?? null, incoming.servesPeopleMax ?? null,
                incoming.servingNote ?? null, managerUserId ?? null,
                incoming.servesPeopleMin !== undefined ||
                  incoming.servesPeopleMax !== undefined ||
                  incoming.servingNote !== undefined,
            ],
          );
        }
      }
      if (mode === "REPLACE") {
        const kept = new Set(item.dish.variants.map((variant) => nameKey(variant.label)));
        const removedVariantIds = current
          .filter((variant) => !kept.has(nameKey(variant.label)))
          .map((variant) => variant.id);
        if (removedVariantIds.length) {
          await client.query(
            `DELETE FROM cafe_restaurant_menu_variants WHERE item_id = $1 AND id = ANY($2::text[])`,
            [existing.id, removedVariantIds],
          );
        }
      }
    }

    for (const item of plan.add) {
      const categoryId = categoryTargets.get(nameKey(item.dish.category));
      if (!categoryId) throw new Error("The spreadsheet category could not be resolved.");
      const sort = dishOrder.get(categoryDishKey(item.dish));
      if (sort === undefined) throw new Error("The spreadsheet dish order could not be resolved.");
      const inserted = await client.query<{ id: string }>(
        `INSERT INTO cafe_restaurant_menu_items
           (profile_id, category_id, name, description, diet, course_role, allergens,
            badge, custom_badge, serves_people_min, serves_people_max, serving_note,
             available, sort_order, diet_verified_by_user_id, diet_verified_at,
             course_role_verified_by_user_id, course_role_verified_at,
             serving_verified_by_user_id, serving_verified_at)
         VALUES ($1, $2, $3, $4, $5::cafe_menu_diet, $6::cafe_menu_course, $7::text[],
                  $8, $9, $10, $11, $12, COALESCE($13, true), $14,
                  CASE WHEN $5::cafe_menu_diet IS NOT NULL THEN $15 ELSE NULL END,
                  CASE WHEN $5::cafe_menu_diet IS NOT NULL THEN now() ELSE NULL END,
                  CASE WHEN $6::cafe_menu_course IS NOT NULL THEN $15 ELSE NULL END,
                  CASE WHEN $6::cafe_menu_course IS NOT NULL THEN now() ELSE NULL END,
                   CASE WHEN ($10::integer IS NOT NULL OR $11::integer IS NOT NULL OR $12::text IS NOT NULL) THEN $15 ELSE NULL END,
                   CASE WHEN ($10::integer IS NOT NULL OR $11::integer IS NOT NULL OR $12::text IS NOT NULL) THEN now() ELSE NULL END)
         RETURNING id`,
        [
          profileId, categoryId, item.dish.name.trim(), item.dish.description,
          item.dish.diet, item.dish.courseRole ?? null, item.dish.allergens ?? [],
          item.dish.badge ?? null, item.dish.customBadge ?? null,
          item.dish.servesPeopleMin ?? null, item.dish.servesPeopleMax ?? null,
          item.dish.servingNote ?? null, item.dish.available ?? null, sort,
          managerUserId ?? null,
        ],
      );
      touchedItemIds.add(inserted.rows[0].id);
      for (const [sortOrder, variant] of item.dish.variants.entries()) {
        await client.query(
          `INSERT INTO cafe_restaurant_menu_variants
             (item_id, label, price_paise, sort_order, serves_people_min, serves_people_max,
              serving_note, serving_verified_by_user_id, serving_verified_at)
           VALUES ($1, $2, $3, $4, $5, $6, $7,
                   CASE WHEN ($5::integer IS NOT NULL OR $6::integer IS NOT NULL OR $7::text IS NOT NULL) THEN $8 ELSE NULL END,
                   CASE WHEN ($5::integer IS NOT NULL OR $6::integer IS NOT NULL OR $7::text IS NOT NULL) THEN now() ELSE NULL END)`,
          [
            inserted.rows[0].id, variant.label.trim(), variant.pricePaise, sortOrder,
            variant.servesPeopleMin ?? null, variant.servesPeopleMax ?? null,
            variant.servingNote ?? null, managerUserId ?? null,
          ],
        );
      }
    }

    if (mode === "MERGE") {
      const importedItemIds = new Set(
        plan.update.map((item) => item.existing!.id),
      );
      for (const category of plan.categories) {
        if (!category.existingId) continue;
        const importedDishCount = dishes.filter(
          (dish) => nameKey(dish.category) === nameKey(category.name),
        ).length;
        const untouchedItems = plan.existingItems
          .filter((item) => item.category_id === category.existingId && !importedItemIds.has(item.id))
          .sort((a, b) => a.sort_order - b.sort_order || a.id.localeCompare(b.id));
        for (const [index, item] of untouchedItems.entries()) {
          await client.query(
            `UPDATE cafe_restaurant_menu_items SET sort_order = $3, updated_at = now()
              WHERE id = $1 AND profile_id = $2`,
            [item.id, profileId, importedDishCount + index],
          );
        }
      }
    }

    if (mode === "REPLACE" && plan.remove.length) {
      const removeIds = plan.remove.map((item) => item.id);
      const links = (await client.query<{ special_id: string; item_id: string }>(
        `SELECT special_id, item_id FROM cafe_restaurant_chef_special_items WHERE profile_id = $1`,
        [profileId],
      )).rows;
      const grouped = new Map<string, string[]>();
      for (const link of links) grouped.set(link.special_id, [...(grouped.get(link.special_id) ?? []), link.item_id]);
      for (const [specialId, itemIds] of grouped) {
        const remaining = itemIds.filter((id) => !removeIds.includes(id));
        if (!remaining.length) {
          await client.query(
            `DELETE FROM cafe_restaurant_chef_specials WHERE id = $1 AND profile_id = $2`,
            [specialId, profileId],
          );
        } else if (remaining.length !== itemIds.length) {
          await client.query(
            `DELETE FROM cafe_restaurant_chef_special_items WHERE special_id = $1 AND item_id = ANY($2::text[])`,
            [specialId, removeIds],
          );
        }
      }
      await client.query(
        `DELETE FROM cafe_restaurant_menu_items WHERE profile_id = $1 AND id = ANY($2::text[])`,
        [profileId, removeIds],
      );
      if (plan.categoriesToRemove.length) {
        await client.query(
          `DELETE FROM cafe_restaurant_menu_categories c
            WHERE c.profile_id = $1 AND c.id = ANY($2::text[])
              AND NOT EXISTS (SELECT 1 FROM cafe_restaurant_menu_items i WHERE i.category_id = c.id)`,
          [profileId, plan.categoriesToRemove.map((category) => category.id)],
        );
      }
    }

    if (mode === "REPLACE") {
      for (const category of plan.categories) {
        const target = categoryTargets.get(nameKey(category.name));
        if (target) {
          await client.query(
            `UPDATE cafe_restaurant_menu_categories SET sort_order = $2, updated_at = now()
              WHERE id = $1 AND profile_id = $3`,
            [target, category.index, profileId],
          );
        }
      }
      const dishOrderByCategory = new Map<string, number>();
      for (const dish of dishes) {
        const categoryId = categoryTargets.get(nameKey(dish.category));
        if (!categoryId) continue;
        const order = dishOrderByCategory.get(categoryId) ?? 0;
        dishOrderByCategory.set(categoryId, order + 1);
        await client.query(
          `UPDATE cafe_restaurant_menu_items
              SET sort_order = $3, updated_at = now()
            WHERE profile_id = $1 AND category_id = $2 AND lower(name) = lower($4)`,
          [profileId, categoryId, order, dish.name],
        );
      }
    }

    await refreshSpreadsheetServingFingerprints(client, profileId, [...touchedItemIds]);
    await client.query("COMMIT");
    return {
      added: plan.add.length,
      matchedUpdated: plan.update.length,
      removed: plan.remove.length,
      categoriesAdded: plan.categories.filter((category) => !category.existingId).length,
      categoriesRemoved: plan.categoriesToRemove.length,
      chefSpecialItemLinksRemoved: plan.chefSpecial.itemLinksRemoved,
      chefSpecialsRemoved: plan.chefSpecial.specialsRemoved,
    };
  } catch (error) {
    await client.query("ROLLBACK").catch(() => undefined);
    throw error;
  } finally {
    client.release();
  }
}

export function spreadsheetMimeForFormat(format: string): string | null {
  if (format === "xlsx") return XLSX_MIME;
  if (format === "csv") return "text/csv";
  return null;
}
