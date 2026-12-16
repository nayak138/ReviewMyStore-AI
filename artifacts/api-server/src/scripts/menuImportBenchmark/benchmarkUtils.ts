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
}): { datasetId: string; verifiedSamples: number } {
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
  for (const entry of record.source_files ?? []) {
    if (!entry?.path || !entry?.sha256) {
      throw new Error("FREEZE_INVALID_SOURCE_ENTRY: Every source_files entry requires path and sha256.");
    }
    if (sourceByPath.has(entry.path)) {
      throw new Error(`FREEZE_DUPLICATE_SOURCE_ENTRY: Duplicate source file "${entry.path}".`);
    }
    sourceByPath.set(entry.path, entry.sha256);
  }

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

  return { datasetId: record.dataset_id, verifiedSamples: manifest.length };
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
}
