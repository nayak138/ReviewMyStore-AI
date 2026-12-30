import assert from "node:assert/strict";
import { readFile, readdir } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import vm from "node:vm";
import { gzipSync } from "node:zlib";
import { JSDOM } from "jsdom";
import { STANDARD_PRODUCT_LIST } from "@workspace/product-catalog";

const root = fileURLToPath(new URL("../dist/public/", import.meta.url));
// Leaves roughly 30% headroom over the current 153.45 kB gzip baseline.
const maxHomepageEntryGzipBytes = 200 * 1024;
// Leaves about 37% headroom over the current 29.21 KiB gzip stylesheet baseline.
const maxHomepageStylesheetGzipBytes = 40 * 1024;
async function htmlFiles(directory) {
  const entries = await readdir(directory, { withFileTypes: true });
  const nested = await Promise.all(entries.map(async (entry) => {
    const file = path.join(directory, entry.name);
    if (entry.isDirectory()) return htmlFiles(file);
    return entry.name === "index.html" ? [file] : [];
  }));
  return nested.flat();
}

const files = await htmlFiles(root);
assert(files.length >= 6, "Build must emit all public marketing routes");

const sitemapXml = await readFile(path.join(root, "sitemap.xml"), "utf8");
assert(sitemapXml.startsWith('<?xml version="1.0" encoding="UTF-8"?>'), "Sitemap must be XML");
assert(sitemapXml.includes('<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">'), "Sitemap must use the standard sitemap namespace");
const sitemapDocument = new JSDOM(sitemapXml, { contentType: "application/xml" }).window.document;
assert.equal(sitemapDocument.querySelectorAll("parsererror").length, 0, "Sitemap must parse as XML");
const sitemapUrls = Array.from(sitemapDocument.querySelectorAll("url > loc"), (loc) => loc.textContent);
assert(sitemapUrls.every(Boolean), "Every sitemap URL must have a location");
assert.equal(new Set(sitemapUrls).size, sitemapUrls.length, "Sitemap URLs must be unique");

const robotsTxt = await readFile(path.join(root, "robots.txt"), "utf8");
assert(!/<\/?[a-z][^>]*>/i.test(robotsTxt), "robots.txt must be plain text, not HTML");
assert.match(robotsTxt, /^User-agent: \*\nAllow: \/\n\nSitemap: https:\/\/[^/\s]+\/sitemap\.xml\n$/, "robots.txt must allow crawling and point to the canonical sitemap");

const homepageHtml = await readFile(path.join(root, "index.html"), "utf8");
const homepage = new JSDOM(homepageHtml).window.document;
for (const route of ["/about", "/resources", "/blog", "/product-offer"]) {
  assert(homepage.querySelector(`a[href="${route}"]`), `Homepage must link directly to ${route} before JavaScript runs`);
}
const marketingRoutes = JSON.parse(await readFile(path.join(root, "marketing-routes.json"), "utf8"));
assert.deepEqual(
  marketingRoutes.slice().sort(),
  sitemapUrls.map((url) => new URL(url).pathname).sort(),
  "Server route inventory must match the canonical sitemap",
);
const entryScripts = homepage.querySelectorAll('script[type="module"][src]');
assert.equal(entryScripts.length, 1, "Homepage must reference exactly one module entry script");

// Resolve only assets referenced by the homepage, not deferred route/form chunks.
const buildOrigin = "https://marketing-build.invalid/";
const entryUrl = new URL(entryScripts[0].getAttribute("src"), buildOrigin);
const configuredBase = new URL(process.env.BASE_PATH || "/", buildOrigin);
function homepageAssetPath(reference, description) {
  let assetPathname = decodeURIComponent(new URL(reference, buildOrigin).pathname);
  if (configuredBase.pathname !== "/" && assetPathname.startsWith(configuredBase.pathname)) {
    assetPathname = assetPathname.slice(configuredBase.pathname.length);
  }
  const assetPath = path.resolve(root, `.${path.sep}${assetPathname.replace(/^\/+/, "")}`);
  assert(
    assetPath.startsWith(`${path.resolve(root)}${path.sep}`),
    `Homepage ${description} must resolve to an asset inside dist/public`,
  );
  return assetPath;
}
const entryPath = homepageAssetPath(entryScripts[0].getAttribute("src"), "entry script");
const entryBytes = await readFile(entryPath);
const entryGzipBytes = gzipSync(entryBytes).byteLength;
assert(
  entryGzipBytes <= maxHomepageEntryGzipBytes,
  `Homepage entry script is ${Math.round(entryGzipBytes / 1024)} KiB gzip; budget is ${Math.round(maxHomepageEntryGzipBytes / 1024)} KiB`,
);
console.log(
  `Homepage entry script: ${(entryBytes.byteLength / 1000).toFixed(2)} kB raw, ${(entryGzipBytes / 1024).toFixed(2)} KiB gzip (200 KiB budget).`,
);

const homepageStylesheets = homepage.querySelectorAll('link[rel="stylesheet"][href]');
assert(homepageStylesheets.length > 0, "Homepage must reference at least one stylesheet");
const stylesheetSizes = await Promise.all(Array.from(homepageStylesheets, async (stylesheet) => {
  const stylesheetPath = homepageAssetPath(stylesheet.getAttribute("href"), "stylesheet");
  const bytes = await readFile(stylesheetPath);
  return { rawBytes: bytes.byteLength, gzipBytes: gzipSync(bytes).byteLength };
}));
const stylesheetRawBytes = stylesheetSizes.reduce((total, size) => total + size.rawBytes, 0);
const stylesheetGzipBytes = stylesheetSizes.reduce((total, size) => total + size.gzipBytes, 0);
assert(
  stylesheetGzipBytes <= maxHomepageStylesheetGzipBytes,
  `Homepage stylesheets are ${(stylesheetGzipBytes / 1024).toFixed(2)} KiB gzip; budget is ${Math.round(maxHomepageStylesheetGzipBytes / 1024)} KiB`,
);
console.log(
  `Homepage stylesheets: ${(stylesheetRawBytes / 1000).toFixed(2)} kB raw, ${(stylesheetGzipBytes / 1024).toFixed(2)} KiB gzip (40 KiB budget).`,
);

const titles = new Set();
const descriptions = new Set();
const prerenderedCanonicalUrls = [];
const sections = ["top", "review-products", "restaurants", "restaurant-onboarding", "product-preview", "demo-generator", "how-it-works", "features", "pricing", "trial-request", "faq", "resources"];

for (const file of files) {
  const html = await readFile(file, "utf8");
  const route = `/${path.relative(root, path.dirname(file)).split(path.sep).join("/")}`;
  const document = new JSDOM(html).window.document;
  const gtmBootstrapScripts = Array.from(document.scripts).filter((script) =>
    script.textContent.includes("https://www.googletagmanager.com/gtm.js?id="),
  );
  assert.equal(gtmBootstrapScripts.length, 1, `${route}: exactly one GTM bootstrap`);
  assert(gtmBootstrapScripts[0].textContent.includes('"GTM-M25V6PXR"'), `${route}: expected GTM container ID`);
  const gtmFallbacks = Array.from(document.querySelectorAll("noscript iframe")).filter((iframe) =>
    iframe.getAttribute("src")?.startsWith("https://www.googletagmanager.com/ns.html?id="),
  );
  assert.equal(gtmFallbacks.length, 1, `${route}: exactly one GTM noscript fallback`);
  assert.equal(
    gtmFallbacks[0].getAttribute("src"),
    "https://www.googletagmanager.com/ns.html?id=GTM-M25V6PXR",
    `${route}: expected GTM fallback container ID`,
  );
  assert(!/googletagmanager\.com\/gtag\/js|google-analytics\.com|gtag\s*\(\s*["']config|connect\.facebook\.net\/[^"' ]*fbevents|facebook\.com\/tr/i.test(html), `${route}: no separate Google Analytics or Meta Pixel installation`);
  const content = document.querySelector("#root");
  assert(content?.textContent.trim().length > 300, `${route}: meaningful body before hydration`);
  assert.equal(content.querySelectorAll("h1").length, 1, `${route}: exactly one H1`);
  assert(!titles.has(document.title), `${route}: unique title`);
  titles.add(document.title);
  const description = document.querySelector('meta[name="description"]')?.content ?? "";
  assert(description.length > 40, `${route}: description`);
  assert(!descriptions.has(description), `${route}: unique description`);
  descriptions.add(description);
  for (const name of ["og:title", "og:description", "og:url", "og:image"]) {
    assert.equal(document.querySelectorAll(`meta[property="${name}"]`).length, 1, `${route}: single ${name}`);
  }
  for (const name of ["twitter:card", "twitter:title", "twitter:description", "twitter:image", "twitter:image:alt"]) {
    assert.equal(document.querySelectorAll(`meta[name="${name}"]`).length, 1, `${route}: single ${name}`);
  }
  assert.equal(document.querySelectorAll('link[rel="canonical"]').length, 1, `${route}: single canonical`);
  const canonical = new URL(document.querySelector('link[rel="canonical"]').href);
  assert.equal(canonical.pathname, route, `${route}: canonical path`);
  assert.equal(canonical.search, "", `${route}: canonical must not include query parameters`);
  assert.equal(canonical.hash, "", `${route}: canonical must not include fragments`);
  assert(!canonical.hostname.endsWith(".replit.dev"), "Never publish development canonical URLs");
  assert.equal(document.querySelector('meta[property="og:url"]').content, canonical.href);
  assert.equal(document.querySelector('meta[property="og:title"]').content, document.title, `${route}: Open Graph title matches title`);
  assert.equal(document.querySelector('meta[property="og:description"]').content, description, `${route}: Open Graph description matches`);
  assert.equal(document.querySelector('meta[name="twitter:title"]').content, document.title, `${route}: Twitter title matches`);
  assert.equal(document.querySelector('meta[name="twitter:description"]').content, description, `${route}: Twitter description matches`);
  assert.equal(document.querySelector('meta[name="twitter:image"]').content, document.querySelector('meta[property="og:image"]').content, `${route}: Twitter image matches Open Graph`);
  assert.equal(document.querySelector('meta[name="twitter:image:alt"]').content, document.querySelector('meta[property="og:image:alt"]').content, `${route}: Twitter image alt matches Open Graph`);
  prerenderedCanonicalUrls.push(canonical.href);
  assert(content.querySelector('a[href="/terms"]'), `${route}: legal navigation`);
  assert(content.querySelector('a[href="https://docs.5-star.ai/"]'), `${route}: public docs`);
  const schemaDocuments = Array.from(document.querySelectorAll('script[type="application/ld+json"]'), (script) => JSON.parse(script.textContent));
  const schemas = schemaDocuments.flatMap((schema) => schema["@graph"] ?? [schema]);
  for (const schema of schemas) {
    assert(!schema.aggregateRating && !schema.review, `${route}: no fabricated reputation schema`);
    if (schema["@type"] === "WebApplication") assert(!schema.offers, "Custom quote service must not advertise a free public price");
  }
  const organization = schemas.find((schema) => schema["@type"] === "Organization");
  const website = schemas.find((schema) => schema["@type"] === "WebSite");
  const application = schemas.find((schema) => schema["@type"] === "WebApplication");
  assert(organization, `${route}: Organization structured data`);
  assert.equal(organization.name, "5-Star.AI", `${route}: organization uses the public brand name`);
  assert.equal(organization.legalName, "ODICHAT AI LAB PVT LTD", `${route}: verified legal organization name`);
  assert.deepEqual(organization.alternateName, ["5-Star AI", "5 Star AI"], `${route}: brand spelling variants`);
  assert.deepEqual(
    organization.sameAs,
    [
      "https://www.facebook.com/p/5-StarAI-61594646582019/",
      "https://www.instagram.com/5_star.ai/",
    ],
    `${route}: verified social profiles`,
  );
  assert.equal(organization.url, `${canonical.origin}/`, `${route}: organization uses canonical origin`);
  assert(website, `${route}: WebSite structured data`);
  assert.equal(website.url, `${canonical.origin}/`, `${route}: WebSite uses canonical origin`);
  assert.equal(website.publisher?.["@id"], organization["@id"], `${route}: WebSite publisher references Organization`);
  assert(application, `${route}: WebApplication structured data`);
  assert.equal(application.url, `${canonical.origin}/`, `${route}: WebApplication uses canonical origin`);
  assert.equal(application.publisher?.["@id"], organization["@id"], `${route}: WebApplication publisher references Organization`);
  assert.equal(application.isPartOf?.["@id"], website["@id"], `${route}: WebApplication references WebSite`);
  if (route.startsWith("/blog/")) {
    assert.equal(schemas.filter((schema) => schema["@type"] === "BlogPosting").length, 1);
  }
  const productSchemas = schemas.filter((schema) => schema["@type"] === "Product");
  if (route === "/product-offer") {
    assert.equal(productSchemas.length, STANDARD_PRODUCT_LIST.length, "One Product for each distinct catalog item");
    assert.equal(document.querySelectorAll("script[data-route-schema]").length, STANDARD_PRODUCT_LIST.length, "Products use separate initial HTML JSON-LD blocks");
    for (const product of STANDARD_PRODUCT_LIST) {
      const schema = productSchemas.find((item) => item.name === product.name);
      assert(schema, `${product.id}: current checkout product name`);
      const offer = schema.offers;
      assert.equal(offer["@type"], "Offer");
      assert.equal(offer.priceCurrency, "INR");
      assert.equal(offer.price, (product.price / 100).toFixed(2), "Offer price matches checkout, not a conditional discount");
      assert(!("availability" in offer), "No unsupported inventory claim");
      const url = new URL(schema.url);
      assert.equal(url.origin, canonical.origin);
      assert.equal(url.pathname, canonical.pathname);
      assert.equal(schema["@id"], schema.url);
      assert.equal(offer.url, schema.url);
      assert(content.querySelector(`[id="${url.hash.slice(1)}"]`), "Product URL targets a visible choice");
      assert(content.textContent.includes(schema.description), "Description is visible before JavaScript");
      const price = content.querySelector(`[data-testid="text-product-price-${product.id}"]`);
      assert(price, "Product has a visible prerendered price");
      const visiblePrice = product.id === "NFC_STANDEE"
        ? price.querySelector(".po-original-price")
        : price;
      const expectedVisiblePrice = product.id === "NFC_STANDEE" ? 199_900 : product.price;
      assert(visiblePrice, "NFC original price remains visible in the product card");
      assert.equal(visiblePrice.textContent.trim(), new Intl.NumberFormat("en-IN", {
        style: "currency", currency: "INR",
        minimumFractionDigits: expectedVisiblePrice % 100 === 0 ? 0 : 2,
        maximumFractionDigits: 2,
      }).format(expectedVisiblePrice / 100), "Product card shows its required visible price");
      if (product.id === "NFC_STANDEE") {
        assert.equal(price.querySelector(".po-original-price")?.tagName, "S", "NFC displayed list price is struck through");
      }
      const image = new URL(schema.image);
      assert.equal(image.origin, canonical.origin, "Absolute canonical product image");
      assert((await readFile(path.join(root, image.pathname))).length > 0, "Representative product image exists");
    }
  } else {
    assert.equal(productSchemas.length, 0, `${route}: no leaked Product markup`);
  }
  assert.equal(content.querySelector("h1")?.textContent.trim().length > 5, true, `${route}: meaningful H1`);
  if (route === "/") {
    assert.equal(document.title, "AI powered Google Reviews | 5-Star.AI");
    assert.match(document.querySelector('meta[name="description"]').content, /AI-assisted Google review drafts/);
    assert.equal(document.querySelector('meta[name="description"]').content, document.querySelector('meta[property="og:description"]').content);
    assert.equal(document.querySelector('meta[name="description"]').content, document.querySelector('meta[name="twitter:description"]').content);
    assert.equal(content.querySelector("h1").textContent.trim(), "Turn every customer visit into an opportunity.", "Homepage hero headline");
    const shareImage = new URL(document.querySelector('meta[property="og:image"]').content);
    assert.equal(shareImage.pathname, "/social/landing-hero-card-2026.png");
    const shareImageBytes = await readFile(path.join(root, shareImage.pathname));
    assert.equal(shareImageBytes.toString("ascii", 1, 4), "PNG");
    assert.equal(shareImageBytes.readUInt32BE(16), 1200, "Homepage share image width");
    assert.equal(shareImageBytes.readUInt32BE(20), 630, "Homepage share image height");
    let previous = -1;
    for (const id of sections) {
      const position = html.indexOf(`id="${id}"`);
      assert(position > previous, `Homepage section order: ${id}`);
      previous = position;
    }
    assert.equal(content.querySelectorAll("#demo-generator").length, 1, "One illustrative customer demo");
    assert(content.textContent.includes("No Commitment"));
    assert(!/7\s*[- ]?day.{0,20}free trial|free.{0,20}trial/i.test(content.textContent));
    assert(content.textContent.includes("Illustrative"));
    assert(content.textContent.includes("written quote"));
    assert(content.querySelector(".repo-landing"), "Scoped dark homepage in static HTML");
  } else {
    assert(!content.querySelector(".marketing-dark"), `${route}: no forced homepage dark scope`);
  }
  const guard = Array.from(document.scripts).find((script) => script.textContent.includes('r.innerHTML=""'));
  assert(guard, `${route}: preserve non-marketing path guard`);
  for (const pathname of [route, route === "/" ? "/" : `${route}/`, "/dashboard", "/app/reviews"]) {
    const rootNode = { innerHTML: "prerendered" };
    vm.runInNewContext(guard.textContent, {
      location: { pathname },
      document: { getElementById: () => rootNode },
    });
    const expected = pathname.replace(/\/+$/, "") === route.replace(/\/+$/, "") ? "prerendered" : "";
    assert.equal(rootNode.innerHTML, expected, `${route}: fallback guard at ${pathname}`);
  }
}
assert.deepEqual(
  sitemapUrls.slice().sort(),
  prerenderedCanonicalUrls.slice().sort(),
  "Sitemap must contain exactly the canonical prerendered marketing routes",
);
console.log(`Verified ${files.length} prerendered marketing routes, unique titles/descriptions, social metadata, structured data, canonical sitemap, robots.txt, navigation, and fallback guards.`);