import { createServer } from "node:http";
import { readFile, stat } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.dirname(fileURLToPath(import.meta.url));
const publicDir = path.join(root, "dist/public");
const port = Number(process.env.PORT || 25504);
const canonicalOrigin = process.env.PUBLIC_APP_ORIGIN?.replace(/\/+$/, "");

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

function reviewRoute(pathname) {
  const match = pathname.match(/^\/review\/([^/]+)\/([^/]+)\/?$/);
  return match ? { businessSlug: match[1], campaignSlug: match[2] } : null;
}

async function serveReview(req, res, pathname) {
  const params = reviewRoute(pathname);
  if (!params || !canonicalOrigin) return false;
  const endpoint = new URL(
    `/api/v1/public/review/${encodeURIComponent(params.businessSlug)}/${encodeURIComponent(params.campaignSlug)}`,
    `${canonicalOrigin}/`,
  );
  let response;
  try {
    response = await fetch(endpoint, { headers: { accept: "application/json" } });
  } catch {
    res.writeHead(503, { "content-type": "text/html; charset=utf-8", "cache-control": "no-store" });
    res.end(buildNotFoundHtml());
    return true;
  }
  if (response.status === 404) {
    res.writeHead(404, { "content-type": "text/html; charset=utf-8", "cache-control": "no-store" });
    res.end(buildNotFoundHtml());
    return true;
  }
  if (!response.ok) {
    res.writeHead(503, { "content-type": "text/html; charset=utf-8", "cache-control": "no-store" });
    res.end(buildNotFoundHtml());
    return true;
  }
  const payload = await response.json();
  const page = payload?.data ?? payload;
  const shell = await readFile(path.join(publicDir, "index.html"), "utf8");
  const html = buildReviewHtml(shell, page, pathname, canonicalOrigin);
  res.writeHead(200, { "content-type": "text/html; charset=utf-8", "cache-control": "public, max-age=60, s-maxage=300" });
  res.end(html);
  return true;
}

const server = createServer(async (req, res) => {
  const url = new URL(req.url || "/", "http://localhost");
  if (req.method !== "GET" && req.method !== "HEAD") {
    res.writeHead(405, { allow: "GET, HEAD" }).end();
    return;
  }
  if (await serveReview(req, res, url.pathname)) return;
  if (url.pathname.startsWith("/review/")) {
    res.writeHead(404, { "content-type": "text/html; charset=utf-8", "cache-control": "no-store" });
    res.end(buildNotFoundHtml());
    return;
  }

  let relative;
  try {
    relative = decodeURIComponent(url.pathname).replace(/^\/+/, "");
  } catch {
    res.writeHead(400).end("Bad request");
    return;
  }
  const candidate = path.resolve(publicDir, relative || "index.html");
  if (!candidate.startsWith(`${publicDir}${path.sep}`) && candidate !== path.join(publicDir, "index.html")) {
    res.writeHead(400).end("Bad request");
    return;
  }
  let filePath = candidate;
  try {
    if ((await stat(filePath)).isDirectory()) filePath = path.join(filePath, "index.html");
    const content = await readFile(filePath);
    res.writeHead(200, { "content-type": mimeTypes[path.extname(filePath)] || "application/octet-stream" });
    res.end(req.method === "HEAD" ? undefined : content);
  } catch {
    if (path.extname(url.pathname)) {
      res.writeHead(404).end("Not found");
      return;
    }
    const shell = await readFile(path.join(publicDir, "index.html"));
    res.writeHead(200, { "content-type": "text/html; charset=utf-8" });
    res.end(req.method === "HEAD" ? undefined : shell);
  }
});

if (import.meta.url === `file://${process.argv[1]}`) {
  if (process.env.NODE_ENV === "production" && !canonicalOrigin) {
    throw new Error("PUBLIC_APP_ORIGIN is required for dynamic review metadata.");
  }
  server.listen(port, "0.0.0.0", () => console.log(`ReviewMyStore web server listening on ${port}`));
}
