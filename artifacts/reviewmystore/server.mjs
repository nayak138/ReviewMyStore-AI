import { createServer } from "node:http";
import { readFile, stat } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import {
  brotliCompress as brotliCompressCallback,
  constants as zlibConstants,
  gzip as gzipCallback,
} from "node:zlib";

const root = path.dirname(fileURLToPath(import.meta.url));
const publicDir = path.join(root, "dist/public");
const port = Number(process.env.PORT || 25504);
const canonicalOrigin = process.env.PUBLIC_APP_ORIGIN?.replace(/\/+$/, "");
const brotliCompress = promisify(brotliCompressCallback);
const gzip = promisify(gzipCallback);
const COMPRESSIBLE_EXTENSIONS = new Set([".css", ".html", ".js", ".json", ".svg", ".txt", ".xml"]);
const MAX_COMPRESSED_CACHE_ENTRIES = 160;

const mimeTypes = {
  ".css": "text/css; charset=utf-8",
  ".html": "text/html; charset=utf-8",
  ".ico": "image/x-icon",
  ".js": "text/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".png": "image/png",
  ".svg": "image/svg+xml",
  ".webp": "image/webp",
  ".woff2": "font/woff2",
  ".xlsx": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
};

export function escapeHtml(value) {
  return String(value ?? "").replace(/[&<>"']/g, (char) => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&#39;",
  })[char]);
}

function cacheControlForStaticFile(filePath, directory) {
  const relativePath = path.relative(directory, filePath).split(path.sep).join("/");
  if (path.extname(filePath).toLowerCase() === ".html") {
    return "no-cache, max-age=0, must-revalidate";
  }

  const fileName = path.basename(filePath);
  const isFingerprintAsset =
    relativePath.startsWith("assets/") &&
    /-[a-z\d_-]{8,}\.[a-z\d]+$/i.test(fileName);
  if (isFingerprintAsset) {
    return "public, max-age=31536000, immutable";
  }

  return "public, max-age=86400, stale-while-revalidate=604800";
}

function preferredContentEncoding(headerValue) {
  if (!headerValue) return null;
  const qualities = new Map();
  for (const part of headerValue.split(",")) {
    const [name, ...parameters] = part.trim().toLowerCase().split(";");
    if (!name) continue;
    const qualityParameter = parameters
      .map((parameter) => parameter.trim())
      .find((parameter) => parameter.startsWith("q="));
    const parsedQuality = qualityParameter ? Number(qualityParameter.slice(2)) : 1;
    const quality =
      Number.isFinite(parsedQuality) && parsedQuality >= 0 && parsedQuality <= 1
        ? parsedQuality
        : 0;
    qualities.set(name, quality);
  }
  const qualityFor = (encoding) => qualities.get(encoding) ?? qualities.get("*") ?? 0;
  const encodings = ["br", "gzip"];
  let selected = null;
  let selectedQuality = 0;
  for (const encoding of encodings) {
    const quality = qualityFor(encoding);
    if (quality > selectedQuality) {
      selected = encoding;
      selectedQuality = quality;
    }
  }
  return selected;
}

function createStaticCompressor() {
  const compressedContent = new Map();
  return async function compress(filePath, content, encoding) {
    const key = `${filePath}\u0000${encoding}`;
    const cached = compressedContent.get(key);
    if (cached) return cached;

    const compressed = (async () => {
      if (encoding === "br") {
        return brotliCompress(content, {
          params: { [zlibConstants.BROTLI_PARAM_QUALITY]: 4 },
        });
      }
      return gzip(content, { level: 6 });
    })();
    compressedContent.set(key, compressed);
    compressed.catch(() => compressedContent.delete(key));
    while (compressedContent.size > MAX_COMPRESSED_CACHE_ENTRIES) {
      compressedContent.delete(compressedContent.keys().next().value);
    }
    return compressed;
  };
}

function replaceMeta(html, selector, value) {
  return html.replace(selector, (_match, before, after) => `${before}${escapeHtml(value)}${after}`);
}

function replaceRootContent(html, content) {
  const rootTag = /<div\b(?=[^>]*\bid=["']root["'])[^>]*>/i.exec(html);
  if (!rootTag) throw new Error("Marketing HTML shell is missing its root element.");

  const tokens = /<!--[\s\S]*?-->|<script\b[^>]*>[\s\S]*?<\/script\s*>|<style\b[^>]*>[\s\S]*?<\/style\s*>|<\/?div\b[^>]*>/gi;
  tokens.lastIndex = rootTag.index + rootTag[0].length;
  let depth = 1;
  let token;
  while ((token = tokens.exec(html))) {
    if (/^<\/div\b/i.test(token[0])) depth -= 1;
    else if (/^<div\b/i.test(token[0])) depth += 1;
    if (depth !== 0) continue;

    const openTag = rootTag[0]
      .replace(/\sdata-ssr-meta-only(?:=(?:"[^"]*"|'[^']*'|[^\s>]+))?/i, "")
      .replace(/\s*>$/, ' data-ssr-meta-only="true">');
    return `${html.slice(0, rootTag.index)}${openTag}${content}${html.slice(tokens.lastIndex)}`;
  }

  throw new Error("Marketing HTML shell has an unclosed root element.");
}

export function buildReviewHtml(shell, page, route, origin) {
  const { business, campaign } = page;
  const title = `${business.name} — ${campaign.name} | 5-Star.AI`;
  const description = [
    `Share your experience at ${business.name}.`,
    `Campaign: ${campaign.name}.`,
    business.category ? `${business.category}.` : "",
    business.address ? `Located at ${business.address}.` : "",
  ].filter(Boolean).join(" ");
  const canonicalRoute = route.replace(/\/+$/, "") || "/";
  const canonicalUrl = new URL(canonicalRoute, `${origin}/`).href;
  let imageUrl = new URL("/social/social-card.png", `${origin}/`).href;
  if (business.headerImageUrl) {
    try {
      const candidate = new URL(business.headerImageUrl, `${origin}/`);
      if (candidate.protocol === "https:") imageUrl = candidate.href;
    } catch {}
  }
  const body = `<main><h1>${escapeHtml(business.name)}</h1><h2>${escapeHtml(campaign.name)}</h2><p>${escapeHtml(description)}</p><p>Choose what stood out and share your review with ${escapeHtml(business.name)}.</p></main>`;
  let html = shell
    .replace(/<link rel="canonical"[^>]*>/gi, "")
    .replace(/<meta property="og:url"[^>]*>/gi, "")
    .replace(/<title>[^<]*<\/title>/i, `<title>${escapeHtml(title)}</title>`);
  html = replaceMeta(html, /(<meta name="description" content=")[^"]*(")/i, description);
  html = replaceMeta(html, /(<meta property="og:title" content=")[^"]*(")/i, title);
  html = replaceMeta(html, /(<meta property="og:description" content=")[^"]*(")/i, description);
  html = replaceMeta(html, /(<meta property="og:image" content=")[^"]*(")/i, imageUrl);
  html = replaceMeta(html, /(<meta name="twitter:title" content=")[^"]*(")/i, title);
  html = replaceMeta(html, /(<meta name="twitter:description" content=")[^"]*(")/i, description);
  html = replaceMeta(html, /(<meta name="twitter:image" content=")[^"]*(")/i, imageUrl);
  html = html
    .replace(/\s*<meta property="og:image:(?:width|height|type)"[^>]*>/gi, "")
    .replace(/(<meta property="og:image:alt" content=")[^"]*(")/i, `$1${escapeHtml(business.name)}$2`)
    .replace(/(<meta name="twitter:image:alt" content=")[^"]*(")/i, `$1${escapeHtml(business.name)}$2`)
    .replace("</head>", `    <meta property="og:url" content="${escapeHtml(canonicalUrl)}" />\n    <link rel="canonical" href="${escapeHtml(canonicalUrl)}" />\n    <meta name="robots" content="index, follow" />\n  </head>`);
  return replaceRootContent(html, body);
}

export function buildNotFoundHtml() {
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="robots" content="noindex, nofollow"><title>Review link not found | 5-Star.AI</title></head><body><main><h1>Review link not found</h1><p>This business or campaign is unavailable. Please ask the business for an updated link.</p></main></body></html>`;
}

export function buildPageNotFoundHtml() {
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><meta name="robots" content="noindex, follow"><title>Page not found | 5-Star.AI</title></head><body><main><h1>Page not found</h1><p>This page does not exist or may have moved.</p><nav aria-label="Find a page"><ul><li><a href="/">5-Star.AI home</a></li><li><a href="/resources">Resources and guides</a></li><li><a href="/blog">Google reviews and local SEO blog</a></li><li><a href="/product-offer">Buy a Google Review QR</a></li></ul></nav></main></body></html>`;
}

// Keep these aligned with AuthenticatedApp's routes. Unknown public paths must
// never inherit the homepage's successful status, canonical, or index directive.
export function isSpaRoute(pathname) {
  return /^\/(?:home-legacy|post-sign-in|dashboard|onboarding|businesses|campaigns|qr-codes|reviews|feedback|social-media|business-analytics|insights|insigts|settings)$/.test(pathname)
    || /^\/admin\/(?:leads|portal|businesses|product-orders)$/.test(pathname)
    || /^\/(?:sign-in|sign-up)(?:\/.*)?$/.test(pathname)
    || /^\/(?:agency|team|cafe-team)\/join\/[^/]+$/.test(pathname)
    || /^\/cafe-restaurant(?:\/[^/]+)?$/.test(pathname)
    || /^\/cafe\/[^/]+(?:\/(?:menu(?:\/[^/]+)?|surprise-me|wifi|games|reviews|offers))?$/.test(pathname)
    || pathname === "/team/accept";
}

function reviewRoute(pathname) {
  const match = pathname.match(/^\/review\/([^/]+)\/([^/]+)\/?$/);
  return match ? { businessSlug: match[1], campaignSlug: match[2] } : null;
}

async function serveReview(req, res, pathname, directory, origin, fetchReview, cacheControl = "public, max-age=60, s-maxage=300") {
  const params = reviewRoute(pathname);
  if (!params || !origin) return false;
  const endpoint = new URL(
    `/api/v1/public/review/${encodeURIComponent(params.businessSlug)}/${encodeURIComponent(params.campaignSlug)}`,
    `${origin}/`,
  );
  let response;
  try {
    response = await fetchReview(endpoint, { headers: { accept: "application/json" } });
  } catch {
    res.writeHead(503, { "content-type": "text/html; charset=utf-8", "cache-control": "no-store" });
    res.end(req.method === "HEAD" ? undefined : buildNotFoundHtml());
    return true;
  }
  if (response.status === 404) {
    res.writeHead(404, { "content-type": "text/html; charset=utf-8", "cache-control": "no-store" });
    res.end(req.method === "HEAD" ? undefined : buildNotFoundHtml());
    return true;
  }
  if (!response.ok) {
    res.writeHead(503, { "content-type": "text/html; charset=utf-8", "cache-control": "no-store" });
    res.end(req.method === "HEAD" ? undefined : buildNotFoundHtml());
    return true;
  }
  const payload = await response.json();
  const page = payload?.data ?? payload;
  const shell = await readFile(path.join(directory, "index.html"), "utf8");
  const html = buildReviewHtml(shell, page, pathname, origin);
  res.writeHead(200, { "content-type": "text/html; charset=utf-8", "cache-control": cacheControl });
  res.end(req.method === "HEAD" ? undefined : html);
  return true;
}

export function createWebServer({
  directory = publicDir,
  origin = canonicalOrigin,
  fetchReview = fetch,
} = {}) {
  const compressStaticContent = createStaticCompressor();
  // Load the build's authoritative public route inventory once, on demand.
  let marketingRoutes;
  async function handleRequest(req, res) {
    const url = new URL(req.url || "/", "http://localhost");
    if (req.method !== "GET" && req.method !== "HEAD") {
      res.writeHead(405, { allow: "GET, HEAD" }).end();
      return;
    }
    // Render business-specific source HTML while preserving the browser's
    // existing POST scan flow. GET/HEAD lookup must never count as a QR scan.
    const shortLink = url.pathname.match(/^\/r\/([^/]+)\/?$/);
    if (shortLink) {
      let status = 503;
      try {
        if (!origin) throw new Error("Missing public origin");
        const code = decodeURIComponent(shortLink[1]);
        const endpoint = new URL(`/api/v1/public/redirect/${encodeURIComponent(code)}/destination`, `${origin}/`);
        const response = await fetchReview(endpoint, { headers: { accept: "application/json" } });
        if (response.status === 404) {
          status = 404;
        } else if (response.ok) {
          const { targetPath } = await response.json();
          if (typeof targetPath !== "string" || !reviewRoute(targetPath)) throw new Error("Invalid destination");
          if (await serveReview(req, res, targetPath, directory, origin, fetchReview, "no-store")) return;
        }
      } catch {
        // Provider failures must not become successful homepage responses.
      }
      res.writeHead(status, { "content-type": "text/html; charset=utf-8", "cache-control": "no-store" });
      res.end(req.method === "HEAD" ? undefined : buildNotFoundHtml());
      return;
    }
    if (await serveReview(req, res, url.pathname, directory, origin, fetchReview)) return;
    if (url.pathname.startsWith("/review/")) {
      res.writeHead(404, { "content-type": "text/html; charset=utf-8", "cache-control": "no-store" });
      res.end(req.method === "HEAD" ? undefined : buildNotFoundHtml());
      return;
    }

    let relative;
    try {
      relative = decodeURIComponent(url.pathname).replace(/^\/+/, "");
    } catch {
      res.writeHead(400).end("Bad request");
      return;
    }
    const candidate = path.resolve(directory, relative || "index.html");
    if (!candidate.startsWith(`${directory}${path.sep}`) && candidate !== path.join(directory, "index.html")) {
      res.writeHead(400).end("Bad request");
      return;
    }
    marketingRoutes ??= readFile(path.join(directory, "marketing-routes.json"), "utf8")
      .then((json) => new Set(JSON.parse(json)));
    const route = `/${relative}`.replace(/\/+$/, "") || "/";
    const isMarketingRoute = (await marketingRoutes).has(route);
    const spaFallback = isSpaRoute(route);
    let filePath = isMarketingRoute
      ? path.join(directory, relative, "index.html")
      : spaFallback ? path.join(directory, "index.html") : candidate;
    try {
      if ((await stat(filePath)).isDirectory()) filePath = path.join(filePath, "index.html");
      const content = await readFile(filePath);
      const extension = path.extname(filePath).toLowerCase();
      const contentType = mimeTypes[extension] || "application/octet-stream";
      const compressible =
        COMPRESSIBLE_EXTENSIONS.has(extension) && content.byteLength >= 1024;
      const encoding = compressible
        ? preferredContentEncoding(req.headers["accept-encoding"])
        : null;
      const responseContent = encoding
        ? await compressStaticContent(filePath, content, encoding)
        : content;
      const headers = {
        "content-type": contentType,
        "content-length": responseContent.byteLength,
        "cache-control": cacheControlForStaticFile(filePath, directory),
      };
      if (compressible) headers.vary = "Accept-Encoding";
      if (encoding) headers["content-encoding"] = encoding;
      res.writeHead(200, headers);
      res.end(req.method === "HEAD" ? undefined : responseContent);
    } catch {
      // A missing known page is a broken build, not permission to serve a
      // different page with status 200.
      const status = isMarketingRoute || spaFallback ? 500 : 404;
      res.writeHead(status, {
        "content-type": "text/html; charset=utf-8",
        "cache-control": "no-store",
        "x-robots-tag": "noindex",
      });
      res.end(req.method === "HEAD" ? undefined : status === 404
        ? buildPageNotFoundHtml()
        : "Page temporarily unavailable");
    }
  }
  return createServer((req, res) => {
    handleRequest(req, res).catch(() => {
      res.writeHead(500, { "content-type": "text/plain; charset=utf-8", "cache-control": "no-store" });
      res.end(req.method === "HEAD" ? undefined : "Page temporarily unavailable");
    });
  });
}

if (import.meta.url === `file://${process.argv[1]}`) {
  if (process.env.NODE_ENV === "production" && !canonicalOrigin) {
    throw new Error("PUBLIC_APP_ORIGIN is required for dynamic review metadata.");
  }
  createWebServer().listen(port, "0.0.0.0", () => console.log(`ReviewMyStore web server listening on ${port}`));
}
