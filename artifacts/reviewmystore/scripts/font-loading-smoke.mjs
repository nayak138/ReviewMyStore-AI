import assert from "node:assert/strict";
import { chromium } from "playwright";
import { createWebServer } from "../server.mjs";

// Exercise prerendered production HTML, not just the development SPA shell.
const server = createWebServer();
await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
const origin = `http://127.0.0.1:${server.address().port}`;
let browser;
try {
  browser = await chromium.launch({
    executablePath: process.env.CHROMIUM_PATH ?? "/repl/tools/bin/chromium",
    args: ["--no-sandbox", "--disable-dev-shm-usage"],
  });

  for (const viewport of [{ width: 390, height: 844 }, { width: 1440, height: 1000 }]) {
    const context = await browser.newContext({ viewport, ignoreHTTPSErrors: true });
    const page = await context.newPage();
    const fontRequests = [];
    const stylesheetRequests = [];
    const errors = [];
    page.on("pageerror", (error) => errors.push(error.message));
    page.on("request", (request) => {
      if (request.resourceType() === "font") fontRequests.push(request.url());
      if (request.resourceType() === "stylesheet") stylesheetRequests.push(request.url());
    });
    let releaseFonts;
    const gate = new Promise((resolve) => { releaseFonts = resolve; });
    await page.route("https://fonts.gstatic.com/**", async (route) => {
      await gate;
      await route.continue();
    });
    // Analytics is unrelated to the font check.
    await page.route("https://www.googletagmanager.com/**", (route) => route.abort());
    try {
      await page.goto(origin, { waitUntil: "domcontentloaded" });
      await page.locator(".repo-landing h1").waitFor({ state: "visible" });
      await page.waitForFunction(() =>
        performance.getEntriesByName("first-contentful-paint").length > 0,
      );
      assert.equal(await page.evaluate(() => document.fonts.status), "loading",
        "Homepage must paint while fonts are still pending");
      assert(fontRequests.some((url) => url.includes("/newsreader/")));
      assert(fontRequests.some((url) => url.includes("/plusjakartasans/")));
      assert(!fontRequests.some((url) => /\/(dmsans|fraunces)\//.test(url)),
        "Homepage must not fetch the default application fonts");
      assert(!stylesheetRequests.some((url) => url.includes("fonts.googleapis.com")),
        "No external font stylesheet dependency");
    } finally {
      releaseFonts();
    }
    await page.evaluate(() => document.fonts.ready);
    assert(await page.evaluate(() =>
      document.fonts.check('400 16px "Plus Jakarta Sans"') &&
      document.fonts.check('700 32px "Newsreader"')),
    "Both homepage faces must load successfully");
    assert.deepEqual(errors, [], "No page errors or hydration failures");
    await context.close();
    console.log(`Homepage ${viewport.width}px: painted before fonts, loaded only homepage families, no font CSS hop.`);
  }

  const context = await browser.newContext();
  // Even a complete Google Fonts outage must leave the homepage readable.
  await context.route(/https:\/\/fonts\.(?:gstatic|googleapis)\.com\//, (route) => route.abort());
  const page = await context.newPage();
  await page.goto(origin, { waitUntil: "networkidle" });
  assert(await page.locator(".repo-landing h1").isVisible());
  assert((await page.locator(".repo-landing h1").innerText()).length > 10);
  await context.close();
  console.log("Homepage remained readable with all Google font requests blocked.");

  const otherContext = await browser.newContext({ ignoreHTTPSErrors: true });
  const otherPage = await otherContext.newPage();
  const otherFonts = [];
  otherPage.on("request", (request) => {
    if (request.resourceType() === "font") otherFonts.push(request.url());
  });
  await otherPage.goto(`${origin}/about`, { waitUntil: "networkidle" });
  await otherPage.evaluate(() => document.fonts.ready);
  assert(otherFonts.some((url) => url.includes("/dmsans/")));
  assert(!otherFonts.some((url) => /\/(newsreader|plusjakartasans)\//.test(url)),
    "Other pages must not fetch homepage fonts");
  assert(await otherPage.evaluate(() => document.fonts.check('400 16px "DM Sans"')));
  await otherContext.close();
  console.log("About page loaded application fonts without requesting homepage families.");
} finally {
  await browser?.close();
  await new Promise((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
}
