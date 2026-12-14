---
name: Menu import model selection and vision accuracy
description: Why haiku-5.5 primary / sonnet-5.5 fallback were chosen for AI menu import, and the vision-route accuracy limits that shaped the safeguards.
---

Primary `anthropic/claude-haiku-5.5`, fallback `anthropic/claude-sonnet-5.5`, chosen from a live benchmark on self-made samples (see `docs/cafe-menu-import-benchmark.md`). Handwritten menus were never measured.

**Why:** On photographed pages every model sometimes read confident wrong prices (blurry photo: all models 0/8) or dropped one price and shifted the rest by one row. Raw price-exact on the full set did not reach 99%, so correctness relies on blocking flags (`PAGE_LOW_QUALITY`, `PRICE_ROWS_MISALIGNED`, `PRICE_NOT_IN_SOURCE`), not on the model.

**How to apply:** Never present the model as price-accurate on photos; any change to model, prompt, or flags must be re-benchmarked and reported honestly, not by lowering gates. Strict JSON schemas must use `anyOf` for nullable enums (`type:[x,"null"]` + enum is rejected by Anthropic). The OpenRouter proxy's `/models` returns 405, so verify IDs and prices from the public catalogue. Poppler is installed through the Nix package `poppler` (`poppler_utils` fails).

Real-menu benchmark (2026-12-15, seven public menus, 503 dishes): the user reviewed it and said to "retain Claude Haiku 5.5 primary and Claude Sonnet 5.5 fallback". Dish recall was about 99.8% on both models once long replies stopped being cut off; Sonnet cost about 22 times more for the same result.

- Dense pages need a large reply allowance. One photographed card held 157 dishes; with the earlier reply limit the JSON was cut off and the whole page (and its batch neighbours) was lost silently as "invalid JSON". **How to apply:** treat a reply that stops at the length limit as its own failure (never half-save, re-read pages singly, report a single page that still does not fit); do not lower the reply ceiling without re-running a dense real menu.
- Two price formats are deliberately left unread and flagged: rupee-paise written as `105-00`, and Devanagari rupee words (`९०/- रु.`). **Why:** stripping the rupee word was tried; on a low-resolution Full/Half banner it produced 30 wrong prices with no flag (columns shifted). A blank flagged price is safe, a confident wrong one is not. **How to apply:** any change that reads these formats needs its own safeguard for shifted columns and a re-benchmark showing unflagged errors do not rise.
- Known unflagged error class: a paise price read without its separator (`11500` → ₹11,500 for a ₹115 soup). Nothing checks a price against its neighbours.
- Wikimedia Commons original files return 403 to scripted downloads; the 1920 px thumbnails download fine. Truth files for real menus are agent-labelled, so report them as such.
