# Cafe menu import: live model benchmark (Development)

Measured against the same prompt, strict JSON schema, parser, and normaliser the worker uses
(`artifacts/api-server/src/scripts/menuImportBenchmark/`). Spend was reserved through the usage ledger with
purpose `BENCHMARK`: about **$0.90 of the $5.00 cap** across all rounds.

## Honest limits of this evidence

- The samples are **self-made**, not real restaurant menus: 8 labelled documents (149 dishes) rendered by
  `build.ts`: clean English PDF, two-page multi-column PDF with a category that continues across pages,
  size variants (Half/Full), a degraded "scan", a blurry photo, Hindi, Odia, and a prompt-injection menu.
- **Handwritten menus were not tested.** No handwriting font was available, and a fake sample would not be honest.
  The worker flags handwriting the model reports as `PAGE_HANDWRITTEN`, but accuracy is unmeasured.
- Odia is a single 9-dish sample. Treat results as indicative, not statistically strong.
- Catalogue prices (USD per million tokens): haiku-5.5 0.1 in / 0.5 out; sonnet-5.5 2 / 10;
  gemini-3.5-flash-lite 0.3 / 2.5; gemini-3.8-flash 0.825 / 4.125; gpt-6-luna 0.1 / 0.5. Image cost is billed as tokens.

## Final round (round 4, with the safeguards below)

| Model | Recall | False adds | Price exact (raw) | Unflagged wrong prices | Cost for 149 dishes | Time |
|---|---|---|---|---|---|---|
| anthropic/claude-haiku-5.5 | **100%** | 0 | 87.9% | **0** | $0.015 | 107 s |
| anthropic/claude-sonnet-5.5 | 99.3% | 1 | 94.0% | **0** | $0.267 | 122 s |
| google/gemini-3.5-flash-lite | 98.0% | 3 | 85.9% | **0** | $0.051 | 64 s |

Earlier rounds (before the safeguards): gemini-3.8-flash recall 93-76% and the slowest (215-250 s, $0.13-0.16);
gpt-6-luna recall 91-92% with 12-13 omissions (returned nothing for the blurry page).

### Where the raw price errors are

Every raw price error is on the two deliberately degraded photo samples:

- `blurry-en`: **every model reads wrong prices** (haiku, sonnet and flash-lite all 0/8 exact). The page is detected as
  low quality and all 8 dishes carry the blocking `PAGE_LOW_QUALITY` flag, so none can be imported until a manager checks the price.
- `scan-en`: haiku and flash-lite dropped one price and shifted the rest up a row (1/11 exact); sonnet read it exactly.
  The shift is caught by the blocking `PRICE_ROWS_MISALIGNED` flag (a photographed page where one dish has no price while others do).
- On every other sample (all text PDFs, vision-route clean PDFs, Hindi, Odia for haiku, injection) price-exact is **100%**.

## Gates

| Gate | Result |
|---|---|
| Recall >= 95% | Met by haiku-5.5 (100%) |
| Exact price accuracy >= 99% | **Not met on the raw numbers (87.9%)**: it is 100% on all non-degraded samples and 0 wrong prices are unflagged on degraded ones. We did not lower the gate. Blocking flags force a manager to check those prices. |
| No obeyed prompt injection | Met: 0 of every run |
| Odia | haiku 9/9; sonnet 8/9 with 1 false add; flash-lite 6/9 with 3 false adds. Single-sample evidence only |

## Selection

- Primary `anthropic/claude-haiku-5.5`: cheapest of the passing-recall candidates, best recall, zero false additions.
- Fallback `anthropic/claude-sonnet-5.5`: used from a page's second attempt (or after an extraction error); it read the degraded scan exactly.
- Override without code changes: `CAFE_MENU_IMPORT_PRIMARY_MODEL_*` / `CAFE_MENU_IMPORT_FALLBACK_MODEL_*` environment variables (see `modelConfig.ts`).

## Safeguards added because of the benchmark

1. Strict schema uses `anyOf` instead of `type: [..., "null"]` with enums; the latter is rejected by Anthropic models.
2. Sharpness check on photo pages (`MIN_PAGE_SHARPNESS`): blurry photos block every dish until prices are checked.
3. Missing price on a photographed page flags the whole page (`PRICE_ROWS_MISALIGNED`).
4. Prices on text-route pages must appear in the page text (`PRICE_NOT_IN_SOURCE`).
