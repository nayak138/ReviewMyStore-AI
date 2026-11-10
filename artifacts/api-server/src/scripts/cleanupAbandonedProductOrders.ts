import { pool } from "@workspace/db";
import {
  ABANDONED_PRODUCT_ORDER_CLEANUP_BATCH_SIZE,
  cleanupAbandonedProductOrderPersonalData,
} from "../services/productOrderService";

const args = process.argv.slice(2);
const applyChanges = args.includes("--apply");
const confirmed = args.includes("--confirm-abandoned-order-retention");
const allowedArgs = new Set(["--apply", "--confirm-abandoned-order-retention", "--batch-size"]);

function parseArguments(): number {
  let batchSize = ABANDONED_PRODUCT_ORDER_CLEANUP_BATCH_SIZE;
  for (let index = 0; index < args.length; index++) {
    const arg = args[index];
    if (!allowedArgs.has(arg)) throw new Error(`Unknown argument: ${arg}`);
    if (arg === "--batch-size") {
      const value = args[++index];
      if (!value || !/^\d+$/.test(value)) throw new Error("--batch-size requires a positive integer");
      batchSize = Number(value);
    }
  }
  if (applyChanges !== confirmed) {
    throw new Error(
      "Default mode is dry-run. Apply changes only with both --apply and --confirm-abandoned-order-retention.",
    );
  }
  if (!Number.isSafeInteger(batchSize) || batchSize <= 0) {
    throw new Error("--batch-size must be a positive safe integer");
  }
  return batchSize;
}

try {
  const batchSize = parseArguments();
  const result = await cleanupAbandonedProductOrderPersonalData({
    batchSize,
    dryRun: !applyChanges,
  });
  process.stdout.write(`${JSON.stringify({
    mode: applyChanges ? "apply" : "dry-run",
    requestedBatchSize: batchSize,
    maximumBatchSize: ABANDONED_PRODUCT_ORDER_CLEANUP_BATCH_SIZE,
    ...result,
  }, null, 2)}\n`);
} catch (error) {
  process.stderr.write(`${error instanceof Error ? error.message : "Checkout retention cleanup failed"}\n`);
  process.exitCode = 1;
} finally {
  await pool.end();
}
