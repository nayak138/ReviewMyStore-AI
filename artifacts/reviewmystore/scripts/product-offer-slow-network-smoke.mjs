import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { existsSync } from "node:fs";
import { createServer } from "node:net";
import { setTimeout as delay } from "node:timers/promises";
import { chromium } from "playwright";

const projectDir = new URL("..", import.meta.url);
const chromiumPath = process.env.CHROMIUM_PATH ?? "/repl/tools/bin/chromium";

async function getAvailablePort() {
  const server = createServer();
  await new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(0, "127.0.0.1", resolve);
  });
  const { port } = server.address();
  await new Promise((resolve, reject) => {
    server.close((error) => (error ? reject(error) : resolve()));
  });
  return port;
}

async function waitForPreview(url, server, getOutput) {
  const startedAt = Date.now();
  while (Date.now() - startedAt < 20_000) {
    if (server.exitCode !== null) {
      throw new Error(`Preview server exited early.\n${getOutput()}`);
    }
    try {
      const response = await fetch(url);
      if (response.ok) return;
    } catch {
      // Vite has not bound the preview port yet.
    }
    await delay(150);
  }
  throw new Error(`Preview server did not become ready.\n${getOutput()}`);
}

const port = await getAvailablePort();
const previewUrl = `http://127.0.0.1:${port}/`;
const preview = spawn(
  "pnpm",
  [
    "exec",
    "vite",
    "preview",
    "--config",
    "vite.config.ts",
    "--host",
    "127.0.0.1",
    "--port",
    String(port),
    "--strictPort",
  ],
  {
    cwd: projectDir,
    env: { ...process.env, PORT: String(port) },
    stdio: ["ignore", "pipe", "pipe"],
  },
);
let previewOutput = "";
preview.stdout.on("data", (chunk) => {
  previewOutput += chunk.toString();
});
preview.stderr.on("data", (chunk) => {
  previewOutput += chunk.toString();
});

let browser;
try {
  const offerUrl = `${previewUrl}product-offer`;
  await waitForPreview(offerUrl, preview, () => previewOutput);

  browser = await chromium.launch({
    headless: true,
    ...(existsSync(chromiumPath) ? { executablePath: chromiumPath } : {}),
    args: ["--no-sandbox", "--disable-dev-shm-usage", "--disable-gpu"],
  });
  const context = await browser.newContext({
    viewport: { width: 390, height: 844 },
    deviceScaleFactor: 2,
    isMobile: true,
    hasTouch: true,
  });
  const page = await context.newPage();
  page.setDefaultTimeout(20_000);

  // The standalone Vite preview does not run the API server; provide only its
  // public catalog response so the real product selector can hydrate.
  await page.route("**/api/product-offer", (route) =>
    route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({
        products: [
          { id: "QR_PDF", name: "Standard QR PDF", price: 99900, shipping: 0, total: 99900 },
          { id: "NFC_STANDEE", name: "NFC Standee", price: 179900, shipping: 10000, total: 189900 },
        ],
        currency: "INR",
        checkoutEnabled: false,
        mode: "UNAVAILABLE",
        message: "Purchases are not open yet.",
        shippingArea: "India",
        deliveryEstimate: "7–10 days",
      }),
    }),
  );

  const cdp = await context.newCDPSession(page);
  await cdp.send("Network.enable");
  await cdp.send("Network.emulateNetworkConditions", {
    offline: false,
    latency: 300,
    downloadThroughput: 64 * 1024,
    uploadThroughput: 32 * 1024,
    connectionType: "cellular3g",
  });

  const navigationStartedAt = Date.now();
  await page.goto(offerUrl, { waitUntil: "domcontentloaded" });
  const firstQrImage = page.locator('[data-testid="qr-pdf-product-card-0"] img');
  await firstQrImage.waitFor();
  await page.waitForFunction(() => {
    const images = Array.from(document.querySelectorAll('[data-testid^="qr-pdf-product-card-"] img'));
    return images.length === 4 && images.every((image) => image instanceof HTMLImageElement && image.complete && image.naturalWidth > 0);
  });
  const firstQrLoad = await page.evaluate(() => {
    const image = document.querySelector('[data-testid="qr-pdf-product-card-0"] img');
    if (!(image instanceof HTMLImageElement)) throw new Error("The first QR gallery image was not rendered.");
    const resource = performance.getEntriesByName(image.currentSrc).at(-1);
    return {
      path: new URL(image.currentSrc).pathname,
      duration: resource?.duration ?? Number.POSITIVE_INFINITY,
      transferSize: resource?.transferSize ?? Number.POSITIVE_INFINITY,
    };
  });
  assert.match(firstQrLoad.path, /\/product-offer\/qr-pdf-examples\/canva-fitzone-400\.webp$/);
  assert.ok(firstQrLoad.duration < 5_000, `the first QR image took ${firstQrLoad.duration}ms to load`);
  assert.ok(firstQrLoad.transferSize < 35_000, `the first QR image transferred ${firstQrLoad.transferSize} bytes`);

  await page.getByTestId("pill-product-NFC_STANDEE").click();
  const standeeImage = page.getByTestId("img-gallery-0");
  await page.waitForFunction(() => {
    const image = document.querySelector('[data-testid="img-gallery-0"]');
    return image instanceof HTMLImageElement && image.complete && image.naturalWidth > 0;
  });
  const standeeLoad = await page.evaluate(() => {
    const image = document.querySelector('[data-testid="img-gallery-0"]');
    if (!(image instanceof HTMLImageElement)) throw new Error("The standee gallery image was not rendered.");
    const resource = performance.getEntriesByName(image.currentSrc).at(-1);
    return {
      path: new URL(image.currentSrc).pathname,
      duration: resource?.duration ?? Number.POSITIVE_INFINITY,
      transferSize: resource?.transferSize ?? Number.POSITIVE_INFINITY,
    };
  });
  assert.match(standeeLoad.path, /\/product-offer\/standee-examples\/mirchi-masala-720\.webp$/);
  assert.ok(standeeLoad.duration < 5_000, `the first standee image took ${standeeLoad.duration}ms on throttled mobile`);
  assert.ok(standeeLoad.transferSize < 110_000, `the first standee image transferred ${standeeLoad.transferSize} bytes`);
  await standeeImage.waitFor();

  console.log(
    `Throttled product gallery passed: QR ${Math.round(firstQrLoad.duration)}ms/${firstQrLoad.transferSize} bytes; standee ${Math.round(standeeLoad.duration)}ms/${standeeLoad.transferSize} bytes; total ${Date.now() - navigationStartedAt}ms.`,
  );
} finally {
  await browser?.close();
  if (preview.exitCode === null) {
    preview.kill("SIGTERM");
    await Promise.race([
      new Promise((resolve) => preview.once("exit", resolve)),
      delay(3_000),
    ]);
    if (preview.exitCode === null) preview.kill("SIGKILL");
  }
}
