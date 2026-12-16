import test from "node:test";
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  exactMultisetOverlap,
  parseTruthFile,
  RunBudgetGuard,
  sha256File,
  verifyFreezeRecord,
} from "./benchmarkUtils";

test("parseTruthFile parses regular dishes, multi-variant dishes, aliases, and unreadable prices", () => {
  const dir = mkdtempSync(join(tmpdir(), "bench-truth-"));
  try {
    const file = join(dir, "sample.truth.txt");
    writeFileSync(
      file,
      [
        "# Sandwiches",
        "Paneer Tikka Sandwich ~ Paneer Sandwich = Regular:129,Grilled:139",
        "Pizza Sandwich = 99",
        "Mystery Dish = ?",
      ].join("\n"),
    );
    const parsed = parseTruthFile(file);
    assert.equal(parsed.length, 3);
    assert.deepEqual(parsed[0].variants, [
      { label: "Regular", paise: 12900 },
      { label: "Grilled", paise: 13900 },
    ]);
    assert.deepEqual(parsed[1].variants, [{ label: "Regular", paise: 9900 }]);
    assert.equal(parsed[2].variants, null);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("exactMultisetOverlap scores individual price fields and variant pairs independently", () => {
  // Dish has 2 expected prices (12900, 13900); model got 1 right and 1 wrong:
  assert.equal(exactMultisetOverlap([12900, 13900], [12900, 14900]), 1);
  // Duplicate prices handled by multiset count, not set membership:
  assert.equal(exactMultisetOverlap([10000, 10000], [10000]), 1);
  // Variant-pair overlap:
  assert.equal(
    exactMultisetOverlap(["regular=12900", "grilled=13900"], ["regular=13900", "grilled=12900"]),
    0,
  );
  assert.equal(
    exactMultisetOverlap(["regular=12900", "grilled=13900"], ["regular=12900", "grilled=13900"]),
    2,
  );
});

test("verifyFreezeRecord fails closed on DRAFT status, hash mismatch, missing files, and Marathon 3 overlap", () => {
  const dir = mkdtempSync(join(tmpdir(), "bench-freeze-"));
  try {
    const assetsDir = join(dir, "assets");
    const manifestPath = join(dir, "manifest.json");
    const truthPath = join(dir, "demo.truth.txt");
    const reviewPath = join(dir, "labels-review.csv");
    const freezePath = join(dir, "freeze-record.json");
    const sourcePath = join(assetsDir, "demo.jpg");
    rmSync(assetsDir, { recursive: true, force: true });
    writeFileSync(truthPath, "# Starters\nIdli = 40\n");
    const reviewHeader =
      "sample_id,page,location,dish_name,variant_label,price_inr,source_file_sha256,transcriber,verifier,verification_source,status,adjudication_note";
    const verifiedReviewRow = [
      "demo-menu",
      "1",
      "Starters row 1",
      "Idli",
      "Regular",
      "40",
      "",
      "transcriber-a",
      "reviewer-b",
      "source image",
      "VERIFIED_INDEPENDENTLY",
      "Checked against the source",
    ];
    mkdirSync(assetsDir, { recursive: true });
    writeFileSync(sourcePath, "fake-image-bytes");
    writeFileSync(
      manifestPath,
      JSON.stringify([
        { id: "demo-menu", group: "legible", file: "demo.jpg", truth: "demo.truth.txt", title: "Demo" },
      ]),
    );
    verifiedReviewRow[6] = sha256File(sourcePath);
    writeFileSync(reviewPath, `${reviewHeader}\n${verifiedReviewRow.join(",")}\n`);

    const validRecord = {
      dataset_id: "heldout-v1",
      status: "FROZEN",
      frozen_at_utc: "2026-12-17T00:00:00.000Z",
      manifest_sha256: sha256File(manifestPath),
      truth_files: [{ sample_id: "demo-menu", path: "demo.truth.txt", sha256: sha256File(truthPath) }],
      source_files: [{ sample_id: "demo-menu", path: "demo.jpg", sha256: sha256File(sourcePath) }],
      label_review_sha256: sha256File(reviewPath),
    };

    // Valid frozen record passes:
    writeFileSync(freezePath, JSON.stringify(validRecord));
    const ok = verifyFreezeRecord({ freezeRecordPath: freezePath, manifestPath, filesDirectory: assetsDir });
    assert.equal(ok.verifiedSamples, 1);
    assert.equal(ok.verifiedLabelRows, 1);

    // Placeholder page labels are not source locators.
    writeFileSync(
      reviewPath,
      `${reviewHeader}\n${[
        ...verifiedReviewRow.slice(0, 1),
        "selected",
        ...verifiedReviewRow.slice(2),
      ].join(",")}\n`,
    );
    writeFileSync(freezePath, JSON.stringify({
      ...validRecord,
      label_review_sha256: sha256File(reviewPath),
    }));
    assert.throws(
      () => verifyFreezeRecord({ freezeRecordPath: freezePath, manifestPath, filesDirectory: assetsDir }),
      /FREEZE_LABEL_REVIEW_PAGE_UNLOCATED/,
    );
    writeFileSync(reviewPath, `${reviewHeader}\n${verifiedReviewRow.join(",")}\n`);

    // DRAFT status rejected:
    writeFileSync(freezePath, JSON.stringify({ ...validRecord, status: "DRAFT" }));
    assert.throws(
      () => verifyFreezeRecord({ freezeRecordPath: freezePath, manifestPath, filesDirectory: assetsDir }),
      /FREEZE_NOT_FROZEN/,
    );

    // A FROZEN marker cannot bypass pending or agent-only review fields.
    writeFileSync(
      reviewPath,
      `${reviewHeader}\n${[
        ...verifiedReviewRow.slice(0, 8),
        "PENDING_SECOND_REVIEWER",
        ...verifiedReviewRow.slice(9, 10),
        "DRAFT_UNVERIFIED",
        verifiedReviewRow[11],
      ].join(",")}\n`,
    );
    writeFileSync(freezePath, JSON.stringify({
      ...validRecord,
      label_review_sha256: sha256File(reviewPath),
    }));
    assert.throws(
      () => verifyFreezeRecord({ freezeRecordPath: freezePath, manifestPath, filesDirectory: assetsDir }),
      /FREEZE_LABEL_REVIEW_VERIFIER_PENDING/,
    );
    writeFileSync(reviewPath, `${reviewHeader}\n${verifiedReviewRow.join(",")}\n`);
    writeFileSync(freezePath, JSON.stringify(validRecord));

    // Tampered truth file rejected:
    writeFileSync(freezePath, JSON.stringify(validRecord));
    writeFileSync(truthPath, "# Starters\nIdli = 50\n");
    assert.throws(
      () => verifyFreezeRecord({ freezeRecordPath: freezePath, manifestPath, filesDirectory: assetsDir }),
      /FREEZE_TRUTH_MISMATCH/,
    );
    writeFileSync(truthPath, "# Starters\nIdli = 40\n");

    // Tampered source asset rejected:
    writeFileSync(sourcePath, "tampered-image-bytes");
    assert.throws(
      () => verifyFreezeRecord({ freezeRecordPath: freezePath, manifestPath, filesDirectory: assetsDir }),
      /FREEZE_SOURCE_MISMATCH/,
    );
    writeFileSync(sourcePath, "fake-image-bytes");

    // Marathon 3 overlap rejected:
    writeFileSync(
      manifestPath,
      JSON.stringify([
        { id: "sadan", group: "legible", file: "demo.jpg", truth: "demo.truth.txt", title: "Overlap" },
      ]),
    );
    writeFileSync(
      freezePath,
      JSON.stringify({ ...validRecord, manifest_sha256: sha256File(manifestPath) }),
    );
    assert.throws(
      () => verifyFreezeRecord({ freezeRecordPath: freezePath, manifestPath, filesDirectory: assetsDir }),
      /FREEZE_TUNING_OVERLAP/,
    );
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("RunBudgetGuard enforces hard per-run cost and provider-call ceilings including retries and ambiguous charges", () => {
  const guard = new RunBudgetGuard({ maxCostUsd: 0.1, maxCalls: 3 });

  // Initial call succeeds & settles at $0.03:
  guard.reserveForCall(40_000, "batch 1");
  guard.settleCall(40_000, 30_000);

  // Second call fails unbilled (still counts toward maxCalls!):
  guard.reserveForCall(40_000, "retry 1");
  guard.releaseUnbilledCall(40_000);

  // Third call hits an ambiguous charge (retains full $0.05 reservation -> $0.08 committed):
  guard.reserveForCall(50_000, "fallback 1");
  guard.retainAmbiguousCall(50_000);

  // Fourth call rejected by maxCalls (3/3):
  assert.throws(() => guard.reserveForCall(10_000, "call 4"), /RUN_CALL_LIMIT_EXCEEDED/);

  // Cost ceiling check on a fresh guard:
  const costGuard = new RunBudgetGuard({ maxCostUsd: 0.05, maxCalls: 10 });
  costGuard.reserveForCall(30_000, "call 1");
  costGuard.settleCall(30_000, 30_000);
  assert.throws(() => costGuard.reserveForCall(25_000, "call 2"), /RUN_BUDGET_EXCEEDED/);
});

test("Option B uses one cumulative guard for primary and eligible fallback attempts", () => {
  const guard = new RunBudgetGuard({ maxCostUsd: 1, maxCalls: 32 });
  for (let index = 0; index < 28; index += 1) {
    guard.reserveForCall(10_000, `Haiku primary/retry ${index + 1}`);
    guard.settleCall(10_000, 8_000);
  }
  for (let index = 0; index < 4; index += 1) {
    guard.reserveForCall(40_000, `Sonnet eligible fallback ${index + 1}`);
    guard.settleCall(40_000, 30_000);
  }
  assert.equal(guard.snapshot().callsMade, 32);
  assert.throws(
    () => guard.reserveForCall(1, "another Sonnet fallback"),
    /RUN_CALL_LIMIT_EXCEEDED/,
  );
  assert.equal(guard.snapshot().callsMade, 32);

  const rejectedBeforeProvider = new RunBudgetGuard({ maxCostUsd: 1, maxCalls: 1 });
  rejectedBeforeProvider.reserveForCall(50_000, "reservation attempt");
  rejectedBeforeProvider.cancelBeforeProvider(50_000);
  assert.equal(rejectedBeforeProvider.snapshot().callsMade, 0);
  rejectedBeforeProvider.reserveForCall(50_000, "reservation retry");
  assert.equal(rejectedBeforeProvider.snapshot().callsMade, 1);
});
