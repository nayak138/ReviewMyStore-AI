/**
 * Deterministic INR price parser. It never guesses: anything unreadable,
 * ambiguous, free, or in another currency returns a blocking reason instead of
 * a number (and never zero).
 */
export type ParsedPrice =
  | { ok: true; pricePaise: number }
  | {
      ok: false;
      reason:
        | "MISSING"
        | "UNREADABLE"
        | "AMBIGUOUS"
        | "UNSUPPORTED_CURRENCY"
        | "NOT_POSITIVE"
        | "TOO_LARGE";
    };

const MAX_PRICE_PAISE = 100_000_000; // matches the Marathon 2 variant limit (INR 1,000,000)

const FOREIGN_CURRENCY =
  /(\$|€|£|¥|\busd\b|\beur\b|\bgbp\b|\baed\b|\bsgd\b|\bcad\b|\baud\b|\bjpy\b|\bdollars?\b|\beuros?\b|\bpounds?\b)/i;
const INR_MARK = /(₹|\brs\.?\b|\binr\b|\brupees?\b|\/-)/gi;

function toAscii(value: string): string {
  // Devanagari and Odia digits to ASCII so Hindi/Odia menus parse.
  return value.replace(/[\u0966-\u096F\u0B66-\u0B6F]/g, (ch) => {
    const code = ch.charCodeAt(0);
    return String(code >= 0x0b66 ? code - 0x0b66 : code - 0x0966);
  });
}

export function parseInrPrice(raw: string | null | undefined): ParsedPrice {
  if (raw == null || raw.trim() === "") return { ok: false, reason: "MISSING" };
  const text = toAscii(raw).trim();
  if (FOREIGN_CURRENCY.test(text)) {
    return { ok: false, reason: "UNSUPPORTED_CURRENCY" };
  }
  const stripped = text.replace(INR_MARK, " ").replace(/\s+/g, " ").trim();
  // Reject ranges, multiple amounts, and "market price"-style words.
  if (/[a-z\u0900-\u097F\u0B00-\u0B7F]/i.test(stripped)) {
    return { ok: false, reason: "UNREADABLE" };
  }
  if (/\d\s*(?:-|–|—|to|\/)\s*\d/i.test(stripped.replace(/\d+\s*\/-/g, ""))) {
    return { ok: false, reason: "AMBIGUOUS" };
  }
  if (/(^|[^\d])\.\d/.test(stripped)) return { ok: false, reason: "AMBIGUOUS" };
  const numbers = stripped.match(/\d[\d,]*(?:\.\d+)?/g);
  if (!numbers || numbers.length === 0) return { ok: false, reason: "UNREADABLE" };
  if (numbers.length > 1) return { ok: false, reason: "AMBIGUOUS" };
  const token = numbers[0];
  // Indian grouping (1,23,456) or western (123,456); commas must be plausible.
  if (token.includes(",")) {
    const [intPart] = token.split(".");
    const groups = intPart.split(",");
    const head = groups.shift() ?? "";
    const tail = groups;
    const westernOk = tail.every((g) => g.length === 3);
    const indianOk =
      tail.length > 0 &&
      tail[tail.length - 1].length === 3 &&
      tail.slice(0, -1).every((g) => g.length === 2);
    if (!head || head.length > 3 || !(westernOk || indianOk)) {
      return { ok: false, reason: "AMBIGUOUS" };
    }
  }
  const normalized = token.replace(/,/g, "");
  const [rupees, fraction = ""] = normalized.split(".");
  if (fraction.length > 2) return { ok: false, reason: "AMBIGUOUS" };
  const paise = Number(rupees) * 100 + Number(fraction.padEnd(2, "0") || 0);
  if (!Number.isSafeInteger(paise)) return { ok: false, reason: "UNREADABLE" };
  if (paise <= 0) return { ok: false, reason: "NOT_POSITIVE" };
  if (paise > MAX_PRICE_PAISE) return { ok: false, reason: "TOO_LARGE" };
  return { ok: true, pricePaise: paise };
}

export function priceWarningCode(
  reason: Exclude<ParsedPrice, { ok: true }>["reason"],
): string {
  switch (reason) {
    case "MISSING":
      return "PRICE_MISSING";
    case "UNSUPPORTED_CURRENCY":
      return "PRICE_UNSUPPORTED_CURRENCY";
    case "AMBIGUOUS":
      return "PRICE_AMBIGUOUS";
    default:
      return "PRICE_UNCLEAR";
  }
}
