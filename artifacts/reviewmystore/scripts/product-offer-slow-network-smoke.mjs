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
  process.execPath,
  ["server.mjs"],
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
  // Keep local performance checks from sending test PageViews to live ad systems.
  await page.route(
    /(?:googletagmanager\.com|connect\.facebook\.net|facebook\.com\/tr\/|cdn\.jsdelivr\.net\/npm\/@meta)/i,
    (route) => route.abort(),
  );
  let checkoutChunkRequested = false;
  page.on("request", (request) => {
    if (/offer-island-[^/]+\.js/.test(request.url())) checkoutChunkRequested = true;
  });
  await page.addInitScript(() => {
    window.__productOfferLcp = null;
    new PerformanceObserver((list) => {
      const entry = list.getEntries().at(-1);
      if (!entry) return;
      window.__productOfferLcp = {
        startTime: entry.startTime,
        element: entry.element?.getAttribute("data-testid") ?? entry.element?.tagName ?? null,
      };
    }).observe({ type: "largest-contentful-paint", buffered: true });
  });

  // The standalone Vite preview does not run the API server; provide only its
  // public catalog response so the real product selector can hydrate.
  await page.route("**/api/v1/product-offer", (route) =>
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
    latency: 150,
    downloadThroughput: 200 * 1024,
    uploadThroughput: 100 * 1024,
    connectionType: "cellular4g",
  });

  const navigationStartedAt = Date.now();
  await page.goto(offerUrl, { waitUntil: "domcontentloaded" });
  const standeeImage = page.getByTestId("img-gallery-0");
  await standeeImage.waitFor();
  await page.waitForFunction(() => {
    const image = document.querySelector('[data-testid="img-gallery-0"]');
    return image instanceof HTMLImageElement
      && image.currentSrc.includes("/standee-examples/mirchi-masala-720.webp")
      && image.complete
      && image.naturalWidth > 0;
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
  const initialLcp = await page.evaluate(() => window.__productOfferLcp);
  assert.equal(checkoutChunkRequested, false, "checkout code should not load during the initial product page view");
  await page.getByTestId("text-unavailable").waitFor();

  await page.getByTestId("pill-product-QR_PDF").click();
  const qrPdfImage = page.getByTestId("img-gallery-0");
  await page.waitForFunction(() => {
    const image = document.querySelector('[data-testid="img-gallery-0"]');
    return image instanceof HTMLImageElement
      && image.currentSrc.includes("/qr-pdf-examples/canva-fitzone-")
      && image.complete
      && image.naturalWidth > 0;
  });
  const qrPdfLoad = await page.evaluate(() => {
    const image = document.querySelector('[data-testid="img-gallery-0"]');
    if (!(image instanceof HTMLImageElement)) throw new Error("The QR PDF gallery image was not rendered.");
    const resource = performance.getEntriesByName(image.currentSrc).at(-1);
    return {
      path: new URL(image.currentSrc).pathname,
      duration: resource?.duration ?? Number.POSITIVE_INFINITY,
      transferSize: resource?.transferSize ?? Number.POSITIVE_INFINITY,
      devicePixelRatio: window.devicePixelRatio,
      renderedWidth: image.getBoundingClientRect().width,
      sizes: image.sizes,
    };
  });
  assert.match(qrPdfLoad.path, /\/product-offer\/qr-pdf-examples\/canva-fitzone-(400|800)\.webp$/);
  assert.ok(qrPdfLoad.duration < 5_000, `the first QR PDF image took ${qrPdfLoad.duration}ms on throttled mobile`);
  assert.ok(qrPdfLoad.transferSize < 80_000, `the first QR PDF image transferred ${qrPdfLoad.transferSize} bytes`);
  await qrPdfImage.waitFor();

  console.log(
    `Throttled product gallery passed: LCP ${initialLcp ? `${Math.round(initialLcp.startTime)}ms (${initialLcp.element})` : "not reported"}; checkout chunk deferred until interaction; standee ${Math.round(standeeLoad.duration)}ms/${standeeLoad.transferSize} bytes; QR PDF ${Math.round(qrPdfLoad.duration)}ms/${qrPdfLoad.transferSize} bytes (${qrPdfLoad.path}, ${qrPdfLoad.renderedWidth}px at ${qrPdfLoad.devicePixelRatio}x; sizes=${qrPdfLoad.sizes}); total ${Date.now() - navigationStartedAt}ms.`,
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
