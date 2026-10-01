export function businessForViewer<T extends { agencyNotes?: string | null }>(
  business: T,
  role: string,
) {
  return role === "OWNER" ? business : { ...business, agencyNotes: undefined };
}