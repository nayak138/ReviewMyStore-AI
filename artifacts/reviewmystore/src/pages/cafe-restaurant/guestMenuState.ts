// Ephemeral, restaurant-scoped navigation state. No credentials or persistent storage.
export type GuestMenuReturn = { search: string; diet: string; category: string; scroll: number };
const recent = new Map<string, GuestMenuReturn>();
export const emptyGuestMenuReturn: GuestMenuReturn = { search:"", diet:"ALL", category:"ALL", scroll:0 };
export function rememberGuestMenu(slug: string, value: GuestMenuReturn) {
  recent.delete(slug);
  recent.set(slug, { ...value });
  if (recent.size > 16) recent.delete(recent.keys().next().value!);
}
export function getGuestMenuReturn(slug: string): GuestMenuReturn {
  return { ...(recent.get(slug) ?? emptyGuestMenuReturn) };
}
export function forgetGuestMenu(slug: string) { recent.delete(slug); }
