/**
 * Offline benchmark replay: reprocesses saved real-menu extraction JSONs
 * through the current deterministic price parser and category-outlier safety
 * check without making any live AI calls.
 *
 * Historical saved files do not include per-item `sourceText` or per-variant
 * `priceTexts`; this script reconstructs variant raw strings from `raw`
 * joined by " | " and explicitly marks source-line grounding as unavailable
 * for historical records.
 *
 * Usage: tsx replayReal.ts <result-json-path> [<result-json-path> ...]
 */
import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { isBlocking, nameSimilarity, resolveVariants } from "../../services/menuImport/itemRules";
import { applyCategoryPriceChecks } from "../../services/menuImport/extraction";
import {
  exactMultisetOverlap,
  normalizeMatchKey,
  normalizeVariantLabel,
  parseTruthFile,
  type BenchmarkSample,
  type TruthEntry,
} from "./benchmarkUtils";

const HERE = dirname(fileURLToPath(import.meta.url));

type Sample = BenchmarkSample;
type Truth = TruthEntry;
type SavedDraft = {
  c: string;
  n: string;
  v: string;
  raw: string | null;
  w: string;
  priceTexts?: Array<string | null>;
  sourceText?: string | null;
};
type SavedRow = {
  sample: string;
  route: "TEXT" | "VISION";
  group: "legible" | "degraded";
  truth: number;
  found: number;
  priced: number;
  priceOk: number;
  wrongFlagged: number;
  wrongUnflagged: number;
  variantTruth: number;
  variantOk: number;
  unknownTruth: number;
  unknownLeftBlank: number;
  unknownGuessFlagged: number;
  unknownGuessUnflagged: number;
  costMicroUsd: number;
  drafts: SavedDraft[];
};
type SavedFile = {
  summary: {
    model: string;
    groups: Array<Record<string, unknown>>;
    primaryOnlyGroups?: Array<Record<string, unknown>>;
    fallbackModel?: string | null;
    optionB?: boolean;
    budget?: Record<string, unknown>;
  };
  rows: SavedRow[];
};

const PRICE_WARNINGS = new Set([
  "PRICE_MISSING",
  "PRICE_UNCLEAR",
  "PRICE_AMBIGUOUS",
  "PRICE_UNSUPPORTED_CURRENCY",
  "PRICE_REVIEW_REQUIRED",
]);

const parseTruth = parseTruthFile;
const key = normalizeMatchKey;
const labelKey = normalizeVariantLabel;
const exactAssociationOverlap = exactMultisetOverlap<string>;

function reconstructVariants(draft: SavedDraft): Array<{ label: string; priceText: string | null }> {
  const labels = draft.v
    ? draft.v.split(",").map((pair) => pair.slice(0, pair.lastIndexOf("=")).trim() || "Regular")
    : ["Regular"];
  if (Array.isArray(draft.priceTexts) && draft.priceTexts.length === labels.length) {
    return labels.map((label, i) => ({ label, priceText: draft.priceTexts![i] }));
  }
  const rawParts = draft.raw ? draft.raw.split(" | ") : [];
  if (rawParts.length === labels.length) {
    return labels.map((label, i) => ({ label, priceText: rawParts[i] }));
  }
  if (labels.length === 1) {
    return [{ label: labels[0], priceText: draft.raw }];
  }
  return labels.map((label, i) => ({ label, priceText: rawParts[i] ?? null }));
}

function replayFile(filePath: string, manifestPath: string) {
  const manifestDirectory = dirname(manifestPath);
  const manifest: Sample[] = JSON.parse(readFileSync(manifestPath, "utf8"));
  const byId = new Map(manifest.map((s) => [s.id, s]));
  const saved: SavedFile = JSON.parse(readFileSync(filePath, "utf8"));
  const hasSourceText = saved.rows.some((r) => r.drafts.some((d) => typeof d.sourceText === "string"));

  const rows: Array<Record<string, unknown>> = [];
  for (const savedRow of saved.rows) {
    const sample = byId.get(savedRow.sample);
    if (!sample) continue;
    const truth = parseTruth(resolve(manifestDirectory, sample.truth));

    const replayed = savedRow.drafts.map((d) => {
      const resolved = resolveVariants(reconstructVariants(d));
      const preservedWarnings = (d.w ? d.w.split("|").filter(Boolean) : []).filter(
        (w) => !PRICE_WARNINGS.has(w),
      );
      // Model-copied photo quotes cannot independently verify a price.
      if (savedRow.route === "VISION") preservedWarnings.push("PRICE_REVIEW_REQUIRED");
      return {
        categoryName: d.c,
        name: d.n,
        variants: resolved.variants,
        rawPriceText: d.raw,
        warnings: [...new Set([...resolved.warnings, ...preservedWarnings])],
      };
    });

    applyCategoryPriceChecks(replayed);

    // Match truth to replayed drafts (same logic as runReal.ts).
    const used = new Map<number, number>();
    const matchOf: number[] = truth.map(() => -1);
    const pick = (t: Truth, exact: boolean): number => {
      let best = -1, bestScore = 0;
      replayed.forEach((d, i) => {
        if (used.has(i)) return;
        let s = Math.max(...t.names.map((n) => (key(d.name) === key(n) ? 1 : exact ? 0 : nameSimilarity(d.name, n))));
        if (s < (exact ? 1 : 0.8)) return;
        if (key(d.categoryName) === key(t.category)) s += 0.001;
        if (s > bestScore) { bestScore = s; best = i; }
      });
      return best;
    };
    for (const exact of [true, false]) {
      truth.forEach((t, ti) => {
        if (matchOf[ti] >= 0) return;
        const i = pick(t, exact);
        if (i >= 0) { matchOf[ti] = i; used.set(i, ti); }
      });
    }

    let found = 0, priced = 0, priceOk = 0, priceFieldsTruth = 0, priceFieldsOk = 0, wrongFlagged = 0, wrongUnflagged = 0, missingPrice = 0;
    let variantTruth = 0, variantOk = 0, variantWrongFlagged = 0, variantWrongUnflagged = 0;
    let variantAssociationsTruth = 0, variantAssociationsOk = 0;
    let unknownTruth = 0, unknownLeftBlank = 0, unknownGuessFlagged = 0, unknownGuessUnflagged = 0;
    const mismatches: string[] = [];

    truth.forEach((t, ti) => {
      const d = matchOf[ti] >= 0 ? replayed[matchOf[ti]] : null;
      if (d) found++;
      const flagged = d ? isBlocking(d.warnings) : false;
      const got = d ? d.variants.filter((x) => x.pricePaise !== null).map((x) => x.pricePaise as number).sort((a, b) => a - b) : [];
      if (!t.variants) {
        unknownTruth++;
        if (!d) return;
        if (got.length === 0) unknownLeftBlank++;
        else if (flagged) unknownGuessFlagged++;
        else {
          unknownGuessUnflagged++;
          mismatches.push(`${t.names[0]}: unreadable source price, model gave ${got.join(",")} unflagged`);
        }
        return;
      }
      priced++;
      const want = t.variants.map((x) => x.paise).sort((a, b) => a - b);
      priceFieldsTruth += want.length;
      priceFieldsOk += exactMultisetOverlap(want, got);
      const same = d !== null && got.join(",") === want.join(",") && d.variants.length === want.length;
      if (same) {
        priceOk++;
      } else if (d) {
        if (got.length === 0) missingPrice++;
        if (flagged) wrongFlagged++;
        else wrongUnflagged++;
        mismatches.push(`${t.names[0]}: want ${want.join(",")} got ${got.join(",") || "none"} raw=${JSON.stringify(d.rawPriceText)} [${d.warnings.join("|")}]`);
      } else {
        missingPrice++;
      }
      if (t.variants.length > 1) {
        variantTruth++;
        const actualAssociations = d ? d.variants.map((x) => `${labelKey(x.label)}=${x.pricePaise}`) : [];
        const expectedAssociations = t.variants.map((x) => `${labelKey(x.label)}=${x.paise}`);
        variantAssociationsTruth += expectedAssociations.length;
        variantAssociationsOk += exactAssociationOverlap(expectedAssociations, actualAssociations);
        const gl = actualAssociations.sort().join(",");
        const wl = [...expectedAssociations].sort().join(",");
        if (gl === wl) variantOk++;
        else if (d && flagged) variantWrongFlagged++;
        else if (d) variantWrongUnflagged++;
      }
    });
    const falseAdds = replayed.filter((_, i) => !used.has(i));

    rows.push({
      sample: sample.id,
      group: sample.group,
      truth: truth.length,
      found,
      falseAdds: falseAdds.length,
      falseAddsUnflagged: falseAdds.filter((d) => !isBlocking(d.warnings)).length,
      priced,
      legacyParserPriceOk: savedRow.priceOk,
      normPriceOk: priceOk,
      priceFieldsTruth,
      priceFieldsOk,
      flaggedItems: replayed.filter((d) => isBlocking(d.warnings)).length,
      wrongFlagged,
      wrongUnflagged,
      missingPrice,
      variantTruth,
      legacyParserVariantOk: savedRow.variantOk,
      normVariantOk: variantOk,
      variantAssociationsTruth,
      variantAssociationsOk,
      variantWrongFlagged,
      variantWrongUnflagged,
      unknownTruth,
      unknownLeftBlank,
      unknownGuessFlagged,
      unknownGuessUnflagged,
      mismatches,
    });
  }

  const num = (r: Record<string, unknown>, k: string) => r[k] as number;
  const pct = (a: number, b: number) => (b === 0 ? null : +((100 * a) / b).toFixed(2));
  const summarize = (group: string) => {
    const rs = rows.filter((r) => group === "all" || r.group === group);
    const sum = (k: string) => rs.reduce((n, r) => n + num(r, k), 0);
    return {
      group,
      samples: rs.length,
      truth: sum("truth"),
      found: sum("found"),
      recallPct: pct(sum("found"), sum("truth")),
      falseAdds: sum("falseAdds"),
      falseAddsUnflagged: sum("falseAddsUnflagged"),
      priced: sum("priced"),
      legacyParserPriceOk: sum("legacyParserPriceOk"),
      legacyParserPricePct: pct(sum("legacyParserPriceOk"), sum("priced")),
      normPriceOk: sum("normPriceOk"),
      normPricePct: pct(sum("normPriceOk"), sum("priced")),
      priceFieldsTruth: sum("priceFieldsTruth"),
      priceFieldsOk: sum("priceFieldsOk"),
      priceFieldPct: pct(sum("priceFieldsOk"), sum("priceFieldsTruth")),
      wrongFlagged: sum("wrongFlagged"),
      wrongUnflagged: sum("wrongUnflagged"),
      missingPrice: sum("missingPrice"),
      flaggedItems: sum("flaggedItems"),
      unknownLeftBlank: sum("unknownLeftBlank"),
      unknownGuessFlagged: sum("unknownGuessFlagged"),
      variantTruth: sum("variantTruth"),
      legacyParserVariantOk: sum("legacyParserVariantOk"),
      legacyParserVariantPct: pct(sum("legacyParserVariantOk"), sum("variantTruth")),
      normVariantOk: sum("normVariantOk"),
      normVariantPct: pct(sum("normVariantOk"), sum("variantTruth")),
      wholeDishVariantMappingPct: pct(sum("normVariantOk"), sum("variantTruth")),
      variantAssociationsTruth: sum("variantAssociationsTruth"),
      variantAssociationsOk: sum("variantAssociationsOk"),
      variantAssociationPct: pct(sum("variantAssociationsOk"), sum("variantAssociationsTruth")),
      variantWrongFlagged: sum("variantWrongFlagged"),
      variantWrongUnflagged: sum("variantWrongUnflagged"),
      unknownGuessUnflagged: sum("unknownGuessUnflagged"),
    };
  };

  console.log(JSON.stringify({
    model: saved.summary.model,
    fallbackModel: saved.summary.fallbackModel ?? null,
    optionB: saved.summary.optionB ?? false,
    sourceFile: filePath,
    historicalSourceTextAvailable: hasSourceText,
    rawAiAccuracyAvailable: false,
    metricNote: "Historical priceOk measured the former parser, not independent raw AI transcription accuracy. Do not label it raw AI accuracy.",
    primaryOnlyScoresFromRun: saved.summary.primaryOnlyGroups ?? null,
    combinedScoresFromRun: saved.summary.groups,
    cumulativeRunBudget: saved.summary.budget ?? null,
    groups: [summarize("legible"), summarize("degraded"), summarize("all")],
    rows,
  }, null, 2));
}

const args = process.argv.slice(2);
const files: string[] = [];
let manifestArgument: string | undefined;
for (let index = 0; index < args.length; index += 1) {
  if (args[index] === "--manifest") {
    manifestArgument = args[index + 1];
    if (!manifestArgument) {
      console.error("Missing path after --manifest.");
      process.exit(1);
    }
    index += 1;
  } else {
    files.push(args[index]);
  }
}
if (!files.length) {
  console.error("Usage: tsx replayReal.ts [--manifest <manifest.json>] <result-json-path> [...]");
  process.exit(1);
}
const manifestPath = resolve(manifestArgument ?? `${HERE}/real/manifest.json`);
for (const f of files) replayFile(resolve(f), manifestPath);
