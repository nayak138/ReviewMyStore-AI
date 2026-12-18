import { createHash } from "node:crypto";
import type {
  CafeSurpriseMeCourse,
  CafeSurpriseMeDiet,
  CafeSurpriseMeMealStyle,
  CafeSurpriseMeRequest,
} from "@workspace/api-zod";
import type {
  CafeChefSpecial,
  CafeMenuCategory,
  CafeMenuItem,
  CafeMenuVariant,
} from "@workspace/api-zod";
import type {
  SurpriseCandidate,
  SurpriseCategoryMetadataRow,
  SurpriseItemMetadataRow,
  ParsedCustomRequest,
  CandidateSelection,
} from "./cafeSurpriseMeTypes";

const COURSE_ALIASES: Record<string, CafeSurpriseMeCourse> = {
  starter: "STARTER",
  starters: "STARTER",
  appetizer: "STARTER",
  appetizers: "STARTER",
  entree: "MAIN",
  entrees: "MAIN",
  main: "MAIN",
  mains: "MAIN",
  "main course": "MAIN",
  side: "SIDE",
  sides: "SIDE",
  accompaniment: "SIDE",
  accompaniments: "SIDE",
  beverage: "BEVERAGE",
  beverages: "BEVERAGE",
  drink: "BEVERAGE",
  drinks: "BEVERAGE",
  mocktail: "BEVERAGE",
  mocktails: "BEVERAGE",
  dessert: "DESSERT",
  desserts: "DESSERT",
  sweets: "DESSERT",
  sweet: "DESSERT",
  snack: "STARTER",
  snacks: "STARTER",
};

const ALLERGEN_ALIASES: Record<string, string[]> = {
  "peanut": ["peanut", "peanuts", "groundnut", "groundnuts"],
  "tree nuts": ["tree nut", "tree nuts", "almond", "almonds", "cashew", "cashews", "walnut", "walnuts", "pistachio", "pistachios"],
  "milk": ["milk", "dairy", "butter", "cream", "cheese", "ghee"],
  "egg": ["egg", "eggs"],
  "fish": ["fish"],
  "shellfish": ["shellfish", "prawn", "prawns", "shrimp", "crab", "lobster"],
  "soy": ["soy", "soya"],
  "wheat/gluten": ["wheat", "gluten", "maida", "semolina", "suji", "rava"],
  "sesame": ["sesame", "til"],
  "mustard": ["mustard", "rai", "sarson"],
  "celery": ["celery"],
  "sulphites": ["sulphite", "sulphites", "sulfite", "sulfites"],
};

function canonical(value: string): string {
  return value
    .normalize("NFKC")
    .toLocaleLowerCase("en-IN")
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim()
    .replace(/\s+/g, " ");
}

function stableHash(value: unknown): string {
  return createHash("sha256").update(JSON.stringify(value)).digest("hex");
}

export function categorySourceFingerprint(category: CafeMenuCategory): string {
  return stableHash({
    id: category.id,
    name: canonical(category.name),
  });
}

export function itemSourceFingerprint(
  item: Pick<
    CafeMenuItem,
    | "id"
    | "name"
    | "description"
    | "diet"
    | "allergens"
    | "portionLabel"
    | "available"
  > & {
    variants: Array<Pick<CafeMenuVariant, "id" | "label" | "pricePaise">>;
  },
  category: Pick<CafeMenuCategory, "id" | "name">,
  variant: Pick<CafeMenuVariant, "id" | "label" | "pricePaise"> | null,
): string {
  return stableHash({
    id: item.id,
    categoryId: category.id,
    categoryName: canonical(category.name),
    name: canonical(item.name),
    description: canonical(item.description ?? ""),
    diet: item.diet,
    allergens: [...(item.allergens ?? [])].map(canonical).sort(),
    portionLabel: canonical(item.portionLabel ?? ""),
    available: item.available,
    variants: variant
      ? {
          id: variant.id,
          label: canonical(variant.label),
          pricePaise: variant.pricePaise,
        }
      : [...item.variants]
          .map((entry) => ({
            id: entry.id,
            label: canonical(entry.label),
            pricePaise: entry.pricePaise,
          }))
          .sort((a, b) => a.id.localeCompare(b.id)),
  });
}

export function inferCourse(
  categoryName: string,
  itemName: string,
  confirmedCourse: string | null | undefined,
): CafeSurpriseMeCourse | null {
  if (
    confirmedCourse &&
    ["STARTER", "MAIN", "SIDE", "BEVERAGE", "DESSERT"].includes(confirmedCourse)
  ) {
    return confirmedCourse as CafeSurpriseMeCourse;
  }
  const category = canonical(categoryName);
  const exactCourse = COURSE_ALIASES[category];
  if (exactCourse) return exactCourse;
  const item = canonical(itemName);
  if (/\b(mocktail|beverage|drink|juice|coffee|tea|water)\b/.test(item)) {
    return "BEVERAGE";
  }
  if (/\b(dessert|sweet|ice cream|kulfi|cake|brownie)\b/.test(item)) {
    return "DESSERT";
  }
  if (/\b(starter|appetizer|snack)\b/.test(item)) return "STARTER";
  return null;
}

export function canonicalAllergen(value: string): string | null {
  const normalized = canonical(value);
  for (const [name, aliases] of Object.entries(ALLERGEN_ALIASES)) {
    if (aliases.some((alias) => canonical(alias) === normalized)) return name;
  }
  return null;
}

export function ingredientContainsAllergen(
  ingredient: string,
  allergen: string,
): boolean {
  const normalizedAllergen = canonicalAllergen(allergen);
  return normalizedAllergen
    ? allergenMentioned([ingredient], normalizedAllergen)
    : false;
}

function allergenMentioned(
  values: string[],
  allergen: string,
): boolean {
  const aliases = ALLERGEN_ALIASES[allergen] ?? [allergen];
  return values.some((value) => {
    const normalized = canonical(value);
    return aliases.some((alias) => {
      const target = canonical(alias);
      return normalized === target || normalized.includes(` ${target} `) ||
        normalized.startsWith(`${target} `) || normalized.endsWith(` ${target}`);
    });
  });
}

function rowIsCurrent(
  row: SurpriseItemMetadataRow | undefined,
  item: CafeMenuItem,
  category: CafeMenuCategory,
  variant: CafeMenuVariant | null,
): row is SurpriseItemMetadataRow {
  return Boolean(
    row &&
      row.sourceFingerprint === itemSourceFingerprint(item, category, variant),
  );
}

function activeSpecialPrice(
  item: CafeMenuItem,
  variant: CafeMenuVariant,
  specials: CafeChefSpecial[],
): number | null {
  if (item.variants[0]?.id !== variant.id) return null;
  for (const special of specials) {
    const specialItem = special.items.find((candidate) => candidate.itemId === item.id);
    if (
      special.enabled &&
      new Date(special.startsAt).getTime() <= Date.now() &&
      new Date(special.endsAt).getTime() > Date.now() &&
      Number.isSafeInteger(specialItem?.specialPricePaise) &&
      (specialItem?.specialPricePaise ?? 0) > 0
    ) {
      return specialItem!.specialPricePaise!;
    }
  }
  return null;
}

export function buildPublishedCandidates({
  categories,
  chefSpecials,
  categoryMetadata,
  itemMetadata,
}: {
  categories: CafeMenuCategory[];
  chefSpecials: CafeChefSpecial[];
  categoryMetadata: SurpriseCategoryMetadataRow[];
  itemMetadata: SurpriseItemMetadataRow[];
}): SurpriseCandidate[] {
  const categoryRows = new Map(categoryMetadata.map((row) => [row.categoryId, row]));
  const itemRows = new Map<string, SurpriseItemMetadataRow>();
  for (const row of itemMetadata) {
    itemRows.set(`${row.itemId}:${row.variantId ?? ""}`, row);
  }
  const now = Date.now();
  const activeSpecials = chefSpecials.filter(
    (special) =>
      special.enabled &&
      new Date(special.startsAt).getTime() <= now &&
      new Date(special.endsAt).getTime() > now,
  );
  const result: SurpriseCandidate[] = [];
  for (const category of categories) {
    const categoryRow = categoryRows.get(category.id);
    const currentCategoryRow =
      categoryRow?.sourceFingerprint === categorySourceFingerprint(category)
        ? categoryRow
        : undefined;
    for (const item of category.items) {
      if (!item.available) continue;
      for (const variant of item.variants) {
        if (!Number.isSafeInteger(variant.pricePaise) || variant.pricePaise <= 0) {
          continue;
        }
        const serving = variant.servesPeopleMin != null || variant.servesPeopleMax != null || variant.servingNote != null ? variant : item;
        const min = serving.servesPeopleMin, max = serving.servesPeopleMax;
        const validRange = min != null && max != null && Number.isInteger(min) && Number.isInteger(max) && min >= 1 && min <= max && max <= 50;
        const row = itemRows.get(`${item.id}:${variant.id}`);
        const itemLevelRow = itemRows.get(`${item.id}:`);
        const currentRow =
          rowIsCurrent(row, item, category, variant)
            ? row
            : rowIsCurrent(itemLevelRow, item, category, null)
              ? itemLevelRow
              : undefined;
        const specialPrice = activeSpecialPrice(item, variant, activeSpecials);
        const unitPricePaise = specialPrice ?? variant.pricePaise;
        if (!Number.isSafeInteger(unitPricePaise) || unitPricePaise <= 0) continue;
        result.push({
          item: item as CafeMenuItem,
          category: category as CafeMenuCategory,
          variant: variant as CafeMenuVariant,
          course: item.courseRole ?? null,
          cuisineTags: currentCategoryRow?.cuisineTags ?? [],
          unitPricePaise,
          isChefSpecial: specialPrice !== null,
          verifiedServing:
            currentRow ||
            variant.servesPeopleMin != null ||
            variant.servingNote != null ||
            item.servesPeopleMin != null ||
            item.servingNote != null
              ? {
                  servesPeopleMin:
                    validRange ? min : null,
                  servesPeopleMax:
                    validRange ? max : null,
                  servingNote: serving.servingNote ?? null,
                  ingredientListComplete:
                    currentRow?.ingredientListComplete ?? false,
                  verifiedIngredients: currentRow?.verifiedIngredients ?? [],
                  verifiedAllergenAbsence:
                    currentRow?.verifiedAllergenAbsence ?? [],
                }
              : null,
          ingredientsKnownComplete: currentRow?.ingredientListComplete === true,
        });
      }
    }
  }
  return result;
}

export function tableBudgetPaise(request: CafeSurpriseMeRequest): number {
  const total =
    request.budgetMode === "PER_PERSON"
      ? request.budgetPaise * request.partySize
      : request.budgetPaise;
  if (!Number.isSafeInteger(total) || total <= 0) {
    throw new Error("The requested budget is outside the supported range.");
  }
  return total;
}

function searchable(candidate: SurpriseCandidate): string {
  return canonical(
    [
      candidate.item.name,
      candidate.item.description ?? "",
      candidate.category.name,
      candidate.variant.label,
      candidate.course ?? "",
      ...candidate.cuisineTags,
    ].join(" "),
  );
}

function dishTextMatchesExclusion(
  candidate: SurpriseCandidate,
  term: string,
): boolean {
  const normalizedTerm = canonical(term);
  if (!normalizedTerm) return false;
  const dishText = canonical(
    [
      candidate.item.name,
      candidate.item.description ?? "",
      candidate.variant.label,
    ].join(" "),
  );
  const alternatives = [normalizedTerm];
  if (normalizedTerm.length > 4 && normalizedTerm.endsWith("s")) {
    alternatives.push(normalizedTerm.slice(0, -1));
  }
  return alternatives.some((value) => dishText.includes(value));
}

function termMatches(candidate: SurpriseCandidate, term: string): boolean {
  const normalizedTerm = canonical(term);
  if (!normalizedTerm) return false;
  const text = searchable(candidate);
  const alternatives = [normalizedTerm];
  if (normalizedTerm.length > 4 && normalizedTerm.endsWith("s")) {
    alternatives.push(normalizedTerm.slice(0, -1));
  }
  if (normalizedTerm === "bread" || normalizedTerm === "breads") {
    alternatives.push("naan", "roti", "paratha", "kulcha", "chapati");
  }
  return alternatives.some((value) => text.includes(value));
}

function compatibleDiet(
  candidate: SurpriseCandidate,
  diet: CafeSurpriseMeDiet,
): boolean {
  if (!candidate.item.dietConfirmed || !candidate.item.available) return false;
  const type = candidate.item.diet;
  if (diet === "VEG") return type === "VEG" || type === "VEGAN";
  if (diet === "NON_VEG") {
    return type === "NON_VEG" || type === "VEG" || type === "VEGAN";
  }
  return type === "NON_VEG" || type === "VEG" || type === "VEGAN";
}

function courseMatchesStyle(
  candidate: SurpriseCandidate,
  style: CafeSurpriseMeMealStyle,
): boolean {
  if (style === "SNACKS") {
    return candidate.course === "STARTER" || candidate.course === "SIDE";
  }
  if (style === "BEVERAGES") return candidate.course === "BEVERAGE";
  return true;
}

export function parseFallbackCustomRequest(
  raw: string,
  candidates: SurpriseCandidate[],
  partySize = 1,
): ParsedCustomRequest {
  const text = raw.normalize("NFKC").replace(/[\u0000-\u001f\u007f]/g, " ").slice(0, 300).trim();
  if (!text) {
    return {
      requiredTerms: [],
      excludedTerms: [],
      softPreferences: [],
      unsupportedExplicit: [],
      requestedCounts: [],
      onlyTerms: [],
      unresolved: [],
    };
  }

  const lower = text.toLocaleLowerCase("en-IN");
  const result: ParsedCustomRequest = {
    requiredTerms: [],
    excludedTerms: [],
    softPreferences: [],
    unsupportedExplicit: [],
    requestedCounts: [],
    onlyTerms: [],
    unresolved: [],
  };
  const knownTerms = new Set<string>();
  for (const candidate of candidates) {
    knownTerms.add(candidate.category.name);
    knownTerms.add(candidate.item.name);
    knownTerms.add(candidate.variant.label);
    for (const tag of candidate.cuisineTags) knownTerms.add(tag);
    if (candidate.course) knownTerms.add(candidate.course.toLocaleLowerCase("en"));
  }

  for (const match of lower.matchAll(/\b(?:no|without|exclude|avoid)\s+([\p{L}\p{N}][\p{L}\p{N} -]{0,34})/gu)) {
    const term = match[1].split(/\b(?:and|but|with|for|please|include|add|need|want)\b|[;,.]/)[0]?.trim();
    if (term) result.excludedTerms.push(term);
  }
  for (const match of lower.matchAll(/(?:^|[;,]\s*|\b(?:include|add|need|want)\s+)(one|two|three|[1-9]\d?)\s+([\p{L}\p{N}][\p{L}\p{N} -]{0,30})/gu)) {
    const count = match[1] === "one" ? 1 : match[1] === "two" ? 2 : match[1] === "three" ? 3 : Number(match[1]);
    const term = match[2].split(/\b(?:and|but|with|for|please|only|more|prefer)\b|[;,.]/)[0]?.trim();
    if (term && Number.isSafeInteger(count) && count <= 12) {
      result.requestedCounts.push({ term, quantity: count });
      result.requiredTerms.push(term);
    }
  }
  if (/\bdesserts?\s+for\s+(?:everyone|all|each|the\s+table)\b/.test(lower)) {
    const qty = Math.max(1, Math.min(12, partySize));
    result.requestedCounts.push({ term: "dessert", quantity: qty });
    result.requiredTerms.push("dessert");
  }
  for (const match of lower.matchAll(/\bonly\s+([\p{L}\p{N}][\p{L}\p{N} -]{0,30})/gu)) {
    const term = match[1].split(/\b(?:and|but|with|please|include|add|need|want)\b|[;,.]/)[0]?.trim();
    if (term) {
      const norm = canonical(term);
      const isAccompanimentSwap =
        (norm === "bread" || norm === "breads" || norm === "rice") &&
        result.excludedTerms.length > 0;
      if (isAccompanimentSwap) {
        result.requiredTerms.push(norm);
      } else {
        result.onlyTerms.push(term);
      }
    }
  }
  for (const match of lower.matchAll(/\b(?:more|prefer|preferably)\s+([\p{L}\p{N}][\p{L}\p{N} -]{0,30})/gu)) {
    const term = match[1].split(/\b(?:and|but|with|please|include|add|need|want|only)\b|[;,.]/)[0]?.trim();
    if (term) result.softPreferences.push(term);
  }

  const supportedSoftPhrases = [
    "light", "less spicy", "mild", "not too spicy", "less oily",
    "more starters", "fewer mains", "more desserts", "less rice",
  ];
  for (const phrase of supportedSoftPhrases) {
    if (lower.includes(phrase) && !result.softPreferences.includes(phrase)) {
      result.softPreferences.push(phrase);
    }
  }

  const matchedKnownTerms = [...knownTerms].filter((term) => {
    const normalized = canonical(term);
    return normalized.length > 2 && lower.includes(normalized);
  });
  result.requiredTerms.push(...matchedKnownTerms);
  result.requiredTerms = [...new Set(result.requiredTerms.map((term) => canonical(term)))];
  result.excludedTerms = [...new Set(result.excludedTerms.map((term) => canonical(term)))];
  result.onlyTerms = [...new Set(result.onlyTerms.map((term) => canonical(term)))];
  result.softPreferences = [...new Set(result.softPreferences.map((term) => canonical(term)))];

  const explicitMarker = /\b(no|without|exclude|avoid|only|include|add|need|must|exactly)\b/.test(lower);
  if (
    explicitMarker &&
    result.excludedTerms.length === 0 &&
    result.onlyTerms.length === 0 &&
    result.requestedCounts.length === 0 &&
    result.requiredTerms.length === 0
  ) {
    result.unsupportedExplicit.push(text);
  }
  if (
    !explicitMarker &&
    result.requiredTerms.length === 0 &&
    result.softPreferences.length === 0
  ) {
    result.unresolved.push(text);
  }
  return result;
}

const STRUCTURED_ENUM_TERMS = new Set([
  "veg",
  "vegetarian",
  "non veg",
  "non vegetarian",
  "both",
  "full meal",
  "snacks",
  "beverages",
  "anything",
]);

export function parseAiCustomRequest(
  ai: ParsedCustomRequest,
  deterministic: ParsedCustomRequest,
  rawCustomRequest = "",
): ParsedCustomRequest {
  if (!rawCustomRequest.trim()) {
    return {
      requiredTerms: [],
      excludedTerms: [],
      softPreferences: [],
      unsupportedExplicit: [],
      requestedCounts: [],
      onlyTerms: [],
      unresolved: [],
    };
  }
  const keepTerm = (term: string) => {
    const norm = canonical(term);
    return norm.length > 0 && !STRUCTURED_ENUM_TERMS.has(norm);
  };
  const requiredTerms = new Set(ai.requiredTerms.map(canonical).filter(keepTerm));
  const excludedTerms = new Set(ai.excludedTerms.map(canonical).filter(keepTerm));
  for (const term of deterministic.requiredTerms) requiredTerms.add(canonical(term));
  for (const term of deterministic.excludedTerms) excludedTerms.add(canonical(term));
  const aiCounts = new Map(ai.requestedCounts.map((entry) => [canonical(entry.term), entry.quantity]));
  for (const count of deterministic.requestedCounts) {
    aiCounts.set(canonical(count.term), Math.max(count.quantity, aiCounts.get(canonical(count.term)) ?? 0));
  }
  const aiInterpreted =
    requiredTerms.size > 0 ||
    excludedTerms.size > 0 ||
    ai.softPreferences.length > 0 ||
    ai.requestedCounts.length > 0 ||
    ai.onlyTerms.length > 0 ||
    ai.unsupportedExplicit.length > 0;
  return {
    requiredTerms: [...requiredTerms],
    excludedTerms: [...excludedTerms],
    softPreferences: [...new Set([...ai.softPreferences, ...deterministic.softPreferences].map(canonical).filter(keepTerm))],
    unsupportedExplicit: [...new Set([...ai.unsupportedExplicit, ...deterministic.unsupportedExplicit])],
    requestedCounts: [...aiCounts].map(([term, quantity]) => ({ term, quantity })),
    onlyTerms: [...new Set([...ai.onlyTerms, ...deterministic.onlyTerms].map(canonical).filter(keepTerm))],
    unresolved: [
      ...new Set([
        ...ai.unresolved,
        ...(aiInterpreted ? [] : deterministic.unresolved),
      ]),
    ],
  };
}

export function filterEligibleCandidates({
  candidates,
  settings,
  request,
  intent,
}: {
  candidates: SurpriseCandidate[];
  settings: {
    excludedCategoryIds: string[];
    excludedItemIds: string[];
  };
  request: CafeSurpriseMeRequest;
  intent: ParsedCustomRequest;
}): { candidates: SurpriseCandidate[]; unresolved: string[] } {
  const unresolved = [...intent.unsupportedExplicit, ...intent.unresolved];
  for (const allergen of request.allergenExclusions) {
    if (!canonicalAllergen(allergen)) unresolved.push(`Unsupported allergen label: ${allergen}`);
  }
  const safeAllergens = request.allergenExclusions
    .map(canonicalAllergen)
    .filter((value): value is string => Boolean(value));
  for (const allergen of safeAllergens) {
    if (
      candidates.length > 0 &&
      !candidates.some(
        (candidate) =>
          candidate.verifiedServing?.verifiedAllergenAbsence.some(
            (value) => canonicalAllergen(value) === allergen,
          ) ||
          (candidate.ingredientsKnownComplete &&
            !allergenMentioned(
              candidate.verifiedServing?.verifiedIngredients ?? [],
              allergen,
            )),
      )
    ) {
      unresolved.push(
        `Staff-verified allergen information is required for ${allergen}.`,
      );
    }
  }
  const allCustomExcludedVerified = intent.excludedTerms.length === 0 ||
    candidates.some((candidate) => candidate.ingredientsKnownComplete);
  if (intent.excludedTerms.length > 0 && !allCustomExcludedVerified) {
    unresolved.push("Staff-verified ingredient lists are required for the requested ingredient exclusions.");
  }

  const filtered = candidates.filter((candidate) => {
    if (settings.excludedCategoryIds.includes(candidate.category.id)) return false;
    if (settings.excludedItemIds.includes(candidate.item.id)) return false;
    if (!compatibleDiet(candidate, request.diet)) return false;
    if (!courseMatchesStyle(candidate, request.mealStyle)) return false;

    if (safeAllergens.length > 0) {
      for (const allergen of safeAllergens) {
        if (allergenMentioned(candidate.item.allergens ?? [], allergen)) return false;
        const verifiedAbsence =
          candidate.verifiedServing?.verifiedAllergenAbsence.some(
            (value) => canonicalAllergen(value) === allergen,
          ) ?? false;
        const completeListAbsence =
          candidate.ingredientsKnownComplete &&
          !allergenMentioned(candidate.verifiedServing?.verifiedIngredients ?? [], allergen);
        if (!verifiedAbsence && !completeListAbsence) return false;
      }
    }

    for (const term of intent.excludedTerms) {
      if (!candidate.ingredientsKnownComplete) return false;
      const presentInVerifiedIngredients =
        candidate.verifiedServing?.verifiedIngredients.some((value) =>
          canonical(value).includes(canonical(term)),
        ) ?? false;
      if (presentInVerifiedIngredients || dishTextMatchesExclusion(candidate, term)) return false;
    }
    if (intent.onlyTerms.length > 0 && !intent.onlyTerms.some((term) => termMatches(candidate, term))) {
      return false;
    }
    return true;
  });

  for (const required of intent.requiredTerms) {
    if (!filtered.some((candidate) => termMatches(candidate, required))) {
      unresolved.push(`We could not verify the requested menu item or category: ${required}.`);
    }
  }
  for (const count of intent.requestedCounts) {
    if (!filtered.some((candidate) => termMatches(candidate, count.term))) {
      unresolved.push(`We could not verify the requested quantity for: ${count.term}.`);
    }
  }
  return { candidates: filtered, unresolved: [...new Set(unresolved)] };
}

export function candidateMatchesRequest(
  candidate: SurpriseCandidate,
  term: string,
): boolean {
  return termMatches(candidate, term);
}

export function calculateQuantity(
  candidate: SurpriseCandidate,
  partySize: number,
  requestedCount?: number,
): number {
  if (requestedCount) return Math.min(12, requestedCount);
  const serves = candidate.verifiedServing?.servesPeopleMin;
  if (Number.isSafeInteger(serves) && (serves ?? 0) > 0) {
    return Math.max(1, Math.min(12, Math.ceil(partySize / serves!)));
  }
  return 1;
}

export function selectionCombinationDigest(
  selections: CandidateSelection[],
): string {
  const canonicalSelection = [...selections]
    .map(({itemId}) => ({ itemId }))
    .sort((a, b) => a.itemId.localeCompare(b.itemId));
  return createHash("sha256").update(JSON.stringify(canonicalSelection)).digest("hex");
}

export function candidateGuestGroup(
  candidate: SurpriseCandidate,
  request: CafeSurpriseMeRequest,
): "ALL" | "VEG" | "NON_VEG" {
  if (request.diet !== "BOTH") return "ALL";
  if (candidate.course === "MAIN") {
    return candidate.item.diet === "NON_VEG" ? "NON_VEG" : "VEG";
  }
  return candidate.item.diet === "NON_VEG" ? "NON_VEG" : "ALL";
}

function servingTarget(
  candidate: SurpriseCandidate,
  request: CafeSurpriseMeRequest,
): number {
  if (request.diet !== "BOTH" || request.mealStyle === "BEVERAGES") {
    return request.partySize;
  }
  if (candidate.course === "MAIN") {
    return candidate.item.diet === "NON_VEG"
      ? request.nonVegGuestCount ?? request.partySize
      : request.vegGuestCount ?? request.partySize;
  }
  return candidate.item.diet === "NON_VEG"
    ? request.nonVegGuestCount ?? request.partySize
    : request.partySize;
}

export function calculateCandidateQuantity(
  candidate: SurpriseCandidate,
  request: CafeSurpriseMeRequest,
  requestedCount?: number,
): number {
  const requiredForServing = calculateQuantity(
    candidate,
    servingTarget(candidate, request),
  );
  if (requestedCount === undefined) return requiredForServing;
  if (candidate.course === "MAIN") {
    return Math.max(requiredForServing, requestedCount);
  }
  return requestedCount;
}

function hasDietCoverage(
  candidates: SurpriseCandidate[],
  selections: CandidateSelection[],
  request: CafeSurpriseMeRequest,
): boolean {
  const byId = new Map(candidates.map((candidate) => [`${candidate.item.id}:${candidate.variant.id}`, candidate]));
  const selected = selections
    .map((selection) => byId.get(`${selection.itemId}:${selection.variantId}`))
    .filter((candidate): candidate is SurpriseCandidate => Boolean(candidate));
  const includesVeg = selected.some((candidate) => candidate.item.diet === "VEG" || candidate.item.diet === "VEGAN");
  const includesNonVeg = selected.some((candidate) => candidate.item.diet === "NON_VEG");
  if (request.diet === "BOTH") {
    if (request.mealStyle === "BEVERAGES") return selected.length > 0 && !includesNonVeg;
    if (request.mealStyle === "FULL_MEAL") {
      return selected.some((candidate) => candidate.course === "MAIN" &&
        (candidate.item.diet === "VEG" || candidate.item.diet === "VEGAN")) &&
        selected.some((candidate) => candidate.course === "MAIN" && candidate.item.diet === "NON_VEG");
    }
    if (request.mealStyle === "ANYTHING") {
      const menuHasVegMain = candidates.some((candidate) =>
        candidate.course === "MAIN" && (candidate.item.diet === "VEG" || candidate.item.diet === "VEGAN"),
      );
      const menuHasNonVegMain = candidates.some((candidate) =>
        candidate.course === "MAIN" && candidate.item.diet === "NON_VEG",
      );
      const vegOk = menuHasVegMain
        ? selected.some((candidate) => candidate.course === "MAIN" && (candidate.item.diet === "VEG" || candidate.item.diet === "VEGAN"))
        : includesVeg;
      const nonVegOk = menuHasNonVegMain
        ? selected.some((candidate) => candidate.course === "MAIN" && candidate.item.diet === "NON_VEG")
        : includesNonVeg;
      return vegOk && nonVegOk;
    }
    return includesVeg && includesNonVeg;
  }
  if (request.diet === "NON_VEG") {
    if (request.mealStyle === "BEVERAGES") return selected.length > 0;
    if (request.mealStyle === "FULL_MEAL") {
      return selected.some((candidate) => candidate.course === "MAIN" && candidate.item.diet === "NON_VEG");
    }
    return includesNonVeg;
  }
  return selected.length > 0 && selected.every((candidate) => candidate.item.diet === "VEG" || candidate.item.diet === "VEGAN");
}

function hasMealStyleCoverage(
  candidates: SurpriseCandidate[],
  selections: CandidateSelection[],
  style: CafeSurpriseMeMealStyle,
): boolean {
  if (style !== "FULL_MEAL") return true;
  const byId = new Map(
    candidates.map((candidate) => [
      `${candidate.item.id}:${candidate.variant.id}`,
      candidate,
    ]),
  );
  const selected = selections
    .map((selection) =>
      byId.get(`${selection.itemId}:${selection.variantId}`)?.course ?? null,
    )
    .filter((course): course is CafeSurpriseMeCourse => course !== null);
  return selected.includes("MAIN") && selected.some((course) => course !== "MAIN");
}

function customConstraintsSatisfied(
  candidates: SurpriseCandidate[],
  selections: CandidateSelection[],
  intent: ParsedCustomRequest,
): boolean {
  const byId = new Map(candidates.map((candidate) => [`${candidate.item.id}:${candidate.variant.id}`, candidate]));
  const selected = selections
    .map((selection) => byId.get(`${selection.itemId}:${selection.variantId}`))
    .filter((candidate): candidate is SurpriseCandidate => Boolean(candidate));
  if (!selected.length) return false;
  if (
    intent.requiredTerms.some(
      (term) => !selected.some((candidate) => termMatches(candidate, term)),
    )
  ) return false;
  if (
    intent.onlyTerms.length > 0 &&
    selected.some(
      (candidate) => !intent.onlyTerms.some((term) => termMatches(candidate, term)),
    )
  ) return false;
  if (
    intent.excludedTerms.some((term) =>
      selected.some((candidate) => {
        const ingredients = candidate.verifiedServing?.verifiedIngredients ?? [];
        return !candidate.ingredientsKnownComplete ||
          ingredients.some((ingredient) => canonical(ingredient).includes(canonical(term))) ||
          dishTextMatchesExclusion(candidate, term);
      }),
    )
  ) return false;
  for (const count of intent.requestedCounts) {
    const total = selections.reduce((sum, selection) => {
      const candidate = byId.get(`${selection.itemId}:${selection.variantId}`);
      return sum + (candidate && termMatches(candidate, count.term) ? selection.quantity : 0);
    }, 0);
    if (total < count.quantity) return false;
  }
  return true;
}

export function validateSelections({
  candidates,
  selections,
  request,
  budgetPaise,
  intent,
  previousItemIds = [],
  seenCombinationDigests = [],
}: {
  candidates: SurpriseCandidate[];
  selections: CandidateSelection[];
  request: CafeSurpriseMeRequest;
  budgetPaise: number;
  intent: ParsedCustomRequest;
  previousItemIds?: string[];
  seenCombinationDigests?: string[];
}): { valid: boolean; subtotalPaise: number; reason: string | null } {
  if (selections.length === 0 || selections.length > 12) {
    return {
      valid: false,
      subtotalPaise: 0,
      reason: "empty_or_too_many_items",
    };
  }
  const lookup = new Map(
    candidates.map((candidate) => [
      `${candidate.item.id}:${candidate.variant.id}`,
      candidate,
    ]),
  );
  if (
    request.diet === "BOTH" &&
    (!Number.isSafeInteger(request.vegGuestCount) ||
      !Number.isSafeInteger(request.nonVegGuestCount) ||
      (request.vegGuestCount ?? 0) < 1 ||
      (request.nonVegGuestCount ?? 0) < 1 ||
      request.vegGuestCount! + request.nonVegGuestCount! !== request.partySize)
  ) {
    return { valid: false, subtotalPaise: 0, reason: "invalid_groups" };
  }
  const seen = new Set<string>();
  let subtotalPaise = 0;
  for (const selection of selections) {
    const key = `${selection.itemId}:${selection.variantId}`;
    const candidate = lookup.get(key);
    if (
      !candidate ||
      seen.has(candidate.item.id) ||
      !Number.isSafeInteger(selection.quantity) ||
      selection.quantity < 1 ||
      selection.quantity > 12
    ) {
      return {
        valid: false,
        subtotalPaise: 0,
        reason: "invalid_item_or_quantity",
      };
    }
    const requestedCount = intent.requestedCounts.find((count) =>
      termMatches(candidate, count.term),
    )?.quantity;
    const expectedQuantity = calculateCandidateQuantity(
      candidate,
      request,
      requestedCount,
    );
    if (request.allergenExclusions.length) {
      const checked = filterEligibleCandidates({
        candidates: [candidate],
        request,
        intent,
        settings: { excludedCategoryIds: [], excludedItemIds: [] },
      });
      if (
        !checked.candidates.length ||
        request.allergenExclusions.some((a) => !canonicalAllergen(a))
      )
        return { valid: false, subtotalPaise, reason: "allergen_not_verified" };
    }
    if (
      !Number.isSafeInteger(candidate.unitPricePaise) ||
      candidate.unitPricePaise <= 0 ||
      !compatibleDiet(candidate, request.diet) ||
      !courseMatchesStyle(candidate, request.mealStyle) ||
      (candidate.course === "MAIN"
        ? selection.quantity > expectedQuantity ||
          selection.quantity < (requestedCount ?? 1)
        : selection.quantity !== expectedQuantity)
    ) {
      return {
        valid: false,
        subtotalPaise: 0,
        reason: "invalid_item_or_quantity",
      };
    }
    seen.add(candidate.item.id);
    const lineTotal = candidate.unitPricePaise * selection.quantity;
    if (!Number.isSafeInteger(lineTotal)) {
      return { valid: false, subtotalPaise: 0, reason: "invalid_line_total" };
    }
    subtotalPaise += lineTotal;
    if (!Number.isSafeInteger(subtotalPaise) || subtotalPaise > budgetPaise) {
      return { valid: false, subtotalPaise, reason: "over_budget" };
    }
  }

  const totals = mainCoverage(
    selections.map((s) => {
      const c = lookup.get(`${s.itemId}:${s.variantId}`)!;
      return {
        c,
        q: s.quantity,
        minimum:
          intent.requestedCounts.find((x) => termMatches(c, x.term))
            ?.quantity ?? 1,
      };
    }),
    request,
  );
  if (
    totals.some(
      (g) =>
        (!g.unknown && g.served < g.target) ||
        g.served - g.removable >= g.target,
    )
  ) {
    return { valid: false, subtotalPaise, reason: "invalid_item_or_quantity" };
  }
  if (!hasDietCoverage(candidates, selections, request)) {
    return { valid: false, subtotalPaise, reason: "diet_not_satisfied" };
  }
  if (!hasMealStyleCoverage(candidates, selections, request.mealStyle)) {
    return { valid: false, subtotalPaise, reason: "meal_style_not_satisfied" };
  }
  if (!customConstraintsSatisfied(candidates, selections, intent)) {
    return {
      valid: false,
      subtotalPaise,
      reason: "custom_constraints_not_satisfied",
    };
  }
  if (previousItemIds.length > 0) {
    const prior = new Set(previousItemIds);
    const changed = selections.filter(
      (selection) => !prior.has(selection.itemId),
    ).length;
    const threshold = Math.max(
      1,
      Math.ceil(Math.min(previousItemIds.length, selections.length) / 3),
    );
    if (changed < threshold || previousItemIds.every((id) => seen.has(id))) {
      return {
        valid: false,
        subtotalPaise,
        reason: "not_meaningfully_different",
      };
    }
  }
  if (seenCombinationDigests.includes(selectionCombinationDigest(selections))) {
    return { valid: false, subtotalPaise, reason: "combination_already_seen" };
  }
  return { valid: true, subtotalPaise, reason: null };
}

// One main portion belongs to exactly one dietary group. Shared sides never
// contribute to either main total. Unknown portions are suggestions, not proof.
function mainCoverage(
  lines: { c: SurpriseCandidate; q: number; minimum: number }[],
  request: CafeSurpriseMeRequest,
) {
  const groups = new Map<
    string,
    { target: number; served: number; unknown: boolean; removable: number }
  >();
  for (const { c, q, minimum } of lines) {
    if (c.course !== "MAIN") continue;
    const key = candidateGuestGroup(c, request);
    const group = groups.get(key) ?? {
      target: servingTarget(c, request),
      served: 0,
      unknown: false,
      removable: Infinity,
    };
    const size = c.verifiedServing?.servesPeopleMin ?? 0;
    if (!size) group.unknown = true;
    group.served += size * q;
    if (q > minimum) group.removable = Math.min(group.removable, size);
    groups.set(key, group);
  }
  return [...groups.values()];
}

export function hasConfirmedPortionCoverage(
  candidates: SurpriseCandidate[],
  selections: CandidateSelection[],
  request: CafeSurpriseMeRequest,
  intent?: ParsedCustomRequest,
): boolean {
  const lookup = new Map(candidates.map((c) => [c.variant.id, c]));
  const lines = [];
  for (const s of selections) {
    const c = lookup.get(s.variantId);
    const size = c?.verifiedServing?.servesPeopleMin;
    if (
      !c ||
      c.item.id !== s.itemId ||
      !size ||
      size < 1 ||
      !Number.isInteger(size) ||
      !Number.isInteger(s.quantity) ||
      s.quantity < 1 ||
      s.quantity > 12
    )
      return false;
    const count = intent?.requestedCounts.find((r) =>
      termMatches(c, r.term),
    )?.quantity;
    if (
      c.course !== "MAIN" &&
      size * s.quantity < (count ?? servingTarget(c, request))
    )
      return false;
    lines.push({ c, q: s.quantity, minimum: count ?? 1 });
  }
  if (
    request.diet === "BOTH" &&
    request.mealStyle === "FULL_MEAL" &&
    !lines.some(
      ({ c }) =>
        c.course !== "MAIN" && candidateGuestGroup(c, request) === "ALL",
    )
  )
    return false;
  return (
    lines.length > 0 &&
    hasDietCoverage(candidates, selections, request) &&
    hasMealStyleCoverage(candidates, selections, request.mealStyle) &&
    mainCoverage(lines, request).every((g) => g.served >= g.target)
  );
}

export type PlannerInput = {
  candidates: SurpriseCandidate[];
  request: CafeSurpriseMeRequest;
  settings: {
    preferCategoryDiversity: boolean;
    prioritizeChefSpecials: boolean;
  };
  intent: ParsedCustomRequest;
  budgetPaise: number;
  previousItemIds: string[];
  seenCombinationDigests?: string[];
  seed: string;
  preferred?: CandidateSelection[] | null;
  diagnostics?: { limited: boolean; evaluated: number };
};

// Streaming beam: every affordable menu variant is visited, not just prompt
// candidates. Keep cheap prefixes alongside high-scoring ones for tight budgets.
export function deterministicFallbackSelections(
  input: PlannerInput,
): CandidateSelection[] | null {
  const {
    request,
    settings,
    intent,
    budgetPaise,
    previousItemIds,
    candidates,
    diagnostics,
  } = input;
  const required = [
    ...new Set([
      ...intent.requiredTerms,
      ...intent.requestedCounts.map((x) => x.term),
    ]),
  ];
  const prior = new Set(previousItemIds);
  const preferred = new Set(input.preferred?.map((s) => s.variantId));
  const full = request.mealStyle === "FULL_MEAL";
  const mixed = request.diet === "BOTH";
  const width = Math.max(
    12,
    Math.min(220, Math.floor(18000 / Math.max(1, candidates.length))),
  );
  const menu = candidates
    .filter(
      (c) =>
        compatibleDiet(c, request.diet) &&
        courseMatchesStyle(c, request.mealStyle) &&
        c.unitPricePaise > 0 &&
        c.unitPricePaise <= budgetPaise,
    )
    .map((c) => ({
      c,
      group: candidateGuestGroup(c, request),
      target: servingTarget(c, request),
      size: c.verifiedServing?.servesPeopleMin ?? 0,
      count: intent.requestedCounts.find((x) => termMatches(c, x.term))
        ?.quantity,
      soft: intent.softPreferences.filter((term) => termMatches(c, term)),
      matches: required.filter((term) => termMatches(c, term)),
      hash: stableHash([input.seed, c.item.id, c.variant.id]),
    }))
    .sort(
      (a, b) =>
        Number(b.c.course === "MAIN") - Number(a.c.course === "MAIN") ||
        b.matches.length - a.matches.length ||
        Number(prior.has(a.c.item.id)) - Number(prior.has(b.c.item.id)) ||
        a.c.unitPricePaise - b.c.unitPricePaise ||
        a.hash.localeCompare(b.hash),
    );
  type Line = (typeof menu)[number] & { q: number };
  type Plan = { lines: Line[]; cost: number; rank: number[] };
  const compare = (a: Plan, b: Plan) => {
    for (let i = 0; i < a.rank.length; i++)
      if (a.rank[i] !== b.rank[i]) return b.rank[i] - a.rank[i];
    return 0;
  };
  const empty: Plan = { lines: [], cost: 0, rank: [] };
  let beam: Plan[] = [];
  let best: Plan | undefined;
  const asSelections = (p: Plan) =>
    p.lines.map(({ c, q }) => ({
      itemId: c.item.id,
      variantId: c.variant.id,
      quantity: q,
    }));
  const representatives = ["VEG", "NON_VEG"].flatMap(
    (d) =>
      menu.find(
        ({ c }) =>
          c.course === "MAIN" &&
          (c.item.diet === "NON_VEG") === (d === "NON_VEG"),
      )?.c ?? [],
  );
  for (const entry of menu) {
    const { c, size, target, group, count, matches } = entry;
    const main = c.course === "MAIN";
    const next = [...beam];
    for (const base of [empty, ...beam]) {
      if (
        base.lines.length >= 12 ||
        base.lines.some((l) => l.c.item.id === c.item.id)
      )
        continue;
      const needed = matches.some(
        (t) => !base.lines.some((l) => l.matches.includes(t)),
      );
      const same = base.lines.filter(
        (l) => l.c.course === c.course && l.group === group,
      );
      const capacity = same.reduce((n, l) => n + l.size * l.q, 0);
      if (
        !needed &&
        (main
          ? capacity >= target ||
            same.some((l) => !l.size) ||
            (!size && same.length > 0)
          : same.length > 0)
      )
        continue;
      if (
        !main &&
        !needed &&
        full &&
        (c.course === "BEVERAGE" || c.course === "DESSERT") &&
        base.lines.some(
          (l) => l.c.course === "BEVERAGE" || l.c.course === "DESSERT",
        )
      )
        continue;
      if (
        !main &&
        !needed &&
        (full
          ? !c.course ||
            base.lines.filter((l) => l.c.course !== "MAIN").length >= 3
          : base.lines.length >= (mixed ? 2 : 1))
      )
        continue;
      if (full && !main && !base.lines.some((l) => l.c.course === "MAIN"))
        continue;
      const maxQ =
        main && size
          ? Math.max(count ?? 1, Math.ceil((target - capacity) / size))
          : calculateCandidateQuantity(c, request, count);
      for (let q = main ? (count ?? 1) : maxQ; q <= Math.min(12, maxQ); q++) {
        const cost = base.cost + q * c.unitPricePaise;
        if (cost > budgetPaise) break;
        if (diagnostics) diagnostics.evaluated++;
        const lines = [...base.lines, { ...entry, q }];
        // A new main must add necessary coverage, unless explicitly requested.
        if (
          main &&
          same.length &&
          [...same, entry].some(
            (l) => !l.matches.length && capacity + size * q - l.size >= target,
          )
        )
          continue;
        const totals = mainCoverage(
          lines.map((l) => ({ ...l, minimum: l.count ?? 1 })),
          request,
        );
        if (totals.some((g) => g.served - g.removable >= g.target)) continue;
        const mains = lines.filter((l) => l.c.course === "MAIN");
        const roles = new Set(lines.map((l) => l.c.course));
        const distinct = new Set(lines.flatMap((l) => l.matches)).size;
        const verified =
          lines.every((l) => l.size > 0) &&
          (!full ||
            !mixed ||
            lines.every((l) => l.c.course === "MAIN") ||
            lines.some((l) => l.c.course !== "MAIN" && l.group === "ALL"));
        const coverage = totals.reduce(
          (n, g) => n + Math.min(g.served, g.target),
          0,
        );
        const excess = totals.reduce(
          (n, g) => n + Math.max(0, g.served - g.target),
          0,
        );
        const balance = full
          ? Number(roles.has("SIDE")) * 3 +
            Number(roles.has("STARTER")) * 2 +
            Number(roles.has("BEVERAGE") || roles.has("DESSERT"))
          : Number(mains.length > 0 && request.mealStyle === "ANYTHING");
        const variety = Math.min(
          mains.length,
          Math.ceil(request.partySize / 2) + (mixed ? 1 : 0),
          4,
        );
        const distance = Math.max(
          0,
          budgetPaise * 80 - cost * 100,
          cost * 100 - budgetPaise * 95,
        );
        const flavor = new Set(lines.flatMap((l) => l.soft)).size;
        const requestedMainCoverage =
          request.diet === "NON_VEG"
            ? Math.min(
                request.partySize,
                mains
                  .filter((l) => l.c.item.diet === "NON_VEG")
                  .reduce((n, l) => n + l.size * l.q, 0),
              )
            : 0;
        const plan = {
          lines,
          cost,
          rank: [
            distinct,
            Number(verified),
            coverage,
            flavor,
            requestedMainCoverage,
            balance,
            variety,
            -excess,
            -lines.length,
            settings.preferCategoryDiversity
              ? new Set(lines.map((l) => l.c.category.id)).size
              : 0,
            settings.prioritizeChefSpecials
              ? lines.filter((l) => l.c.isChefSpecial).length
              : 0,
            -distance,
            lines.filter((l) => preferred.has(l.c.variant.id)).length,
            -cost,
          ],
        };
        next.push(plan);
        if (
          distinct < required.length ||
          (full && (!balance || !mains.length)) ||
          (best && compare(plan, best) >= 0)
        )
          continue;
        if (
          validateSelections({
            ...input,
            candidates: [...lines.map((l) => l.c), ...representatives],
            selections: asSelections(plan),
          }).valid
        )
          best = plan;
      }
    }
    if (next.length <= width) {
      beam = next;
      continue;
    }
    if (diagnostics) diagnostics.limited = true;
    next.sort(compare);
    const keep = new Set(next.slice(0, Math.floor(width / 2)));
    const keys = new Set<string>();
    for (const p of next.sort((a, b) => a.cost - b.cost)) {
      const key = p.lines
        .map(
          (l) =>
            `${l.c.course}:${l.group}:${l.size * l.q}:${l.matches.join(",")}`,
        )
        .sort()
        .join("|");
      if (!keys.has(key)) {
        keys.add(key);
        keep.add(p);
      }
      if (keep.size >= width) break;
    }
    beam = [...keep];
  }
  return best ? asSelections(best) : null;
}

export function normalizeAiSelections(
  value: unknown,
  candidates: SurpriseCandidate[],
): CandidateSelection[] | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const items = (value as { items?: unknown }).items;
  if (!Array.isArray(items) || items.length > 12) return null;
  const result: CandidateSelection[] = [];
  for (const item of items) {
    if (!item || typeof item !== "object" || Array.isArray(item)) return null;
    const row = item as Record<string, unknown>;
    if (
      !Number.isSafeInteger(row.candidateIndex) ||
      (row.candidateIndex as number) < 0 ||
      (row.candidateIndex as number) >= candidates.length ||
      !Number.isSafeInteger(row.quantity) ||
      (row.quantity as number) < 1 ||
      (row.quantity as number) > 12
    ) return null;
    const candidate = candidates[row.candidateIndex as number]!;
    result.push({
      itemId: candidate.item.id,
      variantId: candidate.variant.id,
      quantity: row.quantity as number,
    });
  }
  if (new Set(result.map((selection) => selection.itemId)).size !== result.length) return null;
  return result;
}

export function deriveIntentFromAi(value: unknown): ParsedCustomRequest | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const raw = (value as { intent?: unknown }).intent;
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const intent = raw as Record<string, unknown>;
  const list = (name: string): string[] | null => {
    const values = intent[name];
    if (!Array.isArray(values) || values.length > 12 || values.some((item) => typeof item !== "string" || item.length > 60)) {
      return null;
    }
    return values.map((item) => (item as string).trim()).filter(Boolean);
  };
  const requiredTerms = list("requiredTerms");
  const excludedTerms = list("excludedTerms");
  const softPreferences = list("softPreferences");
  const unsupportedExplicit = list("unsupportedExplicit");
  const onlyTerms = list("onlyTerms");
  const rawCounts = intent.requestedCounts;
  if (
    !requiredTerms ||
    !excludedTerms ||
    !softPreferences ||
    !unsupportedExplicit ||
    !onlyTerms ||
    !Array.isArray(rawCounts) ||
    rawCounts.length > 8
  ) return null;
  const requestedCounts: ParsedCustomRequest["requestedCounts"] = [];
  for (const count of rawCounts) {
    if (
      !count || typeof count !== "object" || Array.isArray(count) ||
      typeof (count as Record<string, unknown>).term !== "string" ||
      !Number.isSafeInteger((count as Record<string, unknown>).quantity) ||
      ((count as Record<string, unknown>).quantity as number) < 1 ||
      ((count as Record<string, unknown>).quantity as number) > 12
    ) return null;
    requestedCounts.push({
      term: ((count as Record<string, unknown>).term as string).trim(),
      quantity: (count as Record<string, unknown>).quantity as number,
    });
  }
  return {
    requiredTerms,
    excludedTerms,
    softPreferences,
    unsupportedExplicit,
    requestedCounts,
    onlyTerms,
    unresolved: [],
  };
}
