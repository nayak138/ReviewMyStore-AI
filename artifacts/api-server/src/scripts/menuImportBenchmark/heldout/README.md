# Held-out menu benchmark intake

This is the Marathon 6D Option B held-out set. It contains 12 menu sources and draft truth labels; it is not frozen. See [`verification-plan.md`](./verification-plan.md) for current counts, source-audit findings, limits, permissions, and the exact offline/live matrix. Do not copy the Marathon 3 sources from `../real/` or generated synthetic examples into this evaluation set.

## Intake layout

Keep source media outside Git in:

`generated-artifacts/menu-import-benchmark/heldout/assets/`

Keep the final frozen `manifest.json` and truth files beside this README. Store model outputs separately in:

`generated-artifacts/menu-import-benchmark/heldout/results/`

`/generated-artifacts/` is already ignored by Git and Replit deployment. Commit only the completed manifest/truth labels when source terms permit it; otherwise keep them in approved Development storage and record a pre-evaluation SHA-256 freeze record.

The final manifest is a JSON array, using the existing `runReal.ts` sample fields:

- `id`: unique lowercase slug for the source menu.
- `group`: exactly `legible` or `degraded`. Only `legible` sources count toward the minimum accuracy denominators.
- `file`: path relative to the assets directory (usually just the filename).
- `truth`: path relative to the manifest directory.
- `title`: neutral source/layout description.
- `source` and `license`: URL or owner-provided source reference plus license/permission.
- `traits`: observed layout, language/script, photo/scan quality, and variant characteristics.

`manifest.template.json` is a shape example only. Replace every placeholder before evaluation.

## Intake requirements

- 10–15 new, distinct restaurant menus, not present in the Marathon 3 truth set.
- At least 400 independently verified, legible price fields and 100 individually labelled variant-to-price pairs across the legible group. Count each visible variant label/price pair, not each dish with variants.
- Cover multi-column layouts, multiple languages/scripts, scans, phone photographs, and variant-heavy menus.
- Keep degraded or illegible pages in a separate `degraded` group. Do not use them to reach the legible minimum.
- Record permission/license and source page for every file. Prefer an authoritative typed price list or source webpage for independent adjudication.
- If a price or variant is not readable from the source, label it unresolved (`?`) rather than inferring it.

## Ground-truth format

The current benchmark parser consumes UTF-8 truth files with category headers and one dish per line. Use this syntax (angle-bracket text is a placeholder, not evaluation data):

```text
# <category exactly as shown>
<canonical dish name> ~ <source spelling or alias> = <price in INR>
<variant dish name> = <variant label>:<price INR>,<variant label>:<price INR>
<dish with unreadable source price> = ?
```

Rules:

- Use INR numbers without thousands separators; the parser converts rupees to paise. Preserve the exact visible variant labels and pair each label with its own price.
- Put aliases after `~` only when the menu itself uses that spelling or the independent reviewers agree they refer to the same dish.
- Use one `?` only when the dish is present but its source price cannot be read. It is excluded from the price denominator, but the dish still counts toward dish recall.
- Do not omit a present dish because its price is missing. Do not label an absent dish as a truth row.
- Preserve source order in the truth file. Record page/column/row locator, transcriber, independent verifier, source used for verification, and adjudication note in a companion `labels-review.csv`. Do not use model output to resolve a label.
- A dish with one price has one regular price association. A dish with multiple sizes/options must list every visible variant separately.

## Freeze and evaluation procedure

1. Complete the source manifest and transcribe every dish/price/variant without viewing any model output.
2. Have a second reviewer check every label against the source image and, where available, an authoritative typed source. Resolve differences; leave unresolved values out of price scoring with a documented reason.
3. Confirm minimum denominators: legible price fields ≥400, labelled variant-to-price pairs ≥100, 10–15 distinct menus, and all layout/language strata represented. Report actual counts, not targets. The verifier must confirm the row-by-row truth/CSV correspondence before the freeze record can pass.
4. Compute SHA-256 for every source asset, truth file, `manifest.json`, and `labels-review.csv`. Commit or otherwise timestamp the freeze record before running the model. Do not alter parser, model, prompt, or safety rules based on this cohort.
5. Preflight page count, model IDs, prices, per-call reservations, and the approved spending ceiling. No paid call is authorized by preparing these templates. Stop if a page/reservation would exceed any existing or separately approved ceiling.
6. Only after independent reviewer completion, permission confirmation, and separate spend approval, run the Option B command below once against the frozen files. The primary and production-eligible fallback share one $1 / 32-call run guard. Do not tune on this set.
7. Replay the saved output with the same manifest and report primary-only and combined primary/fallback scores for legible and degraded groups separately: dish recall/denominator, false additions, missing dishes, missing prices, exact prices, wrong prices flagged/unflagged, unreadable-price guesses, exact whole-menu variant mappings, and exact matched variant-price pairs over all labelled pairs; also report flagged items, model failures, calls, reservations, actual cost, and retained ambiguous reservations.
8. Preserve current confirmation gates. A blocking warning is not an automatic success; count all values requiring human review separately. Keep exact-price, variant, and independent held-out gates **OPEN** until their approved thresholds pass on these frozen labels.

Offline preflight command from `artifacts/api-server` (no provider calls):

```bash
pnpm exec tsx src/scripts/menuImportBenchmark/runReal.ts \
  --model <configured-model-id> --price <input-usd-per-million>,<output-usd-per-million> \
  --option-b --preflight --max-cost-usd 1 --max-calls 32 \
  --manifest src/scripts/menuImportBenchmark/heldout/manifest.json \
  --files-dir ../../generated-artifacts/menu-import-benchmark/heldout/assets \
  --results-dir ../../generated-artifacts/menu-import-benchmark/heldout/results
```

Live Option B command (must not be run until the separate approvals and all freeze checks are complete):

```bash
pnpm exec tsx src/scripts/menuImportBenchmark/runReal.ts \
  --model <configured-primary-model-id> --price <primary-input-usd-per-million>,<primary-output-usd-per-million> \
  --option-b --max-cost-usd 1 --max-calls 32 \
  --manifest src/scripts/menuImportBenchmark/heldout/manifest.json \
  --files-dir ../../generated-artifacts/menu-import-benchmark/heldout/assets \
  --results-dir ../../generated-artifacts/menu-import-benchmark/heldout/results \
  --freeze-record src/scripts/menuImportBenchmark/heldout/freeze-record.json \
  --tag <frozen-set-id>

pnpm exec tsx src/scripts/menuImportBenchmark/replayReal.ts \
  --manifest src/scripts/menuImportBenchmark/heldout/manifest.json \
  ../../generated-artifacts/menu-import-benchmark/heldout/results/<saved-result>.json
```

`runReal.ts --option-b` requires the configured primary and configured production fallback. The same in-memory run guard covers every Haiku and Sonnet attempt, caps the combined run at $1.00 and 32 provider calls, and writes `primaryOnlyGroups` plus combined `groups` to the result. It stops at a ceiling and saves the completed rows; a stopped run is not a complete benchmark. The $5 Development lifetime allowance is a separate ledger ceiling and is not authorization.
