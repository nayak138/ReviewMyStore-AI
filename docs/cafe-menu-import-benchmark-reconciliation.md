# Cafe menu import: benchmark reconciliation (Marathon 6C, Development)

Recorded 2026-12-16. No live AI calls were made for this reconciliation. Every number below comes from saved
model outputs replayed offline with `artifacts/api-server/src/scripts/menuImportBenchmark/replayReal.ts`.

## Sources of record

| Item | Location | Notes |
| --- | --- | --- |
| Manifest (7 real menus, sources, licences, legible/degraded group) | `artifacts/api-server/src/scripts/menuImportBenchmark/real/manifest.json` | Group fixed before any run |
| Hand-labelled truth sets | `real/*.truth.txt` (sadan 185, ncert 49, alex 157, radha 32, godavary 57, goa-board 7, cocktail 16 = 503 dishes) | Labelled by the agent from the images, not by the restaurants. `?` = source price unreadable, excluded from price scoring |
| Source documents | `generated-artifacts/menu-import-benchmark/real/` (git-ignored) | Not committed |
| Saved raw model outputs | `generated-artifacts/menu-import-benchmark/real/results/anthropic_claude-{haiku,sonnet}-5.5-final.json` | Per-dish drafts: category, name, variant labels, raw price text, warnings |
| Earlier runs | `…-haiku-5.5-real.json` (first run, truncated replies), `…-real2.json` (Devanagari rupee-word experiment, withdrawn), `…-corrective.json` (alex + cocktail only) | Not combined with the final runs below |
| Corrected-parser replay outputs | `…/results/{haiku,sonnet}-corrective-replay.json` | Reproduced exactly on 2026-12-16 |

Model IDs and configuration: primary `anthropic/claude-haiku-5.5` (USD 0.1 / 0.5 per million input/output tokens),
fallback `anthropic/claude-sonnet-5.5` (USD 2 / 10), unchanged in `modelConfig.ts`. Same prompt, strict schema, page
batching and output budget as the import worker. All 22 pages of all 7 menus went through the image (vision) route;
none had a usable text layer.

## What the two historical measurements are

1. **Saved-run "raw price accuracy"** (`priceOk` in the `-final.json` files, 253/416 and 257/416 legible) measures the
   **parser that existed at run time** applied to the model's price text. It is **not** independent raw AI
   transcription accuracy: Alex's `105-00` and Godavary's `९०/- रु.` were rejected by that parser. Raw AI transcription
   accuracy cannot be computed from the saved files, because the model's price text is recorded only after that parser.
2. **Corrected-parser replay** (`normPriceOk`) re-parses the same saved price text with the current deterministic
   parser and re-applies the current safety flags. This is the **automatic-extraction** accuracy of the current code.

No value in either measurement is human-confirmed. Manually corrected values are not counted anywhere as automatic
successes. Dishes the model missed stay in the price denominator as failures.

## Reconciled results (offline replay, current parser)

Price denominator = labelled dishes with a readable source price. Variant denominator = labelled dishes with two or
more prices. "Incorrect" = a non-empty wrong value; "blank" = found but no usable price; every incorrect, blank, or
ambiguous value carries a blocking warning.

| Model | Group | Dish recall | False additions | Exact price | Incorrect (flagged / unflagged) | Blank price | Dish not found | Exact variant-to-price | Wrong variants (flagged / unflagged) |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| Haiku 5.5 | legible | 422/423 (99.76%) | 0 | 403/416 (96.88%) | 10 / 0 | 2 | 1 | 1/2 (50.0%) | 1 / 0 |
| Haiku 5.5 | degraded | 79/80 (98.75%) | 1 (flagged) | 46/75 (61.33%) | 28 / 0 | 0 | 1 | 11/32 (34.38%) | 20 / 0 |
| Haiku 5.5 | all | 501/503 (99.60%) | 1 | 449/491 (91.45%) | 38 / 0 | 2 | 2 | 12/34 (35.29%) | 21 / 0 |
| Sonnet 5.5 | legible | 422/423 (99.76%) | 0 | 408/416 (98.08%) | 6 / 0 | 1 | 1 | 2/2 (100%) | 0 / 0 |
| Sonnet 5.5 | degraded | 80/80 (100%) | 0 | 60/75 (80.00%) | 9 / 0 | 6 | 0 | 24/32 (75.00%) | 8 / 0 |
| Sonnet 5.5 | all | 502/503 (99.80%) | 0 | 468/491 (95.32%) | 15 / 0 | 7 | 1 | 26/34 (76.47%) | 8 / 0 |

Unreadable source prices (`?` in truth): Haiku left 2 blank and gave 10 values, all flagged; Sonnet left 9 blank and
gave 3 values, all flagged. Unflagged guesses: 0 for both.

Saved-run parser figures for comparison (same outputs, parser at run time): Haiku legible 253/416 (60.8%), 1 unflagged
wrong; Sonnet legible 257/416 (61.8%), 1 unflagged wrong; variants Haiku 1/34, Sonnet 3/34.

## Where the remaining legible errors are

All remaining legible errors are model transcription or row-association errors, not parser errors:

- Radha signboard: one dish has no price, prices slide by one row (Haiku 9 dishes, Sonnet 6). Caught by the blocking
  `PRICE_ROWS_MISALIGNED` flag.
- Alex card: `11500` for ₹115 (both models) and `250-00` for ₹260 (Haiku). Flagged.
- Sadan: Haiku put `₹190/360.00` into one Half/Full price; flagged as ambiguous, never split.
- Each model missed one Sadan dish.

No deterministic parsing change can correct these from the saved outputs without choosing a price that the model did
not read correctly, which the import must never do. No parser change was made in 6C.

## Release-gate interpretation

- The zero-unflagged result holds because every image-route price carries `PRICE_REVIEW_REQUIRED` and must be checked
  individually by a person. This shows the safeguard works. It is not evidence of extraction accuracy.
- **No held-out evaluation exists.** The rupee-paise `-00` rule and the category-outlier check were added after seeing
  errors in these same seven menus, so the replay numbers are in-sample for those changes. The synthetic set
  (`build.ts`, 8 documents, 149 dishes) is the only tuning-only fixture set.
- The legible variant denominator is 2 dishes; it cannot support a 99% claim either way.

## Further verification would need separate approval

Improving beyond these numbers needs new model outputs (for example a row-anchored prompt that returns each price with
its row text, or per-column crops for multi-column photos) plus a newly labelled held-out set. Proposed matrix, not run:

| Run | Calls (approx.) | Estimated cost |
| --- | --- | --- |
| Haiku, candidate change, 7 existing menus × 2 repeats | ~44 page calls | ~USD 0.09 |
| Haiku, current code, 4 new held-out menus (to be labelled first) | ~10 | ~USD 0.03 |
| Haiku, candidate change, same 4 held-out menus | ~10 | ~USD 0.03 |
| Sonnet fallback confirmation, 7 + 4 menus once | ~32 | ~USD 1.35 |
| **Total** | ~96 | **~USD 1.50** |

Costs scale from the recorded final runs (Haiku USD 0.0415 and Sonnet USD 0.9199 for 7 menus / 22 pages).
