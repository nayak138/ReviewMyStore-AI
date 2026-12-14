import type { CafeMenuImportVariant } from "@workspace/db";
import { parseInrPrice, priceWarningCode } from "./priceParser";

export const IMPORT_LIMITS = {
  categoryName: 80,
  itemName: 120,
  description: 500,
  servingSize: 60,
  allergens: 20,
  allergen: 40,
  variantLabel: 80,
  variants: 12,
} as const;

export const DIETS = ["VEG", "NON_VEG", "VEGAN", "EGGETARIAN"] as const;
export type Diet = (typeof DIETS)[number];

/** Warning codes that stop an item from being imported until fixed/excluded. */
export const BLOCKING_WARNINGS = new Set([
  "NAME_MISSING",
  "NAME_TOO_LONG",
  "PRICE_MISSING",
  "PRICE_UNCLEAR",
  "PRICE_AMBIGUOUS",
  "PRICE_UNSUPPORTED_CURRENCY",
  "PRICE_NOT_IN_SOURCE",
  "PRICE_REVIEW_REQUIRED",
  "VARIANT_LABEL_MISSING",
  "VARIANT_LABEL_DUPLICATE",
  "TOO_MANY_VARIANTS",
  "DECISION_NEEDED",
  "FIELD_TOO_LONG",
  "PAGE_LOW_QUALITY",
  "PRICE_ROWS_MISALIGNED",
  "PRICE_REVIEW_REQUIRED",
  "PRICE_REVIEWED",
]);

/** Page-level warnings that survive staging and every later recomputation of an item's warnings. */
export const PRESERVED_PAGE_WARNINGS = [
  "EVIDENCE_NOT_FOUND",
  "PAGE_PARTIAL",
  "PAGE_HANDWRITTEN",
  "PRICE_NOT_IN_SOURCE",
  "PAGE_LOW_QUALITY",
  "PRICE_ROWS_MISALIGNED",
] as const;

export function isBlocking(warnings: string[]): boolean {
  return warnings.some((w) => BLOCKING_WARNINGS.has(w));
}

export function normalizeName(value: string): string {
  return value
    .normalize("NFKC")
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s]/gu, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function levenshtein(a: string, b: string): number {
  if (a === b) return 0;
  if (!a.length) return b.length;
  if (!b.length) return a.length;
  let prev = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const cur = [i];
    for (let j = 1; j <= b.length; j++) {
      cur[j] = Math.min(
        prev[j] + 1,
        cur[j - 1] + 1,
        prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1),
      );
    }
    prev = cur;
  }
  return prev[b.length];
}

/** 0..1 similarity between two dish names (1 = identical after normalising). */
export function nameSimilarity(a: string, b: string): number {
  const x = normalizeName(a);
  const y = normalizeName(b);
  if (!x || !y) return 0;
  if (x === y) return 1;
  const ratio = 1 - levenshtein(x, y) / Math.max(x.length, y.length);
  const tx = new Set(x.split(" "));
  const ty = new Set(y.split(" "));
  const inter = [...tx].filter((t) => ty.has(t)).length;
  const jaccard = inter / (tx.size + ty.size - inter);
  return Math.max(ratio, jaccard);
}

export const DUPLICATE_THRESHOLD = 0.85;

export type ItemValues = {
  name: string;
  description: string | null;
  diet: string | null;
  allergens: string[];
  servingSize: string | null;
  variants: CafeMenuImportVariant[];
};

/** Resolves variant prices through the deterministic parser. */
export function resolveVariants(
  variants: Array<{ label: string; priceText: string | null }>,
): { variants: CafeMenuImportVariant[]; warnings: string[] } {
  const warnings: string[] = [];
  const out: CafeMenuImportVariant[] = variants.map((v) => {
    const parsed = parseInrPrice(v.priceText);
    if (!parsed.ok) warnings.push(priceWarningCode(parsed.reason));
    return {
      label: v.label.trim(),
      priceText: v.priceText?.trim() || null,
      pricePaise: parsed.ok ? parsed.pricePaise : null,
    };
  });
  return { variants: out, warnings };
}

/**
 * Recomputes plain-word warnings from the item's current values. Called on
 * extraction and again on every manager edit, so the server is the single
 * source of truth for what blocks an import.
 */
export function computeItemWarnings(
  values: ItemValues,
  context: {
    unresolvedCandidates: boolean;
    extra?: string[];
  },
): string[] {
  const warnings = new Set<string>(context.extra ?? []);
  if (!values.name.trim()) warnings.add("NAME_MISSING");
  if (values.name.trim().length > IMPORT_LIMITS.itemName) warnings.add("NAME_TOO_LONG");
  if ((values.description ?? "").length > IMPORT_LIMITS.description) warnings.add("FIELD_TOO_LONG");
  if ((values.servingSize ?? "").length > IMPORT_LIMITS.servingSize) warnings.add("FIELD_TOO_LONG");
  if (
    values.allergens.length > IMPORT_LIMITS.allergens ||
    values.allergens.some((a) => a.length > IMPORT_LIMITS.allergen)
  ) {
    warnings.add("FIELD_TOO_LONG");
  }
  if (values.variants.length === 0) warnings.add("PRICE_MISSING");
  if (values.variants.length > IMPORT_LIMITS.variants) warnings.add("TOO_MANY_VARIANTS");
  const labels = new Set<string>();
  for (const variant of values.variants) {
    if (!variant.label.trim()) warnings.add("VARIANT_LABEL_MISSING");
    if (variant.label.length > IMPORT_LIMITS.variantLabel) warnings.add("FIELD_TOO_LONG");
    const key = variant.label.trim().toLowerCase();
    if (labels.has(key)) warnings.add("VARIANT_LABEL_DUPLICATE");
    labels.add(key);
    if (variant.pricePaise === null || variant.pricePaise === undefined) {
      const parsed = parseInrPrice(variant.priceText);
      warnings.add(parsed.ok ? "PRICE_UNCLEAR" : priceWarningCode(parsed.reason));
    } else if (!Number.isInteger(variant.pricePaise) || variant.pricePaise < 1 || variant.pricePaise > 100_000_000) {
      warnings.add("PRICE_UNCLEAR");
    }
  }
  if (context.unresolvedCandidates) warnings.add("DECISION_NEEDED");
  // Edits that fix a price clear stale source-grounding warnings.
  return [...warnings];
}

export const WARNING_LABELS: Record<string, string> = {
  NAME_MISSING: "Dish name missing",
  NAME_TOO_LONG: "Dish name too long",
  PRICE_MISSING: "Price missing",
  PRICE_UNCLEAR: "Price unclear",
  PRICE_AMBIGUOUS: "Price ambiguous",
  PRICE_UNSUPPORTED_CURRENCY: "Price not in rupees",
  PRICE_NOT_IN_SOURCE: "Price not found on the page",
  PRICE_REVIEW_REQUIRED: "Check this price and its source line",
  PRICE_REVIEWED: "Price checked by manager",
  VARIANT_LABEL_MISSING: "Price option needs a label",
  VARIANT_LABEL_DUPLICATE: "Duplicate price option",
  TOO_MANY_VARIANTS: "Too many price options",
  DECISION_NEEDED: "Possible duplicate: choose what to do",
  FIELD_TOO_LONG: "A field is too long",
  EVIDENCE_NOT_FOUND: "Could not match this to the page text",
  PAGE_LOW_QUALITY: "Photo is blurry: check the price against your menu",
  PRICE_ROWS_MISALIGNED: "A price on this page was missing, so prices may be matched to the wrong dishes: check each one",
  PAGE_PARTIAL: "Page looks cut off",
  PAGE_HANDWRITTEN: "Handwriting: check carefully",
};
