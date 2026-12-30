/** Shared marketing display helpers; actual payment amounts remain server-authoritative. */
export const NFC_STANDEE_ORIGINAL_PRICE_PAISE = 199_900;

export function formatInr(paise: number): string {
  const rupees = paise / 100;
  return new Intl.NumberFormat("en-IN", {
    style: "currency",
    currency: "INR",
    minimumFractionDigits: Number.isInteger(rupees) ? 0 : 2,
    maximumFractionDigits: 2,
  }).format(rupees);
}
