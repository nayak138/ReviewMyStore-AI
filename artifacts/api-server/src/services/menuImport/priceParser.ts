/**
 * Deterministic INR price parser. It preserves the submitted text elsewhere
 * and never chooses between multiple amounts, ranges, or unreadable values.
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

// Unicode Nd digit blocks. NFKC handles compatibility forms; this table maps
// the remaining decimal scripts without changing letters in the source text.
const DECIMAL_ZEROES = [
  0x0660, 0x06f0, 0x07c0, 0x0966, 0x09e6, 0x0a66, 0x0ae6, 0x0b66, 0x0be6,
  0x0c66, 0x0ce6, 0x0d66, 0x0de6, 0x0e50, 0x0ed0, 0x0f20, 0x1040, 0x1090,
  0x17e0, 0x1810, 0x1946, 0x19d0, 0x1a80, 0x1a90, 0x1b50, 0x1bb0, 0x1c40,
  0x1c50, 0x1d7ce, 0x1d7d8, 0x1d7e2, 0x1d7ec, 0x1d7f6, 0xa620, 0xa8d0,
  0xa900, 0xa9d0, 0xa9f0, 0xaa50, 0xabf0, 0xff10, 0x104a0, 0x10d30,
  0x11066, 0x110f0, 0x11136, 0x111d0, 0x112f0, 0x11450, 0x114d0, 0x11650,
  0x116c0, 0x11730, 0x118e0, 0x11950, 0x11c50, 0x11d50, 0x11da0, 0x11f50,
  0x16a60, 0x16ac0, 0x16b50, 0x16e80, 0x16f50, 0x1e140, 0x1e2f0, 0x1e4f0,
  0x1e5f1, 0x1e950, 0x1fbf0,
];

export function normalizeDecimalDigits(value: string): string {
  return value.normalize("NFKC").replace(/\p{Nd}/gu, (digit) => {
    const cp = digit.codePointAt(0)!;
    const zero = DECIMAL_ZEROES.find((start) => cp >= start && cp < start + 10);
    return zero === undefined ? digit : String(cp - zero);
  });
}

const FOREIGN_CURRENCY =
  /(?:[$€£¥₩₽฿৳₪]|\b(?:USD|EUR|GBP|AED|SGD|CAD|AUD|JPY|BDT|NPR|LKR|PKR|dollars?|euros?|pounds?|taka)\b|টাকা)/iu;

// INR words used in common Indian-language menus. Bangladeshi taka is
// deliberately rejected above rather than interpreted as rupees.
const INR_MARK =
  /(?:₹|\bINR\b|\bRs\.?(?=\s|\d|$)|\bRupees?\b|\/-|रुपियों|रुपियाँ|रुपये?|रुपए|रूपये|रूपए|रुपया|रूपया|रु\.?|રૂપિયા?|રૂપીયા|રૂપી|રૂ\.?|ਰੁਪਏ|ਰੁਪਿਆ|ਰੁ\.?|ଟଙ୍କା|ରୁପିଆ|ରୁପୟା|ଟ\.?|ரூபாய்|ரூபா|ரூ\.?|రూపాయలు|రూపాయి|రూ\.?|ರೂಪಾಯಿ|ರೂ\.?|രൂപ\.?|রুপি|রুপী|টকা)/giu;

function validateGrouping(token: string): boolean {
  const integer = token.split(".")[0];
  if (!integer.includes(",")) return true;
  const groups = integer.split(",");
  const head = groups.shift() ?? "";
  if (!head || head.length > 3 || groups.some((g) => !/^\d+$/.test(g))) return false;
  const western = groups.every((g) => g.length === 3);
  const indian =
    groups.length > 0 &&
    (groups.length === 1 || head.length <= 2) &&
    groups.at(-1)?.length === 3 &&
    groups.slice(0, -1).every((g) => g.length === 2);
  return western || indian;
}

function makePaise(rupeesText: string, fractionText = ""): ParsedPrice {
  if (!validateGrouping(rupeesText)) return { ok: false, reason: "AMBIGUOUS" };
  const rupees = rupeesText.replace(/,/g, "");
  const fraction = fractionText || "";
  if (fraction.length > 2) return { ok: false, reason: "AMBIGUOUS" };
  const paise = Number(rupees) * 100 + Number(fraction.padEnd(2, "0") || 0);
  if (!Number.isSafeInteger(paise)) return { ok: false, reason: "UNREADABLE" };
  if (paise <= 0) return { ok: false, reason: "NOT_POSITIVE" };
  if (paise > MAX_PRICE_PAISE) return { ok: false, reason: "TOO_LARGE" };
  return { ok: true, pricePaise: paise };
}

export function parseInrPrice(raw: string | null | undefined): ParsedPrice {
  if (raw == null || raw.trim() === "") return { ok: false, reason: "MISSING" };
  const text = normalizeDecimalDigits(raw).trim();
  if (FOREIGN_CURRENCY.test(text)) return { ok: false, reason: "UNSUPPORTED_CURRENCY" };

  const stripped = text.replace(INR_MARK, " ").replace(/\s+/g, " ").trim();
  const compact = stripped.replace(/\s*\/\s*-\s*$/, "").trim();
  // This rupees-paise notation is common on Indian restaurant cards. Accept
  // only the unambiguous -00 convention. Non-zero hyphen suffixes can also
  // denote ranges (e.g. 10-20); require a decimal point for non-zero paise.
  const rupeePaise = compact.match(/^([\d,]+)\s*-\s*(00)$/);
  if (rupeePaise) return makePaise(rupeePaise[1], rupeePaise[2]);

  if (/\d\s*(?:-|–|—|to|\/)\s*\d/i.test(compact)) {
    return { ok: false, reason: "AMBIGUOUS" };
  }
  if (/[^\d,.]/u.test(compact) || /(^|[^\d])\.\d/.test(compact)) {
    return { ok: false, reason: "UNREADABLE" };
  }
  const match = compact.match(/^([\d,]+)(?:\.(\d+))?$/);
  if (!match) return { ok: false, reason: "UNREADABLE" };
  return makePaise(match[1], match[2] ?? "");
}

/** Extract numeric amount candidates from a quoted source line for grounding. */
export function extractPriceCandidates(text: string): number[] {
  const normalized = normalizeDecimalDigits(text);
  const candidates: number[] = [];
  for (const match of normalized.matchAll(/[\d][\d,]*(?:\.\d+)?(?:\s*-\s*\d{2})?/g)) {
    const parsed = parseInrPrice(match[0]);
    if (parsed.ok) candidates.push(parsed.pricePaise);
  }
  return candidates;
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
