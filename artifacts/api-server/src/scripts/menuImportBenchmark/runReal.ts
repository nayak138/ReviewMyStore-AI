/**
 * Real-menu Development benchmark. Uses the same prompt, strict JSON schema,
 * parser, normaliser, page routing, page batching, output budget and cut-short handling as the
 * import worker, on real menus listed in real/manifest.json. The menu files
 * themselves stay in generated-artifacts/menu-import-benchmark/real
 * (git-ignored); only sources, licences and hand-labelled truth are kept here.
 * Every call reserves spend in the usage ledger with purpose BENCHMARK.
 *
 * Usage: tsx runReal.ts --model <openrouter id> --price <in>,<out> [--only a,b] [--tag label]
 *
 * Truth files: "# Category" lines, then "name ~ alias = price" where price is
 * rupees, "Label:price,Label:price" for variants, or "?" when the source
 * itself does not show a readable price (excluded from price scoring).
 */
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { pool } from "@workspace/db";
import { getMenuImportAiClient } from "../../services/menuImport/aiClient";
import { getMenuImportLimits } from "../../services/menuImport/config";
import { assertRequestedPagesPresent, normalizePage, parseExtractionResponse, type RawPage } from "../../services/menuImport/extraction";
import {
  extractPdfPageText,
  inspectPdf,
  measureSharpness,
  MIN_PAGE_SHARPNESS,
  normalizePhoto,
  renderPdfPage,
} from "../../services/menuImport/documentTools";
import { isBlocking, nameSimilarity } from "../../services/menuImport/itemRules";
import { estimateMaxCostMicroUsd, getMenuImportModelConfig, type MenuImportModel } from "../../services/menuImport/modelConfig";
import { extractionOutputBudget, extractionTimeoutMs } from "../../services/menuImport/outputBudget";
import { buildMenuExtractionUserPrompt, MENU_EXTRACTION_SYSTEM_PROMPT } from "../../services/menuImport/prompts";
import { releaseSpend, reserveSpend, retainSpend, settleSpend } from "../../services/menuImport/usageControls";
import {
  exactMultisetOverlap,
  normalizeMatchKey,
  normalizeVariantLabel,
  parseTruthFile,
  resolveInside,
  RunBudgetGuard,
  verifyFreezeRecord,
  type BenchmarkSample,
  type TruthEntry,
} from "./benchmarkUtils";

const HERE = dirname(fileURLToPath(import.meta.url));

function arg(name: string): string | undefined {
  const i = process.argv.indexOf(`--${name}`);
  return i >= 0 ? process.argv[i + 1] : undefined;
}
function hasFlag(name: string): boolean {
  return process.argv.includes(`--${name}`);
}

const manifestPath = resolve(
  process.cwd(),
  arg("manifest") ?? `${HERE}/real/manifest.json`,
);
const manifestDirectory = dirname(manifestPath);
const filesDirectory = resolve(
  process.cwd(),
  arg("files-dir") ?? "../../generated-artifacts/menu-import-benchmark/real",
);
const resultsDirectory = resolve(
  process.cwd(),
  arg("results-dir") ?? `${filesDirectory}/results`,
);
const freezeRecordArg = arg("freeze-record");
const preflightOnly = hasFlag("preflight");
const maxCostUsdArg = arg("max-cost-usd");
const maxCallsArg = arg("max-calls");

type Sample = BenchmarkSample;
type Truth = TruthEntry;
type Draft = ReturnType<typeof normalizePage>[number];
type Prepared = { pageNumber: number; text?: { text: string }; image?: string; lowQuality?: boolean };

const modelId = arg("model");
const price = (arg("price") ?? "").split(",").map(Number);
if (!modelId || price.length < 2 || price.some((n) => !Number.isFinite(n))) {
  throw new Error("Pass --model <id> and --price <in>,<out> (USD per million tokens).");
}
const model: MenuImportModel = { id: modelId, inputUsdPerMillion: price[0], outputUsdPerMillion: price[1], imageUsdEach: 0 };
const only = arg("only")?.split(",");

const parseTruth = parseTruthFile;

async function prepare(file: string): Promise<Prepared[]> {
  if (file.endsWith(".pdf")) {
    const { pages } = await inspectPdf(file);
    const out: Prepared[] = [];
    for (let i = 1; i <= pages; i++) {
      const t = await extractPdfPageText(file, i);
      if (t.usable) { out.push({ pageNumber: i, text: { text: t.text } }); continue; }
      const r = await renderPdfPage(file, i);
      out.push({ pageNumber: i, image: `data:image/jpeg;base64,${r.data.toString("base64")}`, lowQuality: (await measureSharpness(r.data)) < MIN_PAGE_SHARPNESS });
    }
    return out;
  }
  const r = await normalizePhoto(await readFile(file));
  return [{ pageNumber: 1, image: `data:image/jpeg;base64,${r.data.toString("base64")}`, lowQuality: (await measureSharpness(r.data)) < MIN_PAGE_SHARPNESS }];
}

const key = normalizeMatchKey;
const labelKey = normalizeVariantLabel;
const exactAssociationOverlap = exactMultisetOverlap<string>;

async function main() {
  const isLegacyReal = manifestPath === resolve(`${HERE}/real/manifest.json`);
  if (!preflightOnly) {
    if (freezeRecordArg) {
      const verified = verifyFreezeRecord({
        freezeRecordPath: resolve(process.cwd(), freezeRecordArg),
        manifestPath,
        filesDirectory,
        enforceExcludedIds: !isLegacyReal,
      });
      console.log(`FREEZE_VERIFIED ${JSON.stringify(verified)}`);
    } else if (!isLegacyReal) {
      throw new Error(
        "FREEZE_REQUIRED: Non-legacy benchmark runs must pass --freeze-record <path> with status FROZEN and verified SHA-256 hashes.",
      );
    }
  }

  const budgetGuard = preflightOnly
    ? null
    : new RunBudgetGuard({
        maxCostUsd: maxCostUsdArg ? Number(maxCostUsdArg) : 1.0,
        maxCalls: maxCallsArg ? Number(maxCallsArg) : 44,
      });

  const manifest: Sample[] = JSON.parse(readFileSync(manifestPath, "utf8"));
  if (!Array.isArray(manifest) || manifest.length === 0) {
    throw new Error("Benchmark manifest must contain at least one sample.");
  }
  const sampleIds = new Set<string>();
  for (const sample of manifest) {
    if (!sample || typeof sample.id !== "string" || !/^[a-z0-9][a-z0-9-]{0,63}$/.test(sample.id) ||
        (sample.group !== "legible" && sample.group !== "degraded") ||
        typeof sample.file !== "string" || typeof sample.truth !== "string") {
      throw new Error("Benchmark manifest contains an invalid sample entry.");
    }
    if (sampleIds.has(sample.id)) throw new Error(`Duplicate benchmark sample id: ${sample.id}`);
    sampleIds.add(sample.id);
    resolveInside(filesDirectory, sample.file, "Source");
    resolveInside(manifestDirectory, sample.truth, "Truth");
  }
  const batchMax = getMenuImportLimits().batchMaxPages;
  if (preflightOnly) {
    const isPrimary = model.id === getMenuImportModelConfig()?.primary.id;
    let totalPages = 0, totalInitialCalls = 0, totalMaxCallsWithTruncationSplits = 0;
    let totalInitialMaxMicroUsd = 0, totalWorstCaseWithSplitsMicroUsd = 0;
    const preflightRows: Array<Record<string, unknown>> = [];
    for (const sample of manifest) {
      if (only && !only.includes(sample.id)) continue;
      const truth = parseTruth(resolveInside(manifestDirectory, sample.truth, "Truth"));
      const pages = await prepare(resolveInside(filesDirectory, sample.file, "Source"));
      let sampleInitialCalls = 0, sampleMaxCalls = 0;
      let sampleInitialMicroUsd = 0, sampleWorstMicroUsd = 0;
      for (let at = 0; at < pages.length; at += batchMax) {
        const batch = pages.slice(at, at + batchMax);
        const images = batch.filter((p) => p.image).length;
        const textChars = batch.reduce((n, p) => n + (p.text?.text.length ?? 0), 0);
        const maxOut = extractionOutputBudget({ pageCount: batch.length, primary: isPrimary, afterTruncation: false });
        const initialEst = estimateMaxCostMicroUsd(model, Math.ceil(textChars / 2) + images * 2200 + 2500, maxOut, images);
        sampleInitialCalls += 1;
        sampleInitialMicroUsd += initialEst;
        sampleMaxCalls += 1;
        sampleWorstMicroUsd += initialEst;
        // Worst-case truncation split: multi-page batch or non-primary single page retries one page at a time
        if (batch.length > 1 || !isPrimary) {
          for (const p of batch) {
            const pImg = p.image ? 1 : 0;
            const pChars = p.text?.text.length ?? 0;
            const retryOut = extractionOutputBudget({ pageCount: 1, primary: isPrimary, afterTruncation: true });
            const retryEst = estimateMaxCostMicroUsd(model, Math.ceil(pChars / 2) + pImg * 2200 + 2500, retryOut, pImg);
            sampleMaxCalls += 1;
            sampleWorstMicroUsd += retryEst;
          }
        }
      }
      totalPages += pages.length;
      totalInitialCalls += sampleInitialCalls;
      totalMaxCallsWithTruncationSplits += sampleMaxCalls;
      totalInitialMaxMicroUsd += sampleInitialMicroUsd;
      totalWorstCaseWithSplitsMicroUsd += sampleWorstMicroUsd;
      preflightRows.push({
        sample: sample.id,
        group: sample.group,
        pages: pages.length,
        textPages: pages.filter((p) => p.text).length,
        visionPages: pages.filter((p) => p.image).length,
        lowQualityPages: pages.filter((p) => p.lowQuality).length,
        truthDishes: truth.length,
        initialCalls: sampleInitialCalls,
        maxCallsWithSplits: sampleMaxCalls,
        initialReserveUsd: +(sampleInitialMicroUsd / 1e6).toFixed(5),
        worstCaseReserveUsd: +(sampleWorstMicroUsd / 1e6).toFixed(5),
      });
    }
    console.log(JSON.stringify({
      preflight: true,
      model: model.id,
      totalSamples: preflightRows.length,
      totalPages,
      totalInitialCalls,
      totalMaxCallsWithTruncationSplits,
      totalInitialReserveUsd: +(totalInitialMaxMicroUsd / 1e6).toFixed(5),
      totalWorstCaseWithSplitsUsd: +(totalWorstCaseWithSplitsMicroUsd / 1e6).toFixed(5),
      rows: preflightRows,
    }, null, 2));
    return;
  }

  const rows: Array<Record<string, unknown>> = [];
  for (const sample of manifest) {
    if (only && !only.includes(sample.id)) continue;
    const truth = parseTruth(resolveInside(manifestDirectory, sample.truth, "Truth"));
    const pages = await prepare(resolveInside(filesDirectory, sample.file, "Source"));
    const drafts: Draft[] = [];
    const rawPages: RawPage[] = [];
    const errors: string[] = [];
    let latency = 0, tin = 0, tout = 0, cost = 0, calls = 0, carried: string | null = null;
    // Same batching as the worker: up to batchMax pages per call; a reply cut
    // short at the output limit is re-read one page at a time with the largest
    // budget, and a single page that still does not fit is reported as failed.
    const isPrimary = model.id === getMenuImportModelConfig()?.primary.id;
    const queue: Array<{ batch: Prepared[]; afterTruncation: boolean }> = [];
    for (let at = 0; at < pages.length; at += batchMax) queue.push({ batch: pages.slice(at, at + batchMax), afterTruncation: false });
    let truncatedCalls = 0;
    while (queue.length) {
      const { batch, afterTruncation } = queue.shift()!;
      const images = batch.filter((p) => p.image).length;
      const textChars = batch.reduce((n, p) => n + (p.text?.text.length ?? 0), 0);
      const maxOut = extractionOutputBudget({ pageCount: batch.length, primary: isPrimary, afterTruncation });
      const maxCost = estimateMaxCostMicroUsd(model, Math.ceil(textChars / 2) + images * 2200 + 2500, maxOut, images);
      const callContext = `${sample.id} pages ${batch[0].pageNumber}-${batch[batch.length - 1].pageNumber}${afterTruncation ? " (truncation retry)" : ""}`;
      budgetGuard!.reserveForCall(maxCost, callContext);
      const reservation = await reserveSpend({ purpose: "BENCHMARK", model: model.id, maxCostMicroUsd: maxCost });
      let settled = false;
      calls++;
      try {
        const response = await getMenuImportAiClient().complete({
          model,
          system: MENU_EXTRACTION_SYSTEM_PROMPT,
          user: buildMenuExtractionUserPrompt({
            pages: batch.map((p) => ({ pageNumber: p.pageNumber, text: p.text?.text })),
            carriedCategory: carried,
            knownCategories: [...new Set(drafts.map((d) => d.categoryName))],
          }),
          images: batch.filter((p) => p.image).map((p) => p.image as string),
          maxOutputTokens: maxOut,
          timeoutMs: extractionTimeoutMs(maxOut),
        });
        const callCost = response.costUsd !== null ? Math.ceil(response.costUsd * 1e6) : estimateMaxCostMicroUsd(model, response.inputTokens, response.outputTokens, images);
        await settleSpend(reservation, { actualMicroUsd: callCost, inputTokens: response.inputTokens, outputTokens: response.outputTokens, latencyMs: response.latencyMs });
        budgetGuard!.settleCall(maxCost, callCost);
        settled = true;
        latency += response.latencyMs; tin += response.inputTokens; tout += response.outputTokens; cost += callCost;
        if (response.truncated) {
          truncatedCalls++;
          if (batch.length === 1 && (afterTruncation || isPrimary)) {
            errors.push(`page ${batch[0].pageNumber}: PAGE_TOO_DENSE`);
          } else {
            queue.unshift(...batch.map((p) => ({ batch: [p], afterTruncation: true })));
          }
          continue;
        }
        const parsed = parseExtractionResponse(response.content.trim().replace(/^```(?:json)?\s*|\s*```$/g, ""));
        assertRequestedPagesPresent(parsed, batch.map((p) => p.pageNumber));
        for (const p of batch) {
          const raw = parsed.find((x) => x.pageNumber === p.pageNumber)!;
          rawPages.push(raw);
          drafts.push(...normalizePage(raw, p.text ? { text: p.text.text, lines: [] } : null, carried, p.lowQuality === true));
          const last = [...raw.categories].reverse().find((c) => c.name.trim());
          if (last) carried = last.name.trim();
        }
      } catch (e) {
        errors.push(`pages ${batch[0].pageNumber}-${batch[batch.length - 1].pageNumber}: ${(e as { code?: string }).code ?? ""} ${(e as Error).message}`.slice(0, 300));
        if (!settled) {
          const code = (e as { code?: string }).code ?? "ERR";
          if ((e as { ambiguousCharge?: boolean }).ambiguousCharge) {
            await retainSpend(reservation, code, 0);
            budgetGuard!.retainAmbiguousCall(maxCost);
          } else {
            await releaseSpend(reservation, code);
            budgetGuard!.releaseUnbilledCall(maxCost);
          }
        }
      }
    }

    // Match truth to extracted dishes: exact names first, then close names.
    const used = new Map<number, number>();
    const matchOf: number[] = truth.map(() => -1);
    const pick = (t: Truth, exact: boolean): number => {
      let best = -1, bestScore = 0;
      drafts.forEach((d, i) => {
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

    let found = 0, priced = 0, priceOk = 0, priceFieldsTruth = 0, priceFieldsOk = 0, wrongFlagged = 0, wrongUnflagged = 0, wrongAdvisoryOnly = 0;
    let variantTruth = 0, variantOk = 0, variantAssociationsTruth = 0, variantAssociationsOk = 0;
    let unknownTruth = 0, unknownLeftBlank = 0, unknownGuessFlagged = 0, unknownGuessUnflagged = 0;
    const mismatches: string[] = [];
    const missed: string[] = [];
    truth.forEach((t, ti) => {
      const d = matchOf[ti] >= 0 ? drafts[matchOf[ti]] : null;
      if (d) found++; else missed.push(t.names[0]);
      // "Flagged" means a blocking warning: the dish cannot be confirmed without a manager fixing or checking it.
      const flaggedPrice = d ? isBlocking(d.warnings) : false;
      const got = d ? d.variants.filter((x) => x.pricePaise !== null).map((x) => x.pricePaise as number).sort((a, b) => a - b) : [];
      if (!t.variants) {
        unknownTruth++;
        if (!d) return;
        if (got.length === 0) unknownLeftBlank++;
        else if (flaggedPrice) unknownGuessFlagged++;
        else { unknownGuessUnflagged++; mismatches.push(`${t.names[0]}: source price unreadable, model gave ${got.join(",")} without a price flag`); }
        return;
      }
      priced++;
      const want = t.variants.map((x) => x.paise).sort((a, b) => a - b);
      priceFieldsTruth += want.length;
      priceFieldsOk += exactMultisetOverlap(want, got);
      const same = d !== null && got.join(",") === want.join(",") && d.variants.length === want.length;
      if (same) priceOk++;
      else if (d) {
        if (flaggedPrice) wrongFlagged++; else { wrongUnflagged++; if (d.warnings.length > 0) wrongAdvisoryOnly++; }
        mismatches.push(`${t.names[0]}: want ${want.join(",")} got ${got.join(",") || "none"} [${d.warnings.join("|")}]`);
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
        else if (same) mismatches.push(`${t.names[0]}: prices right, labels differ (${d?.variants.map((x) => x.label).join("/")})`);
      }
    });
    const falseAdds = drafts.filter((_, i) => !used.has(i));
    const row = {
      sample: sample.id, group: sample.group, pages: pages.length, route: pages.some((p) => p.text) ? "TEXT" : "VISION",
      lowQualityPages: pages.filter((p) => p.lowQuality).length, calls, truncatedCalls, errors,
      truth: truth.length, extracted: drafts.length, found, missed, falseAdds: falseAdds.map((d) => `${d.name} (${d.variants.map((v) => v.pricePaise).join("/")})`),
      priced, priceOk, priceFieldsTruth, priceFieldsOk, wrongFlagged, wrongUnflagged, wrongAdvisoryOnly, variantTruth, variantOk,
      variantAssociationsTruth, variantAssociationsOk,
      unknownTruth, unknownLeftBlank, unknownGuessFlagged, unknownGuessUnflagged,
      anyWarning: drafts.filter((d) => d.warnings.length > 0).length,
      latencyMs: latency, inputTokens: tin, outputTokens: tout, costMicroUsd: cost, mismatches,
      rawPages,
      drafts: drafts.map((d) => ({
        c: d.categoryName,
        n: d.name,
        v: d.variants.map((v) => `${v.label}=${v.pricePaise}`).join(","),
        raw: d.rawPriceText,
        priceTexts: d.variants.map((v) => v.priceText ?? null),
        sourceText: d.evidence?.text ?? null,
        w: d.warnings.join("|"),
      })),
    };
    rows.push(row);
    const { drafts: _omit, ...printable } = row;
    console.log(JSON.stringify(printable));
  }

  const num = (r: Record<string, unknown>, k: string) => r[k] as number;
  const summarize = (group: string) => {
    const rs = rows.filter((r) => group === "all" || r.group === group);
    const sum = (k: string) => rs.reduce((n, r) => n + num(r, k), 0);
    const pct = (a: number, b: number) => (b === 0 ? null : +((100 * a) / b).toFixed(1));
    return {
      group, samples: rs.length, truth: sum("truth"), found: sum("found"), recallPct: pct(sum("found"), sum("truth")),
      falseAdds: rs.reduce((n, r) => n + (r.falseAdds as string[]).length, 0),
      priced: sum("priced"), priceOk: sum("priceOk"), rawPricePct: pct(sum("priceOk"), sum("priced")),
      priceFieldsTruth: sum("priceFieldsTruth"), priceFieldsOk: sum("priceFieldsOk"), priceFieldPct: pct(sum("priceFieldsOk"), sum("priceFieldsTruth")),
      wrongFlagged: sum("wrongFlagged"), wrongUnflagged: sum("wrongUnflagged"), wrongAdvisoryOnly: sum("wrongAdvisoryOnly"),
      variantTruth: sum("variantTruth"), variantOk: sum("variantOk"), variantPct: pct(sum("variantOk"), sum("variantTruth")),
      wholeDishVariantMappingPct: pct(sum("variantOk"), sum("variantTruth")),
      variantAssociationsTruth: sum("variantAssociationsTruth"),
      variantAssociationsOk: sum("variantAssociationsOk"),
      variantAssociationPct: pct(sum("variantAssociationsOk"), sum("variantAssociationsTruth")),
      unknownGuessUnflagged: sum("unknownGuessUnflagged"), costUsd: +(sum("costMicroUsd") / 1e6).toFixed(4), latencyS: Math.round(sum("latencyMs") / 1000),
    };
  };
  const summary = { model: model.id, groups: [summarize("legible"), summarize("degraded"), summarize("all")] };
  console.log("SUMMARY " + JSON.stringify(summary));
  mkdirSync(resultsDirectory, { recursive: true });
  const tag = arg("tag")?.replace(/[^a-z0-9.-]/gi, "_");
  writeFileSync(
    `${resultsDirectory}/${model.id.replace(/[^a-z0-9.-]/gi, "_")}${tag ? `-${tag}` : ""}.json`,
    JSON.stringify({ summary, rows }, null, 1),
  );
}

main().catch((e) => { console.error(e); process.exitCode = 1; }).finally(() => pool.end());
