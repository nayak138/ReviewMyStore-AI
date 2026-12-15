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

## Real menus (final verification, 2026-12-15)

The reconciled, corrected-parser figures and the release-gate interpretation are in [`cafe-menu-import-benchmark-reconciliation.md`](cafe-menu-import-benchmark-reconciliation.md). The "raw price accuracy" column below measures the parser that existed at run time, not independent AI transcription accuracy.

Seven real, publicly available menus, 22 pages, 503 dishes. Sources and licences are in `artifacts/api-server/src/scripts/menuImportBenchmark/real/manifest.json`; the files themselves stay in the git-ignored `generated-artifacts/menu-import-benchmark/real`. Run with `runReal.ts`, which uses the import worker's prompt, schema, parser, batching, output budget and cut-short handling.

Limits of this evidence: the expected dishes and prices were labelled by the agent from the images, not by the restaurants. Wikimedia photos were used at 1920 px. Godavary (low-resolution Marathi banner) and the cocktail card (blurred) have moderate-confidence labels. The legible/degraded grouping was fixed before any run. "Flagged" means a blocking warning: the dish cannot be confirmed until a person fixes or checks it. Every dish needs a person's confirmation regardless.

| Menu | Group | Traits |
| --- | --- | --- |
| Maharashtra Sadan canteen (10-page PDF, no text layer) | legible | multi-page, many sections, Half/Full, one Devanagari line |
| NCERT canteen rate list (3 pages) | legible | true flatbed scan, table, paise prices |
| Alex's Kitchen Indo-Chinese card | legible | photo, five columns, 157 dishes on one page, prices printed as `105-00` |
| Radha Madhav's Mahaprasad signboard | legible | photo, single column, prices pasted over |
| Godavary Fast Food Plaza banner | degraded | Marathi script and numerals, Full/Half columns, low resolution |
| Goa fish price chalkboard | degraded | handwritten |
| Bar cocktail card | degraded | blur, steep angle, Glass/Pitcher |

### Final run

| Model | Group | Dishes found | Raw price accuracy | Wrong, flagged | Wrong, not flagged | Variants right | Cost |
| --- | --- | --- | --- | --- | --- | --- | --- |
| Haiku 5.5 (primary) | legible | 422 / 423 (99.8%) | 253 / 416 (60.8%) | 161 | 1 | 1 / 2 | $0.0328 |
| Haiku 5.5 (primary) | degraded | 79 / 80 (98.8%) | 20 / 75 (26.7%) | 53 | 1 (+1 unreadable price guessed) | 0 / 32 | $0.0087 |
| Sonnet 5.5 (fallback) | legible | 422 / 423 (99.8%) | 257 / 416 (61.8%) | 157 | 1 | 2 / 2 | $0.6457 |
| Sonnet 5.5 (fallback) | degraded | 80 / 80 (100%) | 21 / 75 (28.0%) | 54 | 0 (+1 unreadable price guessed) | 1 / 32 | $0.2741 |

Per menu, Haiku 5.5: Sadan 184/185 dishes, 183/185 prices; NCERT 49/49, 49/49; Alex 157/157, 0/152; Radha 32/32, 21/30; Godavary 56/57, 0/54; Goa board 7/7, 6/6; cocktail 16/16, 14/15.

What the numbers mean:

- Raw price accuracy is low because of two menus whose price format is not read at all. Alex prints rupees and paise as `105-00`; the parser treats that as ambiguous and flags it (151 of 152). Godavary prints `९०/- रु.`; the rupee word is not parsed, so every price is flagged (53 of 54). On the other five menus Haiku read 273 of 285 prices (95.8%). These two formats are left blank and flagged, never guessed.
- Wrong and not flagged, Haiku: Egg Drop Soup on the Alex card read as `11500` (₹11,500 instead of ₹115; both models read it the same way), and the Sangria pitcher on the blurred cocktail card (₹1,250 against a label of ₹1,200 that was itself read from a blurred crop). One unreadable cocktail price was guessed without a flag. These reach the menu only if a person confirms them.
- Variants: 31 of the 34 Full/Half pairs are on the Godavary banner, where no price is read, so variant accuracy there is 0. Sadan's two Half/Full dishes: Haiku 1 of 2 (the other flagged), Sonnet 2 of 2.

### Defects this benchmark found, and what changed

1. Long replies were cut off. First run: Alex 0 of 157 dishes and Sadan pages 6–10 lost (invalid JSON at the old 8,192/12,500-token reply limit); legible recall was 39.2%. Fix: `outputBudget.ts` (32,000-token ceiling for the primary model), cut-short replies are detected (`finish_reason: length`), never half-saved, re-read one page at a time, and a single page that still does not fit is reported as `PAGE_TOO_DENSE`. After the fix legible recall is 99.8% with no cut-short replies on Haiku.
2. Reading Devanagari rupee words was tried and withdrawn. With `रु.` stripped, Godavary went from 0 prices read to 23 right and 30 wrong without a flag (Full/Half columns shifted on the low-resolution photo). The parser was put back so these prices stay blank and flagged.

Runs and spend: Haiku first run $0.0364, Haiku with both changes $0.0425, Haiku final $0.0415, Sonnet final $0.9199. Benchmark ledger total after all rounds: $1.9421 of the $5.00 allowance.
