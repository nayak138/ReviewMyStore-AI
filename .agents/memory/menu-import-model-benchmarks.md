---
name: Menu import model selection and vision accuracy
description: Why haiku-5.5 primary / sonnet-5.5 fallback were chosen for AI menu import, and the vision-route accuracy limits that shaped the safeguards.
---

Primary `anthropic/claude-haiku-5.5`, fallback `anthropic/claude-sonnet-5.5`, chosen from a live benchmark on self-made samples (see `docs/cafe-menu-import-benchmark.md`). Handwritten menus were never measured.

**Why:** On photographed pages every model sometimes read confident wrong prices (blurry photo: all models 0/8) or dropped one price and shifted the rest by one row. Raw price-exact on the full set did not reach 99%, so correctness relies on blocking flags (`PAGE_LOW_QUALITY`, `PRICE_ROWS_MISALIGNED`, `PRICE_NOT_IN_SOURCE`), not on the model.

**How to apply:** Never present the model as price-accurate on photos; any change to model, prompt, or flags must be re-benchmarked and reported honestly, not by lowering gates. Strict JSON schemas must use `anyOf` for nullable enums (`type:[x,"null"]` + enum is rejected by Anthropic). The OpenRouter proxy's `/models` returns 405, so verify IDs and prices from the public catalogue. Poppler is installed through the Nix package `poppler` (`poppler_utils` fails).
