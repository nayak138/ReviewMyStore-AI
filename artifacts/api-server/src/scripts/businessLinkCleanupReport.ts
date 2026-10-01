export type BusinessLinkField =
  | "website"
  | "instagramUrl"
  | "facebookUrl";

export interface BusinessLinkCleanupReportEntry {
  businessId: string;
  businessName: string;
  clearedFields: BusinessLinkField[];
}

/**
 * Build an operator report from identifiers and field names only.
 * Persisted URL values must never be included in cleanup logs.
 */
export function buildBusinessLinkCleanupReportEntry(
  business: { id: string; name: string },
  clearedFields: BusinessLinkField[],
): BusinessLinkCleanupReportEntry {
  return {
    businessId: business.id,
    businessName: business.name,
    clearedFields: [...clearedFields],
  };
}