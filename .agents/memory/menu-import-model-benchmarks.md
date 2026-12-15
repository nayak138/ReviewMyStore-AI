---
name: Menu import model selection and vision accuracy
description: Why haiku-5.5 primary / sonnet-5.5 fallback were chosen for AI menu import, and the vision-route accuracy limits that shaped the safeguards.
---

Primary `anthropic/claude-haiku-5.5`, fallback `anthropic/claude-sonnet-5.5`, retained by user approval for Marathon 3. Handwritten menus were never measured.

**Why:** On photographed pages every model sometimes read confident wrong prices (blurry photo: all models 0/8) or dropped one price and shifted the rest by one row. The corrective seven-menu replay still did not reach the approved 99% exact-price target: legible-menu accuracy was 96.88% for Haiku and 98.08% for Sonnet. The user explicitly accepted Marathon 3 with this documented exception; never report the target as met or weaken safeguards to improve the score.

**How to apply:** Keep Haiku 5.5 primary and Sonnet 5.5 fallback. Normalize Indian currency formats deterministically while preserving the original source text. Ground text-menu prices independently in the dish's actual source line; photographed prices always require individual human verification because model-copied `sourceText` is not independent evidence. Keep every blocking warning and human confirmation gate. Any later model, prompt, parser, or warning changes need honest benchmark evidence.

Seven-menu Marathon 3 benchmark (503 labelled dishes; 491 priced): replaying saved outputs with the corrected parser yielded 96.88% Haiku and 98.08% Sonnet exact price accuracy on legible menus, and 91.45% / 95.32% across all menus. Wrong prices were blocking-flagged; no unflagged wrong prices or unreadable-price guesses remained in replay. The approved 99% accuracy target remains unmet. Remaining price and variant extraction accuracy limitations are technical debt to evaluate during Marathon 6 before production release.

- Dense pages need a large reply allowance. One photographed card held 157 dishes; with the earlier reply limit the JSON was cut off and the whole page (and its batch neighbours) was lost silently as "invalid JSON". **How to apply:** treat a reply that stops at the length limit as its own failure (never half-save, re-read pages singly, report a single page that still does not fit); do not lower the reply ceiling without re-running a dense real menu.
- Formats including `105-00`, `105/-`, `Rs. 105`, `INR 105`, decimals, grouped amounts, Unicode decimal digits, and regional INR words are now supported; ambiguous ranges and malformed values remain unread rather than guessed.
- Known failure found and guarded: an AI can drop the separator in a rupees-paise amount (`115-00` → `11500`, parsed as ₹11,500). Deterministic category outlier checks flag suspicious magnitudes without correcting them. Variant price labels must also match their source association.
- Historical saved benchmark rows do not retain independent `sourceText` or pre-parser raw-AI accuracy, so distinguish legacy parser accuracy from current normalized metrics and do not label historic fields as raw AI accuracy.
- Strict JSON schemas must use `anyOf` for nullable enums (`type:[x,"null"]` + enum is rejected by Anthropic). The OpenRouter proxy's `/models` returns 405, so verify IDs and prices from the public catalogue. Poppler is installed through the Nix package `poppler` (`poppler_utils` fails).
- Wikimedia Commons original files return 403 to scripted downloads; the 1920 px thumbnails download fine. Truth files for real menus are agent-labelled, so report them as such.
