# Cafe spreadsheet import: extended menu fields

The deterministic Google Sheets, `.xlsx`, and `.csv` importer keeps the original six-column format:

`Category, Dish Name, Price, Variant, Diet, Description`

It also recognizes these 11 optional columns:

`Course Role, Allergens, Badge, Custom Badge, Minimum People, Maximum People, Serving Note, Available, Variant Minimum People, Variant Maximum People, Variant Serving Note`

The downloadable workbook at `artifacts/reviewmystore/public/downloads/5-STAR-AI-Menu-Template.xlsx` contains all 17 fields (the six original plus 11 optional fields), fictional examples, and an Instructions sheet. Regenerate it with:

```sh
pnpm --filter @workspace/api-server exec node scripts/generateCafeSpreadsheetTemplate.mjs
```

## Safe import behavior

- Spreadsheet values only enter the private draft; import never publishes.
- Blank optional values preserve existing values on matched dishes in both MERGE and REPLACE. New dishes use safe defaults: available, with no badges, allergens, diet, course role, or serving facts.
- Use the authorized dish editor to clear metadata explicitly. A blank spreadsheet cell is never treated as a deletion instruction.
- Valid diet, course role, allergen, badge, availability, and serving values in a deterministic spreadsheet are manager-supplied facts and are saved with the normal import action. The three deprecated confirmation columns (`Diet Confirmed`, `Serving Confirmed`, and `Variant Serving Confirmed`) remain accepted in older files but are ignored and never gate the supplied values.
- A blank allergen cell means no allergen data was supplied. It does not assert that a dish is allergen-free.
- `Available` blank preserves a matched dish; a new dish defaults to available. Yes/No values are validated.
- Repeated rows for one dish require distinct variant labels. MERGE retains unmatched existing variants; REPLACE removes unmatched variants for a matched dish and reports the removal count.
- Dish and variant serving ranges require both whole-number endpoints, from 1 to 50, with minimum no greater than maximum. Variant serving values override dish values when present.
- The imported role values are exactly `STARTER`, `MAIN`, `SIDE`, `BEVERAGE`, and `DESSERT`.
- No AI inference or external model call is used by spreadsheet parsing. AI-generated menu facts still use their separate review safeguards.

## Schema change and release boundary

`custom_badge` is an additive nullable column on `cafe_restaurant_menu_items`. Existing `portion_label` values are retained and continue to round-trip unchanged; they are not copied into either badge field. No Production schema was modified for this feature. A future approved schema rollout must add the nullable column before code that selects/writes it is published. Do not run a Production migration or Publish without separate approval.
