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

// Private previews and recommendation settings must mirror the published projection.
export function verifiedDraftItem(item: CafeMenuItem) {
  const hidden = { servesPeopleMin: null, servesPeopleMax: null, servingNote: null };
  return {
    ...item,
    diet: item.dietConfirmed ? item.diet : null,
    courseRole: item.courseRoleConfirmed ? item.courseRole : null,
    ...(!item.servingConfirmed && hidden),
    variants: item.variants.map((v) => v.servingConfirmed ? v : { ...v, ...hidden }),
  };
}
