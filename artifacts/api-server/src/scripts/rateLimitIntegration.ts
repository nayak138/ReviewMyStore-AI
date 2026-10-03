import { spawn } from "node:child_process";
import { randomUUID } from "node:crypto";
import { fileURLToPath } from "node:url";

const MAX_REQUESTS = 3;
const WORKERS = 2;
const REQUESTS_PER_WORKER = 4;
const workerPath = fileURLToPath(
  new URL("./rateLimitIntegrationWorker.ts", import.meta.url),
);

function runWorker(runId: string): Promise<Array<string | number>> {
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, ["--import", "tsx", workerPath], {
      cwd: process.cwd(),
      env: { ...process.env, RATE_LIMIT_INTEGRATION_RUN_ID: runId },
      stdio: ["ignore", "pipe", "ignore"],
    });
    let output = "";
    let ready = false;
    const statuses: Array<string | number> = [];
    const exit = new Promise<number | null>((resolveExit) => {
      child.once("close", resolveExit);
    });
    child.stdout.setEncoding("utf8");
    child.stdout.on("data", (chunk: string) => {
      output += chunk;
      if (output.length > 4_096) child.kill();
      if (ready) return;

      const newline = output.indexOf("\n");
      if (newline < 0) return;
      try {
        const message: unknown = JSON.parse(output.slice(0, newline));
        if (
          !message ||
          typeof message !== "object" ||
          !("port" in message) ||
          !Number.isInteger(message.port) ||
          Number(message.port) < 1
        ) {
          throw new Error();
        }
        ready = true;
        void (async () => {
          for (let request = 0; request < REQUESTS_PER_WORKER; request += 1) {
            const response = await fetch(
              `http://127.0.0.1:${Number(message.port)}/limited`,
              { signal: AbortSignal.timeout(5_000) },
            );
            statuses.push(
              response.status === 204
                ? "allowed"
                : response.status === 429
                  ? 429
                  : response.status,
            );
          }
          const code = await exit;
          if (code !== 0) {
            reject(new Error("A rate-limit integration server failed."));
            return;
          }
          resolve(statuses);
        })().catch(() => {
          child.kill();
          reject(new Error("A rate-limit integration request failed."));
        });
      } catch {
        child.kill();
        reject(new Error("A rate-limit integration server returned invalid output."));
      }
    });
    child.once("error", () => {
      reject(new Error("Could not start a rate-limit integration server."));
    });
    child.once("close", (code) => {
      if (!ready && code !== 0) {
        reject(new Error("A rate-limit integration server failed to start."));
      }
    });
  });
}

async function main(): Promise<void> {
  if (
    !process.env.UPSTASH_REDIS_REST_URL?.trim() ||
    !process.env.UPSTASH_REDIS_REST_TOKEN?.trim()
  ) {
    throw new Error(
      "Configure UPSTASH_REDIS_REST_URL and UPSTASH_REDIS_REST_TOKEN before running this check.",
    );
  }

  const runId = randomUUID();
  const results = await Promise.all(
    Array.from({ length: WORKERS }, () => runWorker(runId)),
  );
  const statuses = results.flat();
  const allowed = statuses.filter((status) => status === "allowed").length;
  const rejected = statuses.filter((status) => status === 429).length;
  const unavailable = statuses.filter((status) => status === 503).length;

  if (
    statuses.length !== WORKERS * REQUESTS_PER_WORKER ||
    allowed !== MAX_REQUESTS ||
    rejected !== statuses.length - MAX_REQUESTS ||
    unavailable !== 0
  ) {
    throw new Error(
      `Shared rate-limit verification failed across separate HTTP servers: ${allowed} allowed, ${rejected} rate limited, ${unavailable} store unavailable out of ${statuses.length} requests.`,
    );
  }

  console.log(
    `Shared rate-limit check passed across ${WORKERS} separate HTTP servers: ${allowed} requests allowed, ${rejected} rejected. Test keys use the expiring reviewmystore:rate-limit-integration:v1 namespace.`,
  );
}

main().catch((error: unknown) => {
  const message =
    error instanceof Error &&
    (error.message.startsWith("Configure ") ||
      error.message.startsWith("Shared rate-limit"))
      ? error.message
      : "Shared rate-limit integration check failed; provider details were suppressed.";
  console.error(message);
  process.exitCode = 1;
});