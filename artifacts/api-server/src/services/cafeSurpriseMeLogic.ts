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
                    variant.servesPeopleMin ?? item.servesPeopleMin ?? null,
                  servesPeopleMax:
                    variant.servesPeopleMax ?? item.servesPeopleMax ?? null,
                  servingNote: variant.servingNote ?? item.servingNote ?? null,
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
    .map((selection) => ({
      itemId: selection.itemId,
      variantId: selection.variantId,
      quantity: selection.quantity,
    }))
    .sort((a, b) =>
      `${a.itemId}:${a.variantId}`.localeCompare(`${b.itemId}:${b.variantId}`),
    );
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
    return { valid: false, subtotalPaise: 0, reason: "empty_or_too_many_items" };
  }
  const lookup = new Map(candidates.map((candidate) => [`${candidate.item.id}:${candidate.variant.id}`, candidate]));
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
      return { valid: false, subtotalPaise: 0, reason: "invalid_item_or_quantity" };
    }
    const requestedCount = intent.requestedCounts.find((count) =>
      termMatches(candidate, count.term),
    )?.quantity;
    const expectedQuantity = calculateCandidateQuantity(candidate, request, requestedCount);
    if (selection.quantity !== expectedQuantity) {
      return { valid: false, subtotalPaise: 0, reason: "invalid_item_or_quantity" };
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

  if (!hasDietCoverage(candidates, selections, request)) {
    return { valid: false, subtotalPaise, reason: "diet_not_satisfied" };
  }
  if (!hasMealStyleCoverage(candidates, selections, request.mealStyle)) {
    return { valid: false, subtotalPaise, reason: "meal_style_not_satisfied" };
  }
  if (!customConstraintsSatisfied(candidates, selections, intent)) {
    return { valid: false, subtotalPaise, reason: "custom_constraints_not_satisfied" };
  }
  if (previousItemIds.length > 0) {
    const prior = new Set(previousItemIds);
    const changed = selections.filter((selection) => !prior.has(selection.itemId)).length;
    const threshold = Math.max(1, Math.ceil(Math.min(previousItemIds.length, selections.length) / 3));
    if (changed < threshold) {
      return { valid: false, subtotalPaise, reason: "not_meaningfully_different" };
    }
  }
  if (seenCombinationDigests.includes(selectionCombinationDigest(selections))) {
    return { valid: false, subtotalPaise, reason: "combination_already_seen" };
  }
  return { valid: true, subtotalPaise, reason: null };
}

export function hasConfirmedPortionCoverage(
  candidates: SurpriseCandidate[],
  selections: CandidateSelection[],
  request: CafeSurpriseMeRequest,
  intent?: ParsedCustomRequest,
): boolean {
  const lookup = new Map(
    candidates.map((candidate) => [`${candidate.item.id}:${candidate.variant.id}`, candidate]),
  );
  if (selections.length === 0) return false;
  for (const selection of selections) {
    const candidate = lookup.get(`${selection.itemId}:${selection.variantId}`);
    const servesMin = candidate?.verifiedServing?.servesPeopleMin;
    if (!Number.isSafeInteger(servesMin) || (servesMin ?? 0) < 1) return false;
    const capacity = (servesMin ?? 0) * selection.quantity;
    const explicitCount = intent?.requestedCounts.find((count) =>
      termMatches(candidate!, count.term),
    )?.quantity;
    const requiredCoverage =
      explicitCount !== undefined && candidate!.course !== "MAIN"
        ? explicitCount
        : servingTarget(candidate!, request);
    if (capacity < requiredCoverage) return false;
  }
  return true;
}

function coursePriority(candidate: SurpriseCandidate, request: CafeSurpriseMeRequest): number {
  if (request.mealStyle === "BEVERAGES") return candidate.course === "BEVERAGE" ? 0 : 5;
  if (request.mealStyle === "SNACKS") {
    if (candidate.course === "STARTER") return 0;
    if (candidate.course === "SIDE") return 1;
    return 5;
  }
  if (request.mealStyle === "FULL_MEAL") {
    if (candidate.course === "MAIN") return 0;
    if (candidate.course === "SIDE") return 1;
    if (candidate.course === "STARTER") return 2;
    if (candidate.course === "DESSERT") return 3;
    if (candidate.course === "BEVERAGE") return 4;
  }
  return 2;
}

export function deterministicFallbackSelections({
  candidates,
  request,
  settings,
  intent,
  budgetPaise,
  previousItemIds,
  seenCombinationDigests = [],
  seed,
}: {
  candidates: SurpriseCandidate[];
  request: CafeSurpriseMeRequest;
  settings: { preferCategoryDiversity: boolean; prioritizeChefSpecials: boolean };
  intent: ParsedCustomRequest;
  budgetPaise: number;
  previousItemIds: string[];
  seenCombinationDigests?: string[];
  seed: string;
}): CandidateSelection[] | null {
  const previousSet = new Set(previousItemIds);
  const isVegDish = (candidate: SurpriseCandidate) =>
    candidate.item.diet === "VEG" || candidate.item.diet === "VEGAN";
  const isNonVegDish = (candidate: SurpriseCandidate) =>
    candidate.item.diet === "NON_VEG";

  type EvaluatedCandidate = {
    candidate: SurpriseCandidate;
    quantity: number;
    lineCost: number;
    hash: number;
  };

  const evaluated: EvaluatedCandidate[] = [];
  for (const candidate of candidates) {
    const requestedCount = intent.requestedCounts.find((count) =>
      termMatches(candidate, count.term),
    )?.quantity;
    const quantity = calculateCandidateQuantity(candidate, request, requestedCount);
    if (!Number.isSafeInteger(quantity) || quantity < 1 || quantity > 12) continue;
    const lineCost = candidate.unitPricePaise * quantity;
    if (!Number.isSafeInteger(lineCost) || lineCost > budgetPaise) continue;
    const hash = createHash("sha256")
      .update(`${seed}:${candidate.item.id}:${candidate.variant.id}`)
      .digest()
      .readUInt32BE(0);
    evaluated.push({ candidate, quantity, lineCost, hash });
  }
  if (evaluated.length === 0) return null;

  const rankPool = (
    pool: EvaluatedCandidate[],
    extraPriority?: (entry: EvaluatedCandidate) => number,
  ): EvaluatedCandidate[] => {
    const bySeed = [...pool].sort((a, b) => {
      const prevDiff = Number(previousSet.has(a.candidate.item.id)) - Number(previousSet.has(b.candidate.item.id));
      if (prevDiff !== 0) return prevDiff;
      if (extraPriority) {
        const pDiff = extraPriority(a) - extraPriority(b);
        if (pDiff !== 0) return pDiff;
      }
      const cDiff = coursePriority(a.candidate, request) - coursePriority(b.candidate, request);
      if (cDiff !== 0) return cDiff;
      if (settings.prioritizeChefSpecials && a.candidate.isChefSpecial !== b.candidate.isChefSpecial) {
        return a.candidate.isChefSpecial ? -1 : 1;
      }
      return a.hash - b.hash || a.lineCost - b.lineCost;
    });
    const byCost = [...pool].sort((a, b) =>
      a.lineCost - b.lineCost ||
      Number(previousSet.has(a.candidate.item.id)) - Number(previousSet.has(b.candidate.item.id)) ||
      a.hash - b.hash,
    );
    const merged: EvaluatedCandidate[] = [];
    const seenKeys = new Set<string>();
    const pushUnique = (entry: EvaluatedCandidate) => {
      const key = `${entry.candidate.item.id}:${entry.candidate.variant.id}`;
      if (seenKeys.has(key)) return;
      seenKeys.add(key);
      merged.push(entry);
    };
    for (const entry of bySeed.slice(0, 16)) pushUnique(entry);
    for (const entry of byCost.slice(0, 12)) pushUnique(entry);
    return merged;
  };

  type Slot = {
    satisfiedBy: (chosen: EvaluatedCandidate[]) => boolean;
    pool: EvaluatedCandidate[];
  };
  const slots: Slot[] = [];

  for (const term of intent.requiredTerms) {
    const pool = rankPool(evaluated.filter((entry) => termMatches(entry.candidate, term)));
    if (pool.length === 0) return null;
    slots.push({
      satisfiedBy: (chosen) => chosen.some((entry) => termMatches(entry.candidate, term)),
      pool,
    });
  }
  for (const count of intent.requestedCounts) {
    const pool = rankPool(evaluated.filter((entry) => termMatches(entry.candidate, count.term)));
    if (pool.length === 0) return null;
    slots.push({
      satisfiedBy: (chosen) =>
        chosen.reduce(
          (sum, entry) => sum + (termMatches(entry.candidate, count.term) ? entry.quantity : 0),
          0,
        ) >= count.quantity,
      pool,
    });
  }

  if (request.mealStyle === "FULL_MEAL") {
    if (request.diet === "BOTH") {
      const vegMains = rankPool(evaluated.filter((e) => e.candidate.course === "MAIN" && isVegDish(e.candidate)));
      const nonVegMains = rankPool(evaluated.filter((e) => e.candidate.course === "MAIN" && isNonVegDish(e.candidate)));
      if (!vegMains.length || !nonVegMains.length) return null;
      slots.push({
        satisfiedBy: (chosen) => chosen.some((e) => e.candidate.course === "MAIN" && isVegDish(e.candidate)),
        pool: vegMains,
      });
      slots.push({
        satisfiedBy: (chosen) => chosen.some((e) => e.candidate.course === "MAIN" && isNonVegDish(e.candidate)),
        pool: nonVegMains,
      });
    } else if (request.diet === "NON_VEG") {
      const nonVegMains = rankPool(evaluated.filter((e) => e.candidate.course === "MAIN" && isNonVegDish(e.candidate)));
      if (!nonVegMains.length) return null;
      slots.push({
        satisfiedBy: (chosen) => chosen.some((e) => e.candidate.course === "MAIN" && isNonVegDish(e.candidate)),
        pool: nonVegMains,
      });
    } else {
      const vegMains = rankPool(evaluated.filter((e) => e.candidate.course === "MAIN" && isVegDish(e.candidate)));
      if (!vegMains.length) return null;
      slots.push({
        satisfiedBy: (chosen) => chosen.some((e) => e.candidate.course === "MAIN" && isVegDish(e.candidate)),
        pool: vegMains,
      });
    }
    const accompaniments = rankPool(
      evaluated.filter((e) => e.candidate.course !== null && e.candidate.course !== "MAIN"),
      (e) => {
        const courseOrder =
          e.candidate.course === "SIDE" ? 0
            : e.candidate.course === "STARTER" ? 1
              : e.candidate.course === "DESSERT" ? 2
                : 3;
        const vegPreference = request.diet === "BOTH" && !isVegDish(e.candidate) ? 10 : 0;
        return vegPreference + courseOrder;
      },
    );
    if (!accompaniments.length) return null;
    slots.push({
      satisfiedBy: (chosen) =>
        chosen.some((e) => e.candidate.course !== null && e.candidate.course !== "MAIN"),
      pool: accompaniments,
    });
  } else if (request.mealStyle === "SNACKS") {
    if (request.diet === "BOTH") {
      const vegSnacks = rankPool(evaluated.filter((e) => courseMatchesStyle(e.candidate, "SNACKS") && isVegDish(e.candidate)));
      const nonVegSnacks = rankPool(evaluated.filter((e) => courseMatchesStyle(e.candidate, "SNACKS") && isNonVegDish(e.candidate)));
      if (!vegSnacks.length || !nonVegSnacks.length) return null;
      slots.push({
        satisfiedBy: (chosen) => chosen.some((e) => courseMatchesStyle(e.candidate, "SNACKS") && isVegDish(e.candidate)),
        pool: vegSnacks,
      });
      slots.push({
        satisfiedBy: (chosen) => chosen.some((e) => courseMatchesStyle(e.candidate, "SNACKS") && isNonVegDish(e.candidate)),
        pool: nonVegSnacks,
      });
    } else if (request.diet === "NON_VEG") {
      const nonVegSnacks = rankPool(evaluated.filter((e) => courseMatchesStyle(e.candidate, "SNACKS") && isNonVegDish(e.candidate)));
      if (!nonVegSnacks.length) return null;
      slots.push({
        satisfiedBy: (chosen) => chosen.some((e) => courseMatchesStyle(e.candidate, "SNACKS") && isNonVegDish(e.candidate)),
        pool: nonVegSnacks,
      });
    } else {
      const snacks = rankPool(evaluated.filter((e) => courseMatchesStyle(e.candidate, "SNACKS") && isVegDish(e.candidate)));
      if (!snacks.length) return null;
      slots.push({
        satisfiedBy: (chosen) => chosen.some((e) => courseMatchesStyle(e.candidate, "SNACKS")),
        pool: snacks,
      });
    }
  } else if (request.mealStyle === "BEVERAGES") {
    const drinks = rankPool(
      evaluated.filter(
        (e) =>
          e.candidate.course === "BEVERAGE" &&
          (request.diet !== "BOTH" || isVegDish(e.candidate)),
      ),
    );
    if (!drinks.length) return null;
    slots.push({
      satisfiedBy: (chosen) => chosen.some((e) => e.candidate.course === "BEVERAGE"),
      pool: drinks,
    });
  } else {
    if (request.diet === "BOTH") {
      const menuHasVegMain = candidates.some((c) => c.course === "MAIN" && isVegDish(c));
      const menuHasNonVegMain = candidates.some((c) => c.course === "MAIN" && isNonVegDish(c));
      const vegPool = rankPool(
        evaluated.filter((e) => isVegDish(e.candidate) && (!menuHasVegMain || e.candidate.course === "MAIN")),
      );
      const nonVegPool = rankPool(
        evaluated.filter((e) => isNonVegDish(e.candidate) && (!menuHasNonVegMain || e.candidate.course === "MAIN")),
      );
      if (!vegPool.length || !nonVegPool.length) return null;
      slots.push({
        satisfiedBy: (chosen) =>
          chosen.some((e) => isVegDish(e.candidate) && (!menuHasVegMain || e.candidate.course === "MAIN")),
        pool: vegPool,
      });
      slots.push({
        satisfiedBy: (chosen) =>
          chosen.some((e) => isNonVegDish(e.candidate) && (!menuHasNonVegMain || e.candidate.course === "MAIN")),
        pool: nonVegPool,
      });
    } else if (request.diet === "NON_VEG") {
      const nonVegPool = rankPool(
        evaluated.filter((e) => isNonVegDish(e.candidate)),
        (e) => (e.candidate.course === "MAIN" ? 0 : 1),
      );
      if (!nonVegPool.length) return null;
      slots.push({
        satisfiedBy: (chosen) => chosen.some((e) => isNonVegDish(e.candidate)),
        pool: nonVegPool,
      });
    } else {
      const vegPool = rankPool(
        evaluated.filter((e) => isVegDish(e.candidate)),
        (e) => (e.candidate.course === "MAIN" ? 0 : 1),
      );
      if (!vegPool.length) return null;
      slots.push({
        satisfiedBy: (chosen) => chosen.length > 0,
        pool: vegPool,
      });
    }
  }

  const extraPool = rankPool(evaluated);
  let visits = 0;
  const MAX_VISITS = 2_000;

  const toSelections = (chosen: EvaluatedCandidate[]): CandidateSelection[] =>
    chosen.map((entry) => ({
      itemId: entry.candidate.item.id,
      variantId: entry.candidate.variant.id,
      quantity: entry.quantity,
    }));

  const tryFinalize = (
    chosen: EvaluatedCandidate[],
    subtotal: number,
    usedItems: Set<string>,
  ): CandidateSelection[] | null => {
    if (chosen.length === 0) return null;
    const baseSelections = toSelections(chosen);
    const baseCheck = validateSelections({
      candidates,
      selections: baseSelections,
      request,
      budgetPaise,
      intent,
      previousItemIds,
      seenCombinationDigests,
    });
    if (baseCheck.valid) {
      if (settings.preferCategoryDiversity && chosen.length < 3) {
        const seenCategories = new Set(chosen.map((e) => e.candidate.category.id));
        for (const extra of extraPool) {
          if (
            usedItems.has(extra.candidate.item.id) ||
            seenCategories.has(extra.candidate.category.id) ||
            subtotal + extra.lineCost > budgetPaise
          ) {
            continue;
          }
          if (request.diet === "BOTH" && !isVegDish(extra.candidate)) continue;
          const expanded = [...baseSelections, {
            itemId: extra.candidate.item.id,
            variantId: extra.candidate.variant.id,
            quantity: extra.quantity,
          }];
          if (
            validateSelections({
              candidates,
              selections: expanded,
              request,
              budgetPaise,
              intent,
              previousItemIds,
              seenCombinationDigests,
            }).valid
          ) {
            return expanded;
          }
        }
      }
      return baseSelections;
    }
    if (
      (baseCheck.reason === "not_meaningfully_different" ||
        baseCheck.reason === "combination_already_seen") &&
      chosen.length < 4
    ) {
      for (const extra of extraPool) {
        if (
          usedItems.has(extra.candidate.item.id) ||
          subtotal + extra.lineCost > budgetPaise
        ) {
          continue;
        }
        if (request.diet === "BOTH" && !isVegDish(extra.candidate)) continue;
        const expanded = [...baseSelections, {
          itemId: extra.candidate.item.id,
          variantId: extra.candidate.variant.id,
          quantity: extra.quantity,
        }];
        if (
          validateSelections({
            candidates,
            selections: expanded,
            request,
            budgetPaise,
            intent,
            previousItemIds,
            seenCombinationDigests,
          }).valid
        ) {
          return expanded;
        }
      }
    }
    return null;
  };

  const search = (
    slotIndex: number,
    chosen: EvaluatedCandidate[],
    subtotal: number,
    usedItems: Set<string>,
  ): CandidateSelection[] | null => {
    visits += 1;
    if (visits > MAX_VISITS) return null;
    if (slotIndex >= slots.length) {
      return tryFinalize(chosen, subtotal, usedItems);
    }
    const slot = slots[slotIndex]!;
    if (slot.satisfiedBy(chosen)) {
      return search(slotIndex + 1, chosen, subtotal, usedItems);
    }
    if (chosen.length >= 12) return null;
    for (const entry of slot.pool) {
      if (visits > MAX_VISITS) return null;
      if (usedItems.has(entry.candidate.item.id)) continue;
      const nextSubtotal = subtotal + entry.lineCost;
      if (nextSubtotal > budgetPaise) continue;
      usedItems.add(entry.candidate.item.id);
      chosen.push(entry);
      const found = search(slotIndex + 1, chosen, nextSubtotal, usedItems);
      if (found) return found;
      chosen.pop();
      usedItems.delete(entry.candidate.item.id);
    }
    return null;
  };

  return search(0, [], 0, new Set<string>());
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
