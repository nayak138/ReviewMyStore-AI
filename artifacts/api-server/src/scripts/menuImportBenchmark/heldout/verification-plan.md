# Marathon 6D verification and execution plan

## Current state

- The accepted Option B cohort contains 12 menus: 9 legible and 3 degraded. The degraded menus never count toward accuracy denominators.
- The draft contains 589 label-review price rows. Every row remains `DRAFT_UNVERIFIED`, and every verifier field remains `PENDING_SECOND_REVIEWER`.
- `freeze-record.json` remains `DRAFT`; do not change it to `FROZEN` until every label row has an independent reviewer, source locators are complete, and the permission blockers below are cleared.
- Current draft counts exceed the agreed minimums: 555 legible price fields and 193 labelled variant-to-price associations. A variant association is one label paired to one price; it is not a count of dishes with multiple prices.
- No provider request, benchmark run, migration, deployment, or production query is part of this preparation.
- Offline Haiku preflight found 23 pages, 13 initial calls, 28 calls in the primary-only worst-case truncation-split estimate, $0.23621 initial reserve, and $0.50645 primary-only worst-case reserve. This does not predict how many production-eligible Sonnet retries a live run may need; the shared $1/32 guard stops the combined run if either ceiling is reached.

## Source-audit items for the independent reviewer

These are draft findings, not adjudicated changes. The reviewer must inspect each affected source and correct the truth file and label-review rows if needed:

1. `mumbai-menu`: the draft now marks `Set Dosa` price as unresolved (`?`) because handwritten `32` aligns with the crossed-out line immediately before it. The verifier should retain `?` unless the original image independently establishes the association.
2. `adigas-maddur`: several truth lines combine different menu items sharing a price (for example, the rice dishes, vadas, chaats, shakes, and juices). Confirm whether the benchmark should represent those as separate dishes; do not score a composite label as a verified single dish without documenting the adjudication.
3. `delhi-secretariat-canteen`: Annexure-D groups Shahi/Palak/Matar/Kadai Paneer, Mix Veg/Dal Makhani, and Grilled/Bombay Sandwich under shared rates. Verify each menu item and its two approved rates individually.
4. `leh-menu`: three rice/noodle lines contain two dish names under one price. Verify both names and the shared price, or split them into separate truth entries.
5. `annam-odisha`: the Odia entries include slash-separated preparation choices under one price. Confirm whether each is a source variant or a separate dish, and preserve every visible association.
6. `india-crispy-menu`: the foreground glass partly covers the lower source text. Confirm whether an additional ₹60 row is present; do not infer its name.
7. `adigas-maddur`: the thumb obscures the start of several left-column dish names. Retain an explicit source-location note and have the second reviewer validate the names independently.

The image-only Delhi scan and the legible menu images were visually compared with their draft labels. The printed prices inspected so far agree where legible. The findings above remain open for the independent verifier. After any further truth or CSV edit, refresh the DRAFT freeze hashes; the live freeze gate checks exact truth/CSV row coverage, independent verifier identity, numeric page locators, and source hashes.

## Development limits checked for this preparation

| Feature | Existing Development limit |
| --- | --- |
| Menu import | 50 pages and 50 MB per import; 3 jobs per restaurant per day; 1 active job per restaurant; 3 platform jobs at once; 3 attempts per page; $1 per job; $3 per restaurant per day; $10 per platform day; $5 lifetime benchmark allowance; 7-day retention |
| Menu-import models | Haiku 5.5 primary at $0.10/$0.50 per million input/output tokens; Sonnet 5.5 fallback at $2/$10 per million |
| Surprise Me | Gemini 3 Flash primary, Haiku 5.5 fallback; $0.01 per request; $1 per tenant/day and $10 platform/day; 200 requests per tenant/day; 2 calls per recommendation; 8-second cumulative provider time, 10-second deadline, 2,400-character prompt, 400-token output per model |
| Cafe review generation | GPT-4o-mini, 8,192 output-token ceiling, 45-second timeout, zero SDK retries; up to 3 public generations per session. Preserve existing model and generation behavior. |

Development ledger check: committed **$1.953550** of the **$5.00** lifetime benchmark allowance, with **$0.00** pending reservations and **$3.046450** available at the time checked. The independent reviewer and final spend approver must recheck immediately before any live call.

## Offline/live execution matrix

| Phase | Allowed work | Provider calls | Stop condition |
| --- | --- | ---: | --- |
| Offline preparation | Source/hash checks, label review, budget and call-count preflight, unit tests, typecheck, cost-ledger SELECT, replay of already-saved outputs | 0 | Stop if source permission is unclear, any human-verifier field is pending, or any check changes the frozen candidate files |
| Independent verification | Second reviewer checks all label rows against originals, resolves the audit items, records name/page/column/row and adjudication evidence, then updates truth/CSV hashes | 0 | Stop with freeze status still `DRAFT` if any row is unresolved or a source lacks reuse permission |
| Menu import Option B | One `runReal.ts --option-b` process: configured Haiku primary; configured Sonnet only when the production retry policy selects it; one shared guard across both models; save primary-only and combined scores | 0 until separate spend approval; then at most 32 calls and $1.00 reserved/committed for the run | Runner stops when either cumulative ceiling is reached. A single page at the production `PAGE_TOO_DENSE` terminal state does not receive Sonnet fallback. |
| Surprise Me | Existing Development tests for vegetarian/non-vegetarian/both, budget boundaries, availability/exhaustion, variants, validation and provider-failure behavior; only after benchmark authorization, at most 16 calls / $0.08 | 0 until separate spend approval; then at most 16 calls and $0.08 | Stop at either limit or on any semantic, safety, or accounting discrepancy |
| Cafe review generation | Existing tests for all five ratings, factual grounding/no invented claims, runtime accounting, failure behavior and session limit; no model/prompt change | 0 until separate spend approval; one approved generation capped at $0.05 | Stop on any invented fact, rating-specific failure, unaccounted call, or limit violation |
| Combined live ceiling | Menu import $1.00 + Surprise Me $0.08 + one review-generation call $0.05 | At most **$1.13** total; no call in this task | Requires independent reviewer completion and explicit final spend approval. The Development lifetime ledger is an additional ceiling, not permission to spend. |

Option B follows the production retry rule: attempt 1 uses Haiku; an `EXTRACTION_*` failure at attempt 1 selects Sonnet on the next attempt; other recoverable failures retry the primary first and select Sonnet only from attempt 3 after two attempts. The runner shares one cumulative `RunBudgetGuard` across all primary and fallback calls in that invocation. It writes `primaryOnlyGroups` and combined `groups` into the result JSON.

## Permissions and authorization blockers

- The restaurant-published PDFs for `param-food`, `social-blr`, `annam-odisha`, and `mitra-bhubaneswar` do not include owner confirmation for third-party AI processing. Public availability is not treated as permission to transmit menu content to an external provider.
- The Commons image licenses cover the cited photographs; the second reviewer must still confirm the menu-content reuse basis before any provider call. Attribution and source-hash records must remain attached to the evaluation.
- The government circular is a public rate list. Do not publish or redistribute the assembled benchmark as a public dataset unless the applicable source terms are confirmed.
- The current task authorizes no paid provider calls. Both the independent reviewer’s completion and separate final spending approval are still required.
