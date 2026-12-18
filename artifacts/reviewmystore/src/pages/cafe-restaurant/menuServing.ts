import type {
  CafeMenuItem,
  CafeMenuVariant,
} from "@workspace/api-client-react";

// A note alone is still a variant-level fact, never an item-level portion estimate.
export function servingFact(
  item: CafeMenuItem,
  variant?: CafeMenuVariant | null,
) {
  return variant &&
    (variant.servesPeopleMin != null ||
      variant.servesPeopleMax != null ||
      variant.servingNote != null)
    ? variant
    : item;
}
