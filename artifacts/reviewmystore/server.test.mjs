import assert from "node:assert/strict";
import test from "node:test";
import { request as httpRequest } from "node:http";
import { mkdtemp, mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { once } from "node:events";
import { brotliDecompressSync, gunzipSync } from "node:zlib";
import { buildNotFoundHtml, buildReviewHtml, createWebServer } from "./server.mjs";

const shell = `<!doctype html><html><head><title>Generic title</title>
<meta name="description" content="Generic description">
<meta property="og:title" content="Generic title">
<meta property="og:description" content="Generic description">
<meta property="og:type" content="website">
<meta property="og:site_name" content="5-Star.AI">
<meta property="og:image" content="/social/social-card.png">
<meta property="og:image:width" content="1200">
<meta property="og:image:height" content="630">
<meta property="og:image:type" content="image/png">
<meta name="twitter:card" content="summary_large_image">
<meta name="twitter:title" content="Generic title">
<meta name="twitter:description" content="Generic description">
<meta name="twitter:image" content="/social/social-card.png">
</head><body><div id="root"></div></body></html>`;

test("review HTML contains database-specific metadata in the initial response", () => {
  const html = buildReviewHtml(
    shell,
    {
      business: {
        name: "Mirchi Masala",
        category: "Restaurant",
        address: "Pune",
        headerImageUrl: "/public-assets/restaurants/mirchi.webp",
      },
      campaign: { name: "Grand Restaurant" },
    },
    "/review/the-mirchi-masala-grand-restaurant/restaurant-cafe-table",
    "https://5-star.ai",
  );

  assert.match(html, /<title>Mirchi Masala — Grand Restaurant \| 5-Star\.AI<\/title>/);
  assert.match(html, /property="og:title" content="Mirchi Masala/);
  assert.match(html, /name="twitter:title" content="Mirchi Masala/);
  assert.match(html, /property="og:image" content="https:\/\/5-star\.ai\/public-assets\/restaurants\/mirchi\.webp"/);
  assert.doesNotMatch(html, /og:image:(?:width|height|type)/);
  assert.match(html, /property="og:url" content="https:\/\/5-star\.ai\/review\/the-mirchi-masala-grand-restaurant\/restaurant-cafe-table"/);
  assert.match(html, /<h1>Mirchi Masala<\/h1>/);
  assert.doesNotMatch(html, /Generic title|Cedar &amp; Stone Kitchen/);
});

test("review HTML escapes business data and uses the branded fallback image", () => {
  const html = buildReviewHtml(
    shell,
    {
      business: { name: `<script>alert("x")</script>` },
      campaign: { name: "Main" },
    },
    "/review/test-business/main",
    "https://5-star.ai",
  );

  assert.match(html, /&lt;script&gt;alert\(&quot;x&quot;\)&lt;\/script&gt;/);
  assert.doesNotMatch(html, /<script>alert/);
  assert.match(html, /property="og:image" content="https:\/\/5-star\.ai\/social\/social-card\.png"/);
});

test("review HTML replaces prerendered shell content without breaking nested divs or scripts", () => {
  const prerenderedShell = shell.replace(
    '<div id="root"></div>',
    '<div id="root"><section><div>Old homepage content</div></section><script>const sample = "<div>script text</div>";</script></div><script>window.shellReady = true;</script>',
  );
  const html = buildReviewHtml(
    prerenderedShell,
    {
      business: { name: "Fresh Business" },
      campaign: { name: "Opening Week" },
    },
    "/review/fresh-business/opening-week",
    "https://5-star.ai",
  );

  assert.match(html, /<div id="root" data-ssr-meta-only="true"><main><h1>Fresh Business<\/h1><h2>Opening Week<\/h2>/);
  assert.doesNotMatch(html, /Old homepage content|script text/);
  assert.match(html, /<script>window\.shellReady = true;<\/script>/);
});

test("invalid review links get a noindex 404 page without business sample content", () => {
  const html = buildNotFoundHtml();
  assert.match(html, /Review link not found/);
  assert.match(html, /noindex, nofollow/);
  assert.doesNotMatch(html, /Cedar &amp; Stone Kitchen|Mirchi Masala/);
});

async function startServer(t, options) {
  const server = createWebServer(options);
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  t.after(() => new Promise((resolve) => {
    server.close(resolve);
    server.closeAllConnections();
  }));
  return `http://127.0.0.1:${server.address().port}`;
}

function requestRaw(url, { method = "GET", headers = {} } = {}) {
  return new Promise((resolve, reject) => {
    const request = httpRequest(url, { method, headers }, (response) => {
      const chunks = [];
      response.on("data", (chunk) => chunks.push(chunk));
      response.on("end", () => resolve({
        statusCode: response.statusCode,
        headers: response.headers,
        body: Buffer.concat(chunks),
      }));
    });
    request.once("error", reject);
    request.end();
  });
}

test("production server only falls back for known app routes", async (t) => {
  const directory = await mkdtemp(path.join(tmpdir(), "marketing-server-"));
  t.after(() => rm(directory, { recursive: true, force: true }));
  const routes = ["/", "/about", "/resources", "/blog", "/blog/real-article", "/product-offer", "/privacy", "/terms", "/contactus"];
  await writeFile(path.join(directory, "marketing-routes.json"), JSON.stringify(routes));
  for (const route of routes) {
    const dir = path.join(directory, route);
    await mkdir(dir, { recursive: true });
    await writeFile(path.join(dir, "index.html"), shell.replace("Generic title", `Page ${route}`));
  }
  await writeFile(
    path.join(directory, "product-offer", "index.html"),
    `${shell.replace("Generic title", "Page /product-offer")}<!--${"x".repeat(2048)}-->`,
  );
  await mkdir(path.join(directory, "assets"));
  await writeFile(path.join(directory, "assets/app.js"), "window.loaded = true;");
  const hashedAsset = "assets/app-abcdef123456.js";
  const hashedAssetContent = Buffer.from("window.cachedAsset = true;\n".repeat(180));
  await writeFile(path.join(directory, hashedAsset), hashedAssetContent);
  await mkdir(path.join(directory, "product-offer", "standee-examples"), { recursive: true });
  await writeFile(
    path.join(directory, "product-offer", "standee-examples", "hero.webp"),
    Buffer.alloc(4096, 7),
  );
  const base = await startServer(t, {
    directory,
    origin: "https://canonical.example",
    fetchReview: async (endpoint) => {
      if (endpoint.pathname.includes("/missing/")) return new Response(null, { status: 404 });
      if (endpoint.pathname.includes("/unavailable/")) return new Response(null, { status: 503 });
      return Response.json({ business: { name: "Real Business" }, campaign: { name: "Main" } });
    },
  });

  await t.test("all marketing routes keep their own HTML with queries and trailing slashes", async () => {
    for (const route of routes) {
      for (const suffix of ["", "?utm_source=test", route === "/" ? "" : "/"]) {
        const response = await fetch(`${base}${route}${suffix}`);
        assert.equal(response.status, 200, `${route}${suffix}`);
        assert.match(await response.text(), new RegExp(`<title>Page ${route}</title>`));
      }
    }
  });

  await t.test("missing blog articles and other public URLs return helpful noindex 404s", async () => {
    for (const route of [
      "/blog/not-a-real-article", "/blog/not-a-real-article/?ref=test",
      "/not-a-real-page", "/about/extra", "/resources/missing", "/blog/real-article/extra",
      "/admin/not-real", "/businesses/extra", "/team/join", "/r", "/r/code/extra",
      "/assets/missing.js", "/missing.html",
    ]) {
      const response = await fetch(`${base}${route}`);
      assert.equal(response.status, 404, route);
      assert.match(response.headers.get("content-type"), /text\/html/);
      const html = await response.text();
      assert.match(html, /<h1>Page not found<\/h1>/);
      assert.match(html, /noindex, follow/);
      assert.match(html, /href="\/resources"/);
      assert.match(html, /href="\/blog"/);
      assert.doesNotMatch(html, /Page \/<\/title>|rel="canonical"|content="index, follow"/);
    }
    const head = await fetch(`${base}/blog/missing`, { method: "HEAD" });
    assert.equal(head.status, 404);
    assert.equal(await head.text(), "");
  });

  await t.test("known app, auth, invitation, and legacy routes keep SPA fallback", async () => {
    for (const route of [
      "/home-legacy", "/post-sign-in", "/dashboard", "/onboarding", "/businesses",
      "/campaigns", "/qr-codes", "/reviews", "/feedback", "/social-media",
      "/business-analytics", "/insights", "/insigts", "/settings",
      "/admin/leads", "/admin/portal", "/admin/businesses", "/admin/product-orders",
      "/sign-in", "/sign-in/sso-callback", "/sign-up", "/sign-up/verify-email-address",
      "/agency/join/token", "/team/join/token", "/cafe-team/join/token",
      "/team/accept?__clerk_ticket=test",
      "/cafe-restaurant", "/cafe-restaurant/profile-123",
      "/cafe/my-cafe", "/cafe/my-cafe/menu", "/cafe/my-cafe/menu/item-1",
      "/cafe/my-cafe/surprise-me", "/cafe/my-cafe/wifi", "/cafe/my-cafe/games",
      "/cafe/my-cafe/reviews", "/cafe/my-cafe/offers",
      "/dashboard/",
    ]) {
      const response = await fetch(`${base}${route}`);
      assert.equal(response.status, 200, route);
      assert.match(await response.text(), /<title>Page \/<\/title>/);
    }
  });

  await t.test("review handling still returns dynamic metadata, 404, or 503 as appropriate", async () => {
    const response = await fetch(`${base}/review/real-business/main`);
    assert.equal(response.status, 200);
    assert.match(await response.text(), /<h1>Real Business<\/h1>/);
    for (const [route, status] of [
      ["/review/missing/main", 404],
      ["/review/unavailable/main", 503],
      ["/review/incomplete", 404],
    ]) {
      const missing = await fetch(`${base}${route}`);
      assert.equal(missing.status, status);
      assert.match(await missing.text(), /Review link not found/);
    }
  });

  await t.test("static files, HEAD, malformed URLs, and unsupported methods retain correct responses", async () => {
    const asset = await fetch(`${base}/assets/app.js`);
    assert.equal(asset.status, 200);
    assert.match(asset.headers.get("content-type"), /javascript/);
    assert.equal(await asset.text(), "window.loaded = true;");
    const head = await fetch(`${base}/about`, { method: "HEAD" });
    assert.equal(head.status, 200);
    assert.equal(await head.text(), "");
    assert.equal((await fetch(`${base}/%ZZ`)).status, 400);
    assert.equal((await fetch(`${base}/about`, { method: "POST" })).status, 405);
  });

  await t.test("static assets are compressed and safely cached by filename type", async () => {
    const brResponse = await requestRaw(`${base}/${hashedAsset}`, {
      headers: { "accept-encoding": "br, gzip" },
    });
    assert.equal(brResponse.statusCode, 200);
    assert.equal(brResponse.headers["content-encoding"], "br");
    assert.equal(brResponse.headers.vary, "Accept-Encoding");
    assert.equal(
      brResponse.headers["cache-control"],
      "public, max-age=31536000, immutable",
    );
    assert.deepEqual(brotliDecompressSync(brResponse.body), hashedAssetContent);

    const gzipResponse = await requestRaw(`${base}/${hashedAsset}`, {
      headers: { "accept-encoding": "gzip" },
    });
    assert.equal(gzipResponse.headers["content-encoding"], "gzip");
    assert.deepEqual(gunzipSync(gzipResponse.body), hashedAssetContent);

    const qualityPreferredResponse = await requestRaw(`${base}/${hashedAsset}`, {
      headers: { "accept-encoding": "br;q=0.3, gzip;q=1" },
    });
    assert.equal(qualityPreferredResponse.headers["content-encoding"], "gzip");

    const htmlResponse = await requestRaw(`${base}/product-offer`, {
      headers: { "accept-encoding": "br" },
    });
    assert.equal(htmlResponse.statusCode, 200);
    assert.equal(htmlResponse.headers["content-encoding"], "br");
    assert.equal(
      htmlResponse.headers["cache-control"],
      "no-cache, max-age=0, must-revalidate",
    );
    assert.match(
      brotliDecompressSync(htmlResponse.body).toString(),
      /<title>Page \/product-offer<\/title>/,
    );

    const imageResponse = await requestRaw(
      `${base}/product-offer/standee-examples/hero.webp`,
      { headers: { "accept-encoding": "br, gzip" } },
    );
    assert.equal(imageResponse.statusCode, 200);
    assert.equal(imageResponse.headers["content-encoding"], undefined);
    assert.equal(
      imageResponse.headers["cache-control"],
      "public, max-age=86400, stale-while-revalidate=604800",
    );
  });

  await t.test("missing prerendered content fails explicitly instead of serving the homepage", async () => {
    await rm(path.join(directory, "about/index.html"));
    const response = await fetch(`${base}/about`);
    assert.equal(response.status, 500);
    assert.doesNotMatch(await response.text(), /<title>Page \//);
  });
});

test("short links serve business previews and canonical review URLs without scan POSTs", async (t) => {
  const directory = await mkdtemp(path.join(tmpdir(), "short-link-server-"));
  t.after(() => rm(directory, { recursive: true, force: true }));
  await writeFile(path.join(directory, "index.html"), shell);
  const requests = [];
  const base = await startServer(t, {
    directory,
    origin: "https://canonical.example",
    fetchReview: async (endpoint, options) => {
      requests.push({ path: endpoint.pathname, method: options.method || "GET" });
      if (endpoint.pathname.endsWith("/destination")) {
        if (/\/(?:missing|inactive)\//.test(endpoint.pathname)) return new Response(null, { status: 404 });
        if (endpoint.pathname.includes("/offline/")) throw new Error("network failure");
        if (endpoint.pathname.includes("/error/")) return new Response(null, { status: 500 });
        if (endpoint.pathname.includes("/bad-target/")) return Response.json({ targetPath: "https://other.example" });
        return Response.json({ targetPath: "/review/real-business/main" });
      }
      return Response.json({ business: { name: "Real Business" }, campaign: { name: "Main" } });
    },
  });
  for (const userAgent of ["facebookexternalhit/1.1", "GPTBot", "Mozilla/5.0"]) {
    const response = await fetch(`${base}/r/live/?utm_source=qr`, { headers: { "user-agent": userAgent } });
    assert.equal(response.status, 200);
    assert.equal(response.headers.get("cache-control"), "no-store");
    const html = await response.text();
    assert.match(html, /<title>Real Business — Main \| 5-Star.AI<\/title>/);
    assert.match(html, /property="og:title" content="Real Business/);
    assert.match(html, /name="twitter:title" content="Real Business/);
    assert.match(html, /rel="canonical" href="https:\/\/canonical.example\/review\/real-business\/main"/);
    assert.match(html, /<h1>Real Business<\/h1>/);
    assert.doesNotMatch(html, /Generic title|Generic description/);
  }
  const head = await fetch(`${base}/r/live`, { method: "HEAD" });
  assert.equal(head.status, 200);
  assert.equal(await head.text(), "");
  for (const method of ["GET", "HEAD"]) {
    for (const [code, status] of [["missing", 404], ["inactive", 404], ["offline", 503], ["error", 503], ["bad-target", 503]]) {
      const response = await fetch(`${base}/r/${code}`, { method });
      assert.equal(response.status, status, `${method} ${code}`);
      assert.equal(response.headers.get("cache-control"), "no-store");
      if (method === "HEAD") assert.equal(await response.text(), "");
      else assert.match(await response.text(), /noindex, nofollow/);
    }
  }
  assert.ok(requests.every(({ method, path }) => method === "GET" && !path.endsWith("/resolve")));
  const missingOrigin = await startServer(t, { directory, origin: null });
  assert.equal((await fetch(`${missingOrigin}/r/live`)).status, 503);
});

test("production build serves every generated marketing route and rejects unknown URLs", async (t) => {
  const directory = path.resolve(import.meta.dirname, "dist/public");
  // Source-only tests use fixtures above; the build command always emits this
  // inventory before running this same suite.
  let inventory;
  try {
    inventory = await readFile(path.join(directory, "marketing-routes.json"), "utf8");
  } catch (error) {
    if (error.code !== "ENOENT") throw error;
    t.skip("Run pnpm run build to check generated marketing HTML");
    return;
  }
  const base = await startServer(t, { directory });
  for (const route of JSON.parse(inventory)) {
    const response = await fetch(`${base}${route}`);
    assert.equal(response.status, 200, route);
    const html = await response.text();
    assert.match(html, /<h1\b/);
    assert.match(html, /rel="canonical"/);
  }
  for (const route of ["/blog/not-a-real-article", "/not-a-real-page"]) {
    assert.equal((await fetch(`${base}${route}`)).status, 404, route);
  }
});
