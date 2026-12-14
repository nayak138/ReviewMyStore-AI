import type { CafeMenuImportReviewCategory, CafeMenuImportReviewItem } from "@workspace/api-client-react";

export type ReviewFilter = "ALL" | "NEEDS_REVIEW" | "TO_CONFIRM" | "CONFIRMED" | "DUPLICATES" | "EXCLUDED";
export type ReviewEntry = { item: CafeMenuImportReviewItem; category: CafeMenuImportReviewCategory };

export const FILTERS: Array<{ value: ReviewFilter; label: string }> = [
  { value: "ALL", label: "All items" },
  { value: "NEEDS_REVIEW", label: "Needs review" },
  { value: "TO_CONFIRM", label: "Ready to confirm" },
  { value: "CONFIRMED", label: "Confirmed" },
  { value: "DUPLICATES", label: "Duplicates" },
  { value: "EXCLUDED", label: "Excluded" },
];

export const isExcluded = ({ item, category }: ReviewEntry) => category.excluded || item.reviewStatus === "EXCLUDED";
/** Flagged dishes: something must be fixed or decided before the dish can be confirmed. */
export const needsReview = (entry: ReviewEntry) => !isExcluded(entry) && entry.item.blocked;
export const isConfirmed = (entry: ReviewEntry) => !isExcluded(entry) && entry.item.reviewStatus === "CONFIRMED";
export const isReadyToConfirm = (entry: ReviewEntry) =>
  !isExcluded(entry) && !entry.item.blocked && entry.item.reviewStatus !== "CONFIRMED";
export const isDuplicate = (entry: ReviewEntry) => (entry.item.candidates ?? []).length > 0;

const TESTS: Record<ReviewFilter, (entry: ReviewEntry) => boolean> = {
  ALL: () => true,
  NEEDS_REVIEW: needsReview,
  TO_CONFIRM: isReadyToConfirm,
  CONFIRMED: isConfirmed,
  DUPLICATES: isDuplicate,
  EXCLUDED: isExcluded,
};

export function flattenReview(categories: CafeMenuImportReviewCategory[]): ReviewEntry[] {
  return categories.flatMap((category) => category.items.map((item) => ({ item, category })));
}

export function countByFilter(entries: ReviewEntry[]): Record<ReviewFilter, number> {
  const counts = { ALL: 0, NEEDS_REVIEW: 0, TO_CONFIRM: 0, CONFIRMED: 0, DUPLICATES: 0, EXCLUDED: 0 };
  for (const entry of entries) {
    for (const key of Object.keys(TESTS) as ReviewFilter[]) if (TESTS[key](entry)) counts[key] += 1;
  }
  return counts;
}

const fold = (value: string | null | undefined) => (value ?? "").normalize("NFKC").toLowerCase();

export function applyFilters(
  entries: ReviewEntry[],
  { filter, search, categoryId }: { filter: ReviewFilter; search: string; categoryId: string },
): ReviewEntry[] {
  const words = fold(search).split(/\s+/).filter(Boolean);
  return entries.filter((entry) => {
    if (!TESTS[filter](entry)) return false;
    if (categoryId && entry.category.id !== categoryId) return false;
    if (!words.length) return true;
    const haystack = [
      entry.item.name, entry.item.description, entry.item.sourceText, entry.category.name,
      ...entry.item.variants.map((v) => `${v.label} ${v.priceText ?? ""} ${v.pricePaise === null ? "" : v.pricePaise / 100}`),
    ].map(fold).join(" \n ");
    return words.every((word) => haystack.includes(word));
  });
}
