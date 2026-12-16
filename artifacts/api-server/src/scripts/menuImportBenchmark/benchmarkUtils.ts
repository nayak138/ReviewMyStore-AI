import { createHash } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import { dirname, isAbsolute, relative, resolve } from "node:path";

export const MARATHON_3_EXCLUDED_IDS = new Set([
  "sadan",
  "ncert",
  "alex",
  "radha",
  "godavary",
  "goa-board",
  "cocktail",
]);

export type BenchmarkSample = {
  id: string;
  group: "legible" | "degraded";
  file: string;
  truth: string;
  title: string;
  source?: string;
  license?: string;
  traits?: string[];
};

export type TruthEntry = {
  category: string;
  names: string[];
  variants: Array<{ label: string; paise: number }> | null;
};

export type FreezeFileEntry = {
  sample_id?: string;
  path: string;
  sha256: string;
};

export type FreezeRecord = {
  dataset_id: string;
  status: string;
  frozen_at_utc: string | null;
  manifest_sha256: string | null;
  truth_files: FreezeFileEntry[];
  source_files: FreezeFileEntry[];
  label_review_file?: string;
  label_review_sha256: string | null;
  labelers?: string[];
  model_evaluation_started_at_utc?: string | null;
};

const LABEL_REVIEW_REQUIRED_COLUMNS = [
  "sample_id",
  "page",
  "location",
  "dish_name",
  "variant_label",
  "price_inr",
  "source_file_sha256",
  "transcriber",
  "verifier",
  "verification_source",
  "status",
  "adjudication_note",
] as const;

function parseCsvLine(line: string): string[] {
  const cells: string[] = [];
  let cell = "";
  let quoted = false;
  for (let index = 0; index < line.length; index += 1) {
    const char = line[index];
    if (quoted) {
      if (char === '"' && line[index + 1] === '"') {
        cell += '"';
        index += 1;
      } else if (char === '"') {
        quoted = false;
      } else {
        cell += char;
      }
    } else if (char === '"') {
      quoted = true;
    } else if (char === ",") {
      cells.push(cell);
      cell = "";
    } else {
      cell += char;
    }
  }
  if (quoted) throw new Error("FREEZE_LABEL_REVIEW_INVALID_CSV: unterminated quoted field.");
  cells.push(cell);
  return cells;
}

export function sha256File(filePath: string): string {
  const hash = createHash("sha256");
  hash.update(readFileSync(filePath));
  return hash.digest("hex");
}

export function resolveInside(root: string, relativePath: string, kind: string): string {
  const fullPath = resolve(root, relativePath);
  const fromRoot = relative(root, fullPath);
  if (
    !relativePath ||
    isAbsolute(fromRoot) ||
    fromRoot === ".." ||
    fromRoot.startsWith(`..${process.platform === "win32" ? "\\" : "/"}`)
  ) {
    throw new Error(`${kind} path must stay inside its configured directory.`);
  }
  return fullPath;
}

export function parseTruthFile(path: string): TruthEntry[] {
  const out: TruthEntry[] = [];
  let category = "";
  for (const raw of readFileSync(path, "utf8").split("\n")) {
    const line = raw.trim();
    if (!line) continue;
    if (line.startsWith("#")) {
      category = line.slice(1).trim();
      continue;
    }
    const cut = line.lastIndexOf(" = ");
    if (cut < 0) throw new Error(`Bad truth line in ${path}: ${line}`);
    const names = line
      .slice(0, cut)
      .split(" ~ ")
      .map((s) => s.trim());
    const value = line.slice(cut + 3).trim();
    const paise = (s: string) => {
      const n = Number(s);
      if (!Number.isFinite(n) || n < 0) {
        throw new Error(`Invalid INR price "${s}" in ${path}: ${line}`);
      }
      return Math.round(n * 100);
    };
    const variants =
      value === "?"
        ? null
        : value.includes(":")
          ? value.split(",").map((v) => {
              const sep = v.lastIndexOf(":");
              if (sep < 0) throw new Error(`Bad variant "${v}" in ${path}: ${line}`);
              return { label: v.slice(0, sep).trim(), paise: paise(v.slice(sep + 1).trim()) };
            })
          : [{ label: "Regular", paise: paise(value) }];
    out.push({ category, names, variants });
  }
  return out;
}

export const normalizeMatchKey = (s: string) =>
  s.normalize("NFC").replace(/[\s.]/g, "").toLowerCase();

const VARIANT_LABEL_ALIASES: Record<string, string> = {
  "फुल": "full",
  "हाफ": "half",
};

export const normalizeVariantLabel = (s: string) =>
  VARIANT_LABEL_ALIASES[s.trim()] ?? normalizeMatchKey(s);

export function exactMultisetOverlap<T extends string | number>(
  expected: T[],
  actual: T[],
): number {
  const remaining = new Map<T, number>();
  for (const item of actual) remaining.set(item, (remaining.get(item) ?? 0) + 1);
  let matched = 0;
  for (const item of expected) {
    const count = remaining.get(item) ?? 0;
    if (count > 0) {
      matched += 1;
      remaining.set(item, count - 1);
    }
  }
  return matched;
}

export function verifyFreezeRecord(options: {
  freezeRecordPath: string;
  manifestPath: string;
  filesDirectory: string;
  enforceExcludedIds?: boolean;
}): { datasetId: string; verifiedSamples: number; verifiedLabelRows: number } {
  const { freezeRecordPath, manifestPath, filesDirectory, enforceExcludedIds = true } = options;
  if (!existsSync(freezeRecordPath)) {
    throw new Error(`FREEZE_MISSING: Freeze record not found at ${freezeRecordPath}.`);
  }
  const record = JSON.parse(readFileSync(freezeRecordPath, "utf8")) as FreezeRecord;
  if (!record || typeof record !== "object") {
    throw new Error("FREEZE_INVALID: Freeze record must be a JSON object.");
  }
  if (record.status !== "FROZEN") {
    throw new Error(
      `FREEZE_NOT_FROZEN: Dataset "${record.dataset_id ?? "unknown"}" has status "${record.status}". Live evaluation requires status "FROZEN".`,
    );
  }
  if (!record.frozen_at_utc || Number.isNaN(Date.parse(record.frozen_at_utc))) {
    throw new Error("FREEZE_MISSING_TIMESTAMP: frozen_at_utc must be a valid ISO timestamp.");
  }
  if (!existsSync(manifestPath)) {
    throw new Error(`FREEZE_MANIFEST_MISSING: Manifest not found at ${manifestPath}.`);
  }
  const actualManifestHash = sha256File(manifestPath);
  if (!record.manifest_sha256 || record.manifest_sha256 !== actualManifestHash) {
    throw new Error(
      `FREEZE_MANIFEST_MISMATCH: manifest.json sha256 mismatch (expected ${record.manifest_sha256}, actual ${actualManifestHash}).`,
    );
  }

  const manifestDir = dirname(manifestPath);
  const labelReviewRel = record.label_review_file ?? "labels-review.csv";
  const labelReviewPath = resolveInside(manifestDir, labelReviewRel, "Label review");
  if (!record.label_review_sha256) {
    throw new Error("FREEZE_LABEL_REVIEW_MISSING_HASH: label_review_sha256 is required.");
  }
  if (!existsSync(labelReviewPath)) {
    throw new Error(`FREEZE_LABEL_REVIEW_MISSING: ${labelReviewPath} not found.`);
  }
  const actualLabelReviewHash = sha256File(labelReviewPath);
  if (record.label_review_sha256 !== actualLabelReviewHash) {
    throw new Error(
      `FREEZE_LABEL_REVIEW_MISMATCH: ${labelReviewRel} sha256 mismatch (expected ${record.label_review_sha256}, actual ${actualLabelReviewHash}).`,
    );
  }

  const manifest: BenchmarkSample[] = JSON.parse(readFileSync(manifestPath, "utf8"));
  if (!Array.isArray(manifest) || manifest.length === 0) {
    throw new Error("FREEZE_EMPTY_MANIFEST: Manifest must contain at least one sample.");
  }

  const truthByPath = new Map<string, string>();
  for (const entry of record.truth_files ?? []) {
    if (!entry?.path || !entry?.sha256) {
      throw new Error("FREEZE_INVALID_TRUTH_ENTRY: Every truth_files entry requires path and sha256.");
    }
    if (truthByPath.has(entry.path)) {
      throw new Error(`FREEZE_DUPLICATE_TRUTH_ENTRY: Duplicate truth file "${entry.path}".`);
    }
    truthByPath.set(entry.path, entry.sha256);
  }

  const sourceByPath = new Map<string, string>();
  const sourceHashBySampleId = new Map<string, string>();
  for (const entry of record.source_files ?? []) {
    if (!entry?.path || !entry?.sha256) {
      throw new Error("FREEZE_INVALID_SOURCE_ENTRY: Every source_files entry requires path and sha256.");
    }
    if (sourceByPath.has(entry.path)) {
      throw new Error(`FREEZE_DUPLICATE_SOURCE_ENTRY: Duplicate source file "${entry.path}".`);
    }
    sourceByPath.set(entry.path, entry.sha256);
    if (entry.sample_id) sourceHashBySampleId.set(entry.sample_id, entry.sha256);
  }

  const manifestIds = new Set(manifest.map((sample) => sample.id));
  const expectedLabelRows = new Map<string, number>();
  for (const sample of manifest) {
    if (enforceExcludedIds && MARATHON_3_EXCLUDED_IDS.has(sample.id)) {
      throw new Error(
        `FREEZE_TUNING_OVERLAP: Sample "${sample.id}" overlaps the excluded Marathon 3 tuning set.`,
      );
    }

    const expectedTruthHash = truthByPath.get(sample.truth);
    if (!expectedTruthHash) {
      throw new Error(`FREEZE_TRUTH_UNLISTED: Truth file "${sample.truth}" is not in freeze record.`);
    }
    const truthFullPath = resolveInside(manifestDir, sample.truth, "Truth");
    if (!existsSync(truthFullPath)) {
      throw new Error(`FREEZE_TRUTH_MISSING: Truth file "${sample.truth}" does not exist.`);
    }
    const actualTruthHash = sha256File(truthFullPath);
    if (actualTruthHash !== expectedTruthHash) {
      throw new Error(
        `FREEZE_TRUTH_MISMATCH: Truth file "${sample.truth}" sha256 mismatch (expected ${expectedTruthHash}, actual ${actualTruthHash}).`,
      );
    }
    for (const truth of parseTruthFile(truthFullPath)) {
      const expectedPrices = truth.variants ?? [{ label: "Regular", paise: -1 }];
      for (const variant of expectedPrices) {
        const price = variant.paise < 0 ? "?" : String(variant.paise);
        const signature = JSON.stringify([sample.id, truth.names[0], variant.label, price]);
        expectedLabelRows.set(signature, (expectedLabelRows.get(signature) ?? 0) + 1);
      }
    }

    const expectedSourceHash = sourceByPath.get(sample.file);
    if (!expectedSourceHash) {
      throw new Error(`FREEZE_SOURCE_UNLISTED: Source file "${sample.file}" is not in freeze record.`);
    }
    const sourceFullPath = resolveInside(filesDirectory, sample.file, "Source");
    if (!existsSync(sourceFullPath)) {
      throw new Error(`FREEZE_SOURCE_MISSING: Source file "${sample.file}" does not exist.`);
    }
    const actualSourceHash = sha256File(sourceFullPath);
    if (actualSourceHash !== expectedSourceHash) {
      throw new Error(
        `FREEZE_SOURCE_MISMATCH: Source file "${sample.file}" sha256 mismatch (expected ${expectedSourceHash}, actual ${actualSourceHash}).`,
      );
    }
  }

  const reviewLines = readFileSync(labelReviewPath, "utf8")
    .replace(/^\uFEFF/, "")
    .split(/\r?\n/)
    .filter((line) => line.length > 0);
  if (reviewLines.length < 2) {
    throw new Error("FREEZE_LABEL_REVIEW_EMPTY: A frozen set requires independently verified label rows.");
  }
  const headers = parseCsvLine(reviewLines[0]);
  const indexByHeader = new Map(headers.map((header, index) => [header, index]));
  for (const required of LABEL_REVIEW_REQUIRED_COLUMNS) {
    if (!indexByHeader.has(required)) {
      throw new Error(`FREEZE_LABEL_REVIEW_HEADER_MISSING: Required column "${required}" is missing.`);
    }
  }
  let verifiedLabelRows = 0;
  for (let index = 1; index < reviewLines.length; index += 1) {
    const lineNumber = index + 1;
    const cells = parseCsvLine(reviewLines[index]);
    if (cells.length !== headers.length) {
      throw new Error(`FREEZE_LABEL_REVIEW_COLUMN_COUNT: CSV row ${lineNumber} has an unexpected number of columns.`);
    }
    const value = (name: (typeof LABEL_REVIEW_REQUIRED_COLUMNS)[number]) =>
      cells[indexByHeader.get(name)!].trim();
    const sampleId = value("sample_id");
    if (!manifestIds.has(sampleId)) {
      throw new Error(`FREEZE_LABEL_REVIEW_UNKNOWN_SAMPLE: CSV row ${lineNumber} refers to "${sampleId}".`);
    }
    const page = value("page");
    if (!/^[1-9]\d*$/.test(page)) {
      throw new Error(`FREEZE_LABEL_REVIEW_PAGE_UNLOCATED: CSV row ${lineNumber} needs a numeric source page.`);
    }
    for (const required of [
      "location",
      "dish_name",
      "transcriber",
      "verifier",
      "verification_source",
    ] as const) {
      if (!value(required)) {
        throw new Error(`FREEZE_LABEL_REVIEW_FIELD_MISSING: CSV row ${lineNumber} is missing "${required}".`);
      }
    }
    const verifier = value("verifier").toUpperCase();
    if (verifier.includes("PENDING") || verifier === value("transcriber").toUpperCase()) {
      throw new Error(`FREEZE_LABEL_REVIEW_VERIFIER_PENDING: CSV row ${lineNumber} lacks an independent verifier.`);
    }
    if (value("status") !== "VERIFIED_INDEPENDENTLY") {
      throw new Error(`FREEZE_LABEL_REVIEW_STATUS: CSV row ${lineNumber} is not VERIFIED_INDEPENDENTLY.`);
    }
    const rowSourceHash = value("source_file_sha256");
    const expectedSourceHash = sourceHashBySampleId.get(sampleId);
    if (!rowSourceHash || !expectedSourceHash || rowSourceHash !== expectedSourceHash) {
      throw new Error(`FREEZE_LABEL_REVIEW_SOURCE_MISMATCH: CSV row ${lineNumber} does not match its frozen source hash.`);
    }
    const price = value("price_inr");
    if (price !== "?" && (!/^\d+(?:\.\d{1,2})?$/.test(price) || !Number.isFinite(Number(price)))) {
      throw new Error(`FREEZE_LABEL_REVIEW_PRICE_INVALID: CSV row ${lineNumber} has an invalid INR price.`);
    }
    const priceInPaise = price === "?" ? "?" : String(Math.round(Number(price) * 100));
    const signature = JSON.stringify([
      sampleId,
      value("dish_name"),
      value("variant_label"),
      priceInPaise,
    ]);
    const expectedCount = expectedLabelRows.get(signature) ?? 0;
    if (expectedCount === 0) {
      throw new Error(`FREEZE_LABEL_REVIEW_TRUTH_MISMATCH: CSV row ${lineNumber} is not present in the hashed truth files.`);
    }
    if (expectedCount === 1) expectedLabelRows.delete(signature);
    else expectedLabelRows.set(signature, expectedCount - 1);
    verifiedLabelRows += 1;
  }
  const missingLabelRows = [...expectedLabelRows.values()].reduce((sum, count) => sum + count, 0);
  if (missingLabelRows > 0) {
    throw new Error(`FREEZE_LABEL_REVIEW_INCOMPLETE: ${missingLabelRows} truth price rows have no independent verification record.`);
  }

  return { datasetId: record.dataset_id, verifiedSamples: manifest.length, verifiedLabelRows };
}

export class RunBudgetGuard {
  readonly maxCostMicroUsd: number;
  readonly maxCalls: number;
  private callsMade = 0;
  private settledMicroUsd = 0;
  private inFlightMicroUsd = 0;
  private retainedAmbiguousMicroUsd = 0;

  constructor(options: { maxCostUsd: number; maxCalls: number }) {
    if (!Number.isFinite(options.maxCostUsd) || options.maxCostUsd <= 0) {
      throw new Error("RUN_BUDGET_INVALID: maxCostUsd must be a positive finite number.");
    }
    if (!Number.isInteger(options.maxCalls) || options.maxCalls <= 0) {
      throw new Error("RUN_CALL_LIMIT_INVALID: maxCalls must be a positive integer.");
    }
    this.maxCostMicroUsd = Math.round(options.maxCostUsd * 1e6);
    this.maxCalls = options.maxCalls;
  }

  get committedMicroUsd(): number {
    return this.settledMicroUsd + this.inFlightMicroUsd + this.retainedAmbiguousMicroUsd;
  }

  snapshot() {
    return {
      callsMade: this.callsMade,
      maxCalls: this.maxCalls,
      settledMicroUsd: this.settledMicroUsd,
      inFlightMicroUsd: this.inFlightMicroUsd,
      retainedAmbiguousMicroUsd: this.retainedAmbiguousMicroUsd,
      committedMicroUsd: this.committedMicroUsd,
      maxCostMicroUsd: this.maxCostMicroUsd,
    };
  }

  reserveForCall(estimatedMaxCostMicroUsd: number, context: string): void {
    if (!Number.isFinite(estimatedMaxCostMicroUsd) || estimatedMaxCostMicroUsd < 0) {
      throw new Error(`RUN_BUDGET_INVALID_ESTIMATE: invalid estimate for ${context}.`);
    }
    if (this.callsMade + 1 > this.maxCalls) {
      throw new Error(
        `RUN_CALL_LIMIT_EXCEEDED: ${context} would exceed hard per-run call ceiling (${this.callsMade}/${this.maxCalls} calls already made).`,
      );
    }
    if (this.committedMicroUsd + estimatedMaxCostMicroUsd > this.maxCostMicroUsd) {
      throw new Error(
        `RUN_BUDGET_EXCEEDED: ${context} reservation ($${(estimatedMaxCostMicroUsd / 1e6).toFixed(4)}) would exceed hard per-run ceiling ($${(this.committedMicroUsd / 1e6).toFixed(4)} committed of $${(this.maxCostMicroUsd / 1e6).toFixed(4)} max).`,
      );
    }
    this.callsMade += 1;
    this.inFlightMicroUsd += estimatedMaxCostMicroUsd;
  }

  settleCall(reservedMicroUsd: number, actualMicroUsd: number): void {
    this.inFlightMicroUsd = Math.max(0, this.inFlightMicroUsd - reservedMicroUsd);
    this.settledMicroUsd += Math.max(0, actualMicroUsd);
  }

  retainAmbiguousCall(reservedMicroUsd: number): void {
    this.inFlightMicroUsd = Math.max(0, this.inFlightMicroUsd - reservedMicroUsd);
    this.retainedAmbiguousMicroUsd += Math.max(0, reservedMicroUsd);
  }

  releaseUnbilledCall(reservedMicroUsd: number): void {
    this.inFlightMicroUsd = Math.max(0, this.inFlightMicroUsd - reservedMicroUsd);
  }

  /** Undo a budget reservation when the Development ledger rejects before a provider call starts. */
  cancelBeforeProvider(reservedMicroUsd: number): void {
    this.inFlightMicroUsd = Math.max(0, this.inFlightMicroUsd - reservedMicroUsd);
    this.callsMade = Math.max(0, this.callsMade - 1);
  }
}
