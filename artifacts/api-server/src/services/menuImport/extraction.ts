import type { CafeMenuImportEvidence, CafeMenuImportVariant } from "@workspace/db";
import type { TextLine } from "./documentTools";
import {
  DIETS,
  IMPORT_LIMITS,
  normalizeName,
  resolveVariants,
} from "./itemRules";

export class ExtractionValidationError extends Error {
  constructor(
    readonly code: "INVALID_JSON" | "SCHEMA_MISMATCH" | "MISSING_PAGES" | "SUSPECT_OUTPUT",
    message: string,
  ) {
    super(message);
    this.name = "ExtractionValidationError";
  }
}

export type RawItem = {
  name: string;
  description: string | null;
  diet: string | null;
  allergens: string[];
  servingSize: string | null;
  variants: Array<{ label: string; priceText: string | null }>;
  sourceText: string;
};
export type RawCategory = { name: string; items: RawItem[] };
export type RawPage = {
  pageNumber: number;
  categories: RawCategory[];
  issues: string[];
};

function asString(value: unknown, field: string): string {
  if (typeof value !== "string") {
    throw new ExtractionValidationError("SCHEMA_MISMATCH", `${field} must be text.`);
  }
  return value;
}
function asNullableString(value: unknown, field: string): string | null {
  if (value === null || value === undefined) return null;
  return asString(value, field);
}

/** Strict structural validation of the model's JSON. */
export function parseExtractionResponse(content: string): RawPage[] {
  let json: unknown;
  try {
    json = JSON.parse(content);
  } catch {
    throw new ExtractionValidationError("INVALID_JSON", "The AI reply was not valid JSON.");
  }
  const root = json as { pages?: unknown };
  if (!root || typeof root !== "object" || !Array.isArray(root.pages)) {
    throw new ExtractionValidationError("SCHEMA_MISMATCH", "The AI reply had no pages list.");
  }
  return root.pages.map((rawPage, pi) => {
    const page = rawPage as Record<string, unknown>;
    if (!page || typeof page !== "object" || !Number.isInteger(page.pageNumber)) {
      throw new ExtractionValidationError("SCHEMA_MISMATCH", `pages[${pi}] has no page number.`);
    }
    if (!Array.isArray(page.categories) || !Array.isArray(page.issues)) {
      throw new ExtractionValidationError("SCHEMA_MISMATCH", `pages[${pi}] is incomplete.`);
    }
    const categories: RawCategory[] = page.categories.map((rawCat, ci) => {
      const cat = rawCat as Record<string, unknown>;
      if (!cat || typeof cat !== "object" || !Array.isArray(cat.items)) {
        throw new ExtractionValidationError("SCHEMA_MISMATCH", `category ${ci} is incomplete.`);
      }
      return {
        name: asString(cat.name, "category name"),
        items: cat.items.map((rawItem) => {
          const item = rawItem as Record<string, unknown>;
          if (!item || typeof item !== "object" || !Array.isArray(item.variants)) {
            throw new ExtractionValidationError("SCHEMA_MISMATCH", "A dish is incomplete.");
          }
          const allergens = Array.isArray(item.allergens) ? item.allergens : [];
          return {
            name: asString(item.name, "dish name"),
            description: asNullableString(item.description, "description"),
            diet: asNullableString(item.diet, "diet"),
            allergens: allergens.filter((a): a is string => typeof a === "string"),
            servingSize: asNullableString(item.servingSize, "serving size"),
            sourceText: typeof item.sourceText === "string" ? item.sourceText : "",
            variants: item.variants.map((rawVariant) => {
              const variant = rawVariant as Record<string, unknown>;
              return {
                label: asString(variant?.label ?? "", "variant label"),
                priceText: asNullableString(variant?.priceText, "price"),
              };
            }),
          };
        }),
      };
    });
    return {
      pageNumber: page.pageNumber as number,
      categories,
      issues: page.issues.filter((i): i is string => typeof i === "string"),
    };
  });
}

export function assertRequestedPagesPresent(
  pages: RawPage[],
  requested: number[],
): void {
  const have = new Set(pages.map((p) => p.pageNumber));
  const missing = requested.filter((n) => !have.has(n));
  if (missing.length) {
    throw new ExtractionValidationError(
      "MISSING_PAGES",
      `The AI reply skipped page(s) ${missing.join(", ")}.`,
    );
  }
}

export type StagedItemDraft = {
  categoryName: string;
  name: string;
  description: string | null;
  diet: string | null;
  allergens: string[];
  servingSize: string | null;
  variants: CafeMenuImportVariant[];
  rawPriceText: string | null;
  evidence: CafeMenuImportEvidence | null;
  warnings: string[];
};

function squash(value: string): string {
  return value.normalize("NFKC").toLowerCase().replace(/[\s\u00a0]+/g, " ").trim();
}

function digitTokens(text: string): Set<string> {
  const tokens = new Set<string>();
  const ascii = text.replace(/[\u0966-\u096F\u0B66-\u0B6F]/g, (c) => {
    const code = c.charCodeAt(0);
    return String(code >= 0x0b66 ? code - 0x0b66 : code - 0x0966);
  });
  for (const match of ascii.matchAll(/\d[\d,]*(?:\.\d+)?/g)) {
    const raw = match[0].replace(/,/g, "");
    tokens.add(raw);
    tokens.add(raw.replace(/\.0+$/, ""));
  }
  return tokens;
}

function priceTokenInText(priceText: string | null, tokens: Set<string>): boolean {
  if (!priceText) return true;
  const found = [...digitTokens(priceText)];
  if (found.length === 0) return true; // nothing numeric to ground
  return found.some((t) => tokens.has(t));
}

function findEvidence(
  item: RawItem,
  lines: TextLine[],
): CafeMenuImportEvidence | null {
  const target = squash(item.sourceText || item.name);
  const nameKey = normalizeName(item.name);
  const hits = lines.filter((line) => {
    const key = squash(line.text);
    return (
      (target && (target.includes(key) || key.includes(target))) ||
      (nameKey && normalizeName(line.text).includes(nameKey))
    );
  });
  if (!hits.length) return null;
  const x0 = Math.min(...hits.map((l) => l.box.x));
  const y0 = Math.min(...hits.map((l) => l.box.y));
  const x1 = Math.max(...hits.map((l) => l.box.x + l.box.w));
  const y1 = Math.max(...hits.map((l) => l.box.y + l.box.h));
  return {
    text: item.sourceText || hits.map((l) => l.text).join(" "),
    box: { x: x0, y: y0, w: x1 - x0, h: y1 - y0 },
  };
}

function clip(value: string | null, max: number): string | null {
  if (value === null) return null;
  const trimmed = value.trim();
  if (!trimmed) return null;
  return trimmed.length > max ? trimmed.slice(0, max) : trimmed;
}

/**
 * Turns one validated model page into staged item drafts. `pageText` is only
 * available on the text route; it is used to ground evidence and prices in the
 * actual page so a hallucinated dish or price is flagged rather than trusted.
 */
export function normalizePage(
  page: RawPage,
  pageText: { text: string; lines: TextLine[] } | null,
  carriedCategory: string | null,
  lowQuality = false,
): StagedItemDraft[] {
  const drafts: StagedItemDraft[] = [];
  const pageWarnings: string[] = [];
  if (page.issues.includes("PARTIAL")) pageWarnings.push("PAGE_PARTIAL");
  if (page.issues.includes("HANDWRITTEN")) pageWarnings.push("PAGE_HANDWRITTEN");
  if (lowQuality || page.issues.includes("UNREADABLE")) pageWarnings.push("PAGE_LOW_QUALITY");
  const squashedPage = pageText ? squash(pageText.text) : "";
  const tokens = pageText ? digitTokens(pageText.text) : new Set<string>();

  for (const category of page.categories) {
    const categoryName =
      clip(category.name, IMPORT_LIMITS.categoryName) ?? carriedCategory ?? "Menu";
    for (const raw of category.items) {
      const name = raw.name.trim().slice(0, 400);
      const resolved = resolveVariants(
        raw.variants.length ? raw.variants : [{ label: "Regular", priceText: null }],
      );
      const warnings = [...resolved.warnings, ...pageWarnings];
      let evidence: CafeMenuImportEvidence | null = null;
      if (pageText) {
        const grounded =
          raw.sourceText && squashedPage.includes(squash(raw.sourceText));
        evidence = findEvidence(raw, pageText.lines);
        if (!grounded && !evidence) warnings.push("EVIDENCE_NOT_FOUND");
        if (raw.variants.some((v) => !priceTokenInText(v.priceText, tokens))) {
          warnings.push("PRICE_NOT_IN_SOURCE");
        }
      } else if (raw.sourceText) {
        evidence = { text: raw.sourceText.slice(0, 500), box: null };
      }
      const diet = raw.diet && (DIETS as readonly string[]).includes(raw.diet) ? raw.diet : null;
      drafts.push({
        categoryName,
        name,
        description: clip(raw.description, 4000),
        diet,
        allergens: [
          ...new Set(raw.allergens.map((a) => a.trim()).filter(Boolean)),
        ],
        servingSize: clip(raw.servingSize, 400),
        variants: resolved.variants,
        rawPriceText:
          raw.variants
            .map((v) => v.priceText)
            .filter((t): t is string => Boolean(t))
            .join(" | ") || null,
        evidence,
        warnings: [...new Set(warnings)],
      });
    }
  }
  // A photo page where one dish has no price while the others do is the
  // signature of prices sliding by one row. We cannot tell which rows moved,
  // so every dish on the page must be checked by the manager.
  if (!pageText) {
    const priced = drafts.filter((d) => d.variants.some((v) => v.pricePaise !== null)).length;
    const missing = drafts.filter((d) => d.warnings.includes("PRICE_MISSING")).length;
    if (missing > 0 && priced >= 2) {
      for (const d of drafts) {
        if (!d.warnings.includes("PRICE_ROWS_MISALIGNED")) d.warnings.push("PRICE_ROWS_MISALIGNED");
      }
    }
  }
  return drafts;
}

/**
 * Detects output that is structurally valid but implausible so the page can be
 * escalated to the stronger model instead of silently trusted.
 */
export function assertPlausible(
  page: RawPage,
  pageText: { text: string } | null,
): void {
  const itemCount = page.categories.reduce((n, c) => n + c.items.length, 0);
  if (
    pageText &&
    itemCount === 0 &&
    pageText.text.replace(/\s/g, "").length > 400 &&
    !page.issues.includes("NO_MENU_CONTENT")
  ) {
    throw new ExtractionValidationError(
      "SUSPECT_OUTPUT",
      `Page ${page.pageNumber} has substantial text but no dishes were found.`,
    );
  }
  if (pageText && itemCount > 0) {
    const tokens = digitTokens(pageText.text);
    const items = page.categories.flatMap((c) => c.items);
    const ungrounded = items.filter((i) =>
      i.variants.some((v) => !priceTokenInText(v.priceText, tokens)),
    ).length;
    if (ungrounded / items.length > 0.3) {
      throw new ExtractionValidationError(
        "SUSPECT_OUTPUT",
        `Page ${page.pageNumber} has many prices that are not on the page.`,
      );
    }
  }
}
