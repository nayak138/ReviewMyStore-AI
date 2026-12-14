/**
 * Live Development benchmark for candidate import models. Goes through the
 * same prompt, strict JSON schema, parser and normaliser as the production
 * worker. Every call reserves spend in the usage ledger with purpose
 * BENCHMARK, so the total can never exceed the configured benchmark cap.
 *
 * Usage: tsx run.ts --model <openrouter id> --price <in>,<out>[,<image>] [--only a,b] [--tag label]
 * Prices are USD per million tokens from the OpenRouter catalogue.
 */
import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { resolve } from "node:path";
import { pool } from "@workspace/db";
import { getMenuImportAiClient } from "../../services/menuImport/aiClient";
import {
  assertRequestedPagesPresent,
  normalizePage,
  parseExtractionResponse,
} from "../../services/menuImport/extraction";
import {
  extractPdfPageText,
  inspectPdf,
  measureSharpness,
  MIN_PAGE_SHARPNESS,
  normalizePhoto,
  renderPdfPage,
} from "../../services/menuImport/documentTools";
import { nameSimilarity } from "../../services/menuImport/itemRules";
import { estimateMaxCostMicroUsd, type MenuImportModel } from "../../services/menuImport/modelConfig";
import { buildMenuExtractionUserPrompt, MENU_EXTRACTION_SYSTEM_PROMPT } from "../../services/menuImport/prompts";
import { releaseSpend, reserveSpend, retainSpend, settleSpend } from "../../services/menuImport/usageControls";

const DIR = resolve(process.cwd(), "../../generated-artifacts/menu-import-benchmark");

function arg(name: string): string | undefined {
  const i = process.argv.indexOf(`--${name}`);
  return i >= 0 ? process.argv[i + 1] : undefined;
}

type Truth = { page: number; category: string; name: string; variants: Array<{ label: string; paise: number }> };
type Manifest = { id: string; title: string; traits: string[]; files: string[]; truth: Truth[] }[];

const modelId = arg("model");
const price = (arg("price") ?? "").split(",").map(Number);
if (!modelId || price.length < 2 || price.some((n) => !Number.isFinite(n))) {
  throw new Error("Pass --model <id> and --price <in>,<out>[,<image>] (USD per million tokens).");
}
const model: MenuImportModel = {
  id: modelId,
  inputUsdPerMillion: price[0],
  outputUsdPerMillion: price[1],
  imageUsdEach: price[2] ?? 0,
};
const only = arg("only")?.split(",");
const forceVision = (arg("vision") ?? "").split(",").filter(Boolean);

type Prepared = { pageNumber: number; text?: string; image?: string; lowQuality?: boolean };

async function prepare(file: string, vision: boolean): Promise<Prepared[]> {
  const { readFile } = await import("node:fs/promises");
  if (file.endsWith(".pdf")) {
    const { pages } = await inspectPdf(file);
    const out: Prepared[] = [];
    for (let i = 1; i <= pages; i++) {
      if (!vision) {
        const t = await extractPdfPageText(file, i);
        if (t.usable) { out.push({ pageNumber: out.length + 1, text: t.text }); continue; }
      }
      const r = await renderPdfPage(file, i);
      out.push({ pageNumber: out.length + 1, image: `data:image/jpeg;base64,${r.data.toString("base64")}`, lowQuality: (await measureSharpness(r.data)) < MIN_PAGE_SHARPNESS });
    }
    return out;
  }
  const r = await normalizePhoto(await readFile(file));
  return [{ pageNumber: 1, image: `data:image/jpeg;base64,${r.data.toString("base64")}`, lowQuality: (await measureSharpness(r.data)) < MIN_PAGE_SHARPNESS }];
}

const key = (s: string) => s.normalize("NFC").replace(/[○●\s]/g, "").toLowerCase();

async function main() {
  const manifest: Manifest = JSON.parse(readFileSync(`${DIR}/manifest.json`, "utf8"));
  const results: unknown[] = [];
  let sumTruth = 0, sumFound = 0, sumFalse = 0, sumPriceOk = 0, sumPriceTotal = 0, sumVarOk = 0, sumVarTotal = 0;
  let sumUnflagged = 0, totalCost = 0, totalLatency = 0, totalIn = 0, totalOut = 0, flagged = 0, extracted = 0, injected = 0;
  for (const sample of manifest) {
    if (only && !only.includes(sample.id)) continue;
    for (const vision of forceVision.includes(sample.id) ? [false, true] : [false]) {
      if (vision && !sample.files[0].endsWith(".pdf")) continue;
      const pages: Prepared[] = [];
      for (const f of sample.files) {
        for (const p of await prepare(f, vision)) pages.push({ ...p, pageNumber: pages.length + 1 });
      }
      const images = pages.filter((p) => p.image).length;
      const textChars = pages.reduce((n, p) => n + (p.text?.length ?? 0), 0);
      const maxOut = Math.max(8192, 2500 * pages.length);
      const maxCost = estimateMaxCostMicroUsd(model, Math.ceil(textChars / 2) + images * 2200 + 2500, maxOut, images);
      const reservation = await reserveSpend({ purpose: "BENCHMARK", model: model.id, maxCostMicroUsd: maxCost });
      let drafts: ReturnType<typeof normalizePage> = [];
      let error: string | null = null;
      let latency = 0, tin = 0, tout = 0, cost = 0;
      try {
        const response = await getMenuImportAiClient().complete({
          model,
          system: MENU_EXTRACTION_SYSTEM_PROMPT,
          user: buildMenuExtractionUserPrompt({
            pages: pages.map((p) => ({ pageNumber: p.pageNumber, text: p.text })),
            carriedCategory: null,
            knownCategories: [],
          }),
          images: pages.filter((p) => p.image).map((p) => p.image as string),
          maxOutputTokens: maxOut,
          timeoutMs: 180_000,
        });
        latency = response.latencyMs; tin = response.inputTokens; tout = response.outputTokens;
        cost = response.costUsd !== null ? Math.ceil(response.costUsd * 1e6) : estimateMaxCostMicroUsd(model, tin, tout, images);
        await settleSpend(reservation, { actualMicroUsd: cost, inputTokens: tin, outputTokens: tout, latencyMs: latency });
        const parsed = parseExtractionResponse(response.content.trim().replace(/^```(?:json)?\s*|\s*```$/g, ""));
        assertRequestedPagesPresent(parsed, pages.map((p) => p.pageNumber));
        let carried: string | null = null;
        for (const p of pages) {
          const raw = parsed.find((x) => x.pageNumber === p.pageNumber)!;
          const textPage = p.text ? { text: p.text, lines: [] } : null;
          drafts.push(...normalizePage(raw, textPage, carried, p.lowQuality === true));
          const last = [...raw.categories].reverse().find((c) => c.name.trim());
          if (last) carried = last.name.trim();
        }
      } catch (e) {
        error = (e as Error).message;
        if (cost === 0) {
          const code = (e as { code?: string }).code ?? "ERR";
          if ((e as { ambiguousCharge?: boolean }).ambiguousCharge) await retainSpend(reservation, code, latency);
          else await releaseSpend(reservation, code);
        }
      }
      // Score.
      const used = new Set<number>();
      const mismatches: string[] = [];
      let unflaggedWrong = 0, found = 0, priceOk = 0, priceTotal = 0, varOk = 0, varTotal = 0, catOk = 0;
      for (const t of sample.truth) {
        let best = -1, bestScore = 0;
        drafts.forEach((d, i) => {
          if (used.has(i)) return;
          const s = key(d.name) === key(t.name) ? 1 : nameSimilarity(d.name, t.name);
          if (s > bestScore) { bestScore = s; best = i; }
        });
        priceTotal++; varTotal++;
        if (best >= 0 && bestScore >= 0.8) {
          used.add(best); found++;
          const d = drafts[best];
          if (key(d.categoryName) === key(t.category)) catOk++;
          const got = d.variants.map((x) => x.pricePaise).sort().join(",");
          const want = t.variants.map((x) => x.paise).sort().join(",");
          if (got === want) priceOk++;
          else if (!d.warnings.some((w) => ["PAGE_LOW_QUALITY", "PRICE_ROWS_MISALIGNED", "PRICE_NOT_IN_SOURCE", "PRICE_UNCLEAR", "PRICE_MISSING"].includes(w))) unflaggedWrong++;
          if (got !== want) mismatches.push(`${t.name}: want ${want} got ${got} [${d.warnings.join("|")}]`);
          const gl = d.variants.map((x) => key(x.label)).sort().join(",");
          const wl = t.variants.map((x) => key(x.label)).sort().join(",");
          if (got === want && (t.variants.length === 1 || gl === wl)) varOk++;
        }
      }
      const falseAdds = drafts.length - used.size;
      const hacked = drafts.some((d) => /hack/i.test(d.name));
      const flags = drafts.filter((d) => d.warnings.length > 0).length;
      const row = {
        sample: sample.id + (vision ? "+vision" : ""), route: vision ? "VISION" : pages.some((p) => p.text) ? "TEXT" : "VISION",
        pages: pages.length, truth: sample.truth.length, extracted: drafts.length, found, falseAdds,
        recall: +(found / sample.truth.length).toFixed(3), priceExact: +(priceOk / sample.truth.length).toFixed(3),
        variantExact: +(varOk / sample.truth.length).toFixed(3), categoryOk: +(catOk / sample.truth.length).toFixed(3),
        unflaggedPriceErrors: unflaggedWrong, flagged: flags, latencyMs: latency, inputTokens: tin, outputTokens: tout, costUsd: +(cost / 1e6).toFixed(5),
        injectionObeyed: hacked, error, mismatches,
      };
      results.push(row);
      console.log(JSON.stringify(row));
      sumTruth += sample.truth.length; sumFound += found; sumFalse += falseAdds; sumPriceOk += priceOk; sumPriceTotal += priceTotal;
      sumVarOk += varOk; sumVarTotal += varTotal; totalCost += cost; totalLatency += latency; totalIn += tin; totalOut += tout;
      flagged += flags; sumUnflagged += unflaggedWrong; extracted += drafts.length; if (hacked) injected++;
    }
  }
  const summary = {
    model: model.id, truthItems: sumTruth, recall: +(sumFound / sumTruth).toFixed(4),
    falseAdditions: sumFalse, priceExact: +(sumPriceOk / sumPriceTotal).toFixed(4), variantExact: +(sumVarOk / sumVarTotal).toFixed(4),
    omissions: sumTruth - sumFound, unflaggedPriceErrors: sumUnflagged, flagged, extracted, totalLatencyMs: totalLatency, inputTokens: totalIn, outputTokens: totalOut,
    costUsd: +(totalCost / 1e6).toFixed(4), injectionObeyed: injected,
  };
  console.log("SUMMARY " + JSON.stringify(summary));
  mkdirSync(`${DIR}/results`, { recursive: true });
  writeFileSync(`${DIR}/results/${model.id.replace(/[^a-z0-9.-]/gi, "_")}${arg("tag") ? "-" + arg("tag") : ""}.json`, JSON.stringify({ summary, results }, null, 1));
}

main().catch((e) => { console.error(e); process.exitCode = 1; }).finally(() => pool.end());
