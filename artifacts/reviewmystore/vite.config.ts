import path from "path";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";
import { createServer, defineConfig, loadEnv, type Plugin } from "vite";

import runtimeErrorOverlay from "@replit/vite-plugin-runtime-error-modal";

import fs from "node:fs";

import {
  blogPosts,
  type BlogPost,
} from "./src/pages/marketing/blog-data";
import {
  marketingRouteMeta,
  type RouteMeta,
} from "./src/pages/marketing/route-meta";
import { resolveSiteUrl } from "./src/lib/site-url";
import { productSchemas } from "./src/pages/product-offer/product-schema";

/** All indexable marketing routes, including each blog post slug. */
function marketingRoutes(): string[] {
  return [
    "/",
    "/about",
    "/contactus",
    "/blog",
    ...blogPosts.map((p) => `/blog/${p.slug}`),
    "/resources",
    "/privacy",
    "/terms",
    "/product-offer",
  ];
}

function toLastmod(date: string): string | undefined {
  const d = new Date(date);
  return Number.isNaN(d.getTime()) ? undefined : d.toISOString().slice(0, 10);
}

function buildSitemap(siteUrl: string): string {
  const lastmodBySlug = new Map(
    blogPosts.map((p) => [`/blog/${p.slug}`, toLastmod(p.date)]),
  );
  const urls = marketingRoutes()
    .map((route) => {
      const lastmod = lastmodBySlug.get(route);
      return [
        "  <url>",
        `    <loc>${siteUrl}${route === "/" ? "/" : route}</loc>`,
        ...(lastmod ? [`    <lastmod>${lastmod}</lastmod>`] : []),
        `    <priority>${route === "/" ? "1.0" : "0.8"}</priority>`,
        "  </url>",
      ].join("\n");
    })
    .join("\n");
  return [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">',
    urls,
    "</urlset>",
    "",
  ].join("\n");
}

function buildRobots(siteUrl: string): string {
  return `User-agent: *\nAllow: /\n\nSitemap: ${siteUrl}/sitemap.xml\n`;
}

function buildLlmsTxt(siteUrl: string): string {
  const routeMeta = marketingRouteMeta();
  const routes = marketingRoutes();
  const sections = [
    {
      heading: "Product and resources",
      routes: routes.filter(
        (route) =>
          route === "/" ||
          route === "/about" ||
          route === "/resources" ||
          route === "/blog",
      ),
    },
    {
      heading: "Local SEO and reputation management guides",
      routes: routes.filter((route) => route.startsWith("/blog/")),
    },
    {
      heading: "Policies",
      routes: routes.filter(
        (route) =>
          route === "/privacy" ||
          route === "/terms" ||
          route === "/contactus",
      ),
    },
  ];

  const lines = [
    "# 5-Star.AI",
    "",
    "> AI powered Google Reviews. 5-Star.AI pairs smart QR and NFC standees with customer-controlled AI-assisted review drafts, private negative-feedback routing, automated AI reply suggestions, and social media scheduling in one mobile-first platform.",
    "",
    "Use the canonical pages below for product information, setup guidance, and educational content about Google reviews, local SEO, and reputation management.",
  ];

  for (const section of sections) {
    if (section.routes.length === 0) continue;
    lines.push("", `## ${section.heading}`, "");
    for (const route of section.routes) {
      const meta = routeMeta[route];
      const url = `${siteUrl}${route === "/" ? "/" : route}`;
      lines.push(
        `- [${meta?.title ?? route}](${url})${meta ? `: ${meta.description}` : ""}`,
      );
    }
  }

  return `${lines.join("\n")}\n`;
}

function escapeHtml(s: string): string {
  return s
    .replace(/&/g, "&amp;")
    .replace(/"/g, "&quot;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;");
}

function toIsoDate(date: string): string {
  const parsed = new Date(date);
  if (Number.isNaN(parsed.getTime())) {
    throw new Error(`Invalid blog post date: "${date}"`);
  }
  return parsed.toISOString().slice(0, 10);
}

function serializeJsonLd(value: unknown): string {
  return JSON.stringify(value, null, 2).replace(/</g, "\\u003c");
}

function buildBlogPostingJsonLd(post: BlogPost, siteUrl: string): string {
  const url = `${siteUrl}/blog/${post.slug}`;
  const schema = {
    "@context": "https://schema.org",
    "@type": "BlogPosting",
    headline: post.title,
    description: post.excerpt,
    author: {
      "@type": "Organization",
      name: post.author.name,
    },
    datePublished: toIsoDate(post.date),
    ...(post.modifiedDate
      ? { dateModified: toIsoDate(post.modifiedDate) }
      : {}),
    mainEntityOfPage: {
      "@type": "WebPage",
      "@id": url,
    },
    url,
    publisher: {
      "@type": "Organization",
      name: "5-Star.AI",
      url: siteUrl,
    },
  };

  return `    <script type="application/ld+json">\n${serializeJsonLd(schema)}\n    </script>\n`;
}

function buildSiteJsonLd(siteUrl: string): string {
  const siteRoot = `${siteUrl}/`;
  const organizationId = `${siteUrl}/#organization`;
  const websiteId = `${siteUrl}/#website`;
  const applicationId = `${siteUrl}/#webapplication`;
  const schema = {
    "@context": "https://schema.org",
    "@graph": [
      {
        "@type": "Organization",
        "@id": organizationId,
        name: "5-Star.AI",
        legalName: "ODICHAT AI LAB PVT LTD",
        alternateName: ["5-Star AI", "5 Star AI"],
        url: siteRoot,
        brand: {
          "@type": "Brand",
          name: "5-Star.AI",
        },
        sameAs: [
          "https://www.facebook.com/p/5-StarAI-61594646582019/",
          "https://www.instagram.com/5_star.ai/",
        ],
        logo: {
          "@type": "ImageObject",
          url: `${siteUrl}/brand/light-logo.png`,
        },
      },
      {
        "@type": "WebSite",
        "@id": websiteId,
        url: siteRoot,
        name: "5-Star.AI",
        publisher: { "@id": organizationId },
      },
      {
        "@type": "WebApplication",
        "@id": applicationId,
        name: "5-Star.AI",
        url: siteRoot,
        applicationCategory: "BusinessApplication",
        operatingSystem: "Web",
        description:
          "QR campaign links and customer-controlled AI-assisted Google review drafts help turn every in-store visit into an invitation to leave a Google review. 5-Star.AI pairs smart QR & NFC standees with customer-controlled AI review drafts, private negative-feedback routing, automated AI reply suggestions, and social media scheduling—all in one mobile-first platform.",
        publisher: { "@id": organizationId },
        isPartOf: { "@id": websiteId },
      },
    ],
  };
  return `    <script type="application/ld+json" data-site-schema>\n${serializeJsonLd(schema)}\n    </script>\n`;
}

/**
 * Rewrites the HTML shell's title/description/OG/Twitter tags for a specific
 * marketing route and adds canonical + og:url, so crawlers and social bots
 * that never run JavaScript still see per-page metadata.
 */
function injectRouteMeta(
  html: string,
  route: string,
  meta: RouteMeta,
  siteUrl: string,
): string {
  const title = escapeHtml(meta.title);
  const description = escapeHtml(meta.description);
  const url = `${siteUrl}${route === "/" ? "/" : route}`;
  const image = `${siteUrl}${meta.socialImage ?? "/social/social-card.png"}`;
  const imageAlt = escapeHtml(
    meta.socialImageAlt ??
      "5-Star.AI — AI powered Google Reviews with QR campaigns and customer-controlled AI drafts.",
  );
  const blogPost = route.startsWith("/blog/")
    ? blogPosts.find((post) => `/blog/${post.slug}` === route)
    : undefined;
  // The build shell may already have passed through transformIndexHtml.
  // Replace route-specific tags rather than accumulating the homepage canonical.
  let out = html
    .replace(/\s*<link rel="canonical"[^>]*>/g, "")
    .replace(/\s*<meta property="og:url"[^>]*>/g, "")
    .replace(/\s*<script type="application\/ld\+json" data-site-schema>[\s\S]*?<\/script>/g, "")
    .replace(/\s*<script type="application\/ld\+json" data-route-schema>[\s\S]*?<\/script>/g, "")
    .replace(/<title>[^<]*<\/title>/, `<title>${title}</title>`)
    .replace(
      /(<meta name="description" content=")[^"]*(")/,
      `$1${description}$2`,
    )
    .replace(/(<meta property="og:title" content=")[^"]*(")/, `$1${title}$2`)
    .replace(
      /(<meta property="og:description" content=")[^"]*(")/,
      `$1${description}$2`,
    )
    .replace(/(<meta name="twitter:title" content=")[^"]*(")/, `$1${title}$2`)
    .replace(
      /(<meta name="twitter:description" content=")[^"]*(")/,
      `$1${description}$2`,
    )
    .replace(/(<meta property="og:image" content=")[^"]*(")/, `$1${image}$2`)
    .replace(
      /(<meta property="og:image:alt" content=")[^"]*(")/,
      `$1${imageAlt}$2`,
    )
    .replace(/(<meta name="twitter:image" content=")[^"]*(")/, `$1${image}$2`)
    .replace(
      /(<meta name="twitter:image:alt" content=")[^"]*(")/,
      `$1${imageAlt}$2`,
    );
  const articleJsonLd = blogPost
    ? buildBlogPostingJsonLd(blogPost, siteUrl).replace('type="application/ld+json"', 'type="application/ld+json" data-route-schema')
    : "";
  const productsJsonLd = route === "/product-offer"
    ? productSchemas(siteUrl).map((schema) =>
      `    <script type="application/ld+json" data-route-schema>\n${serializeJsonLd(schema)}\n    </script>\n`,
    ).join("")
    : "";
  const extra = `    <meta property="og:url" content="${url}" />\n    <link rel="canonical" href="${url}" />\n${buildSiteJsonLd(siteUrl)}${articleJsonLd}${productsJsonLd}  </head>`;
  out = out.replace("</head>", extra);
  return out;
}

function injectRouteBody(
  html: string,
  body: string,
  route: string,
  base: string,
): string {
  const root = '<div id="root"></div>';
  if (!html.includes(root)) {
    throw new Error("Unable to prerender marketing route: #root shell not found");
  }
  // Static hosting serves this file as the SPA fallback for every unmatched
  // path, including authenticated routes. Without this guard the prerendered
  // marketing markup paints for a frame on a dashboard refresh before React
  // takes over. Clearing #root synchronously keeps that flash off the screen
  // while leaving the crawler-visible markup intact for the real route.
  const guard = `<script>(function(){var b=${JSON.stringify(base.replace(/\/$/, ""))};var p=location.pathname;if(b&&p.indexOf(b)===0){p=p.slice(b.length)||"/";}if(p.length>1){p=p.replace(/\\/+$/,"")||"/";}if(p!==${JSON.stringify(route)}){var r=document.getElementById("root");if(r){r.innerHTML="";}}})();</script>`;
  return html.replace(root, `<div id="root">${body}</div>${guard}`);
}

function injectReviewMeta(
  html: string,
  page: {
    business: { name: string; category?: string | null; address?: string | null; headerImageUrl?: string | null };
    campaign: { name: string };
  },
  route: string,
  siteUrl: string,
): string {
  const { business, campaign } = page;
  const title = `${business.name} — ${campaign.name} | 5-Star.AI`;
  const description = [
    `Share your experience at ${business.name}.`,
    business.category ? `${business.category}.` : "",
    business.address ? `Located at ${business.address}.` : "",
  ].filter(Boolean).join(" ");
  const canonicalRoute = route.replace(/\/+$/, "") || "/";
  const url = `${siteUrl}${canonicalRoute}`;
  let image = `${siteUrl}/social/social-card.png`;
  if (business.headerImageUrl) {
    try {
      const candidate = new URL(business.headerImageUrl, `${siteUrl}/`);
      if (candidate.protocol === "https:") image = candidate.href;
    } catch {}
  }
  let out = html
    .replace(/\s*<link rel="canonical"[^>]*>/gi, "")
    .replace(/\s*<meta property="og:url"[^>]*>/gi, "")
    .replace(/\s*<meta property="og:image:(?:width|height|type)"[^>]*>/gi, "")
    .replace(/<title>[^<]*<\/title>/i, `<title>${escapeHtml(title)}</title>`)
    .replace(/(<meta name="description" content=")[^"]*(")/i, `$1${escapeHtml(description)}$2`)
    .replace(/(<meta property="og:title" content=")[^"]*(")/i, `$1${escapeHtml(title)}$2`)
    .replace(/(<meta property="og:description" content=")[^"]*(")/i, `$1${escapeHtml(description)}$2`)
    .replace(/(<meta property="og:image" content=")[^"]*(")/i, `$1${escapeHtml(image)}$2`)
    .replace(/(<meta name="twitter:title" content=")[^"]*(")/i, `$1${escapeHtml(title)}$2`)
    .replace(/(<meta name="twitter:description" content=")[^"]*(")/i, `$1${escapeHtml(description)}$2`)
    .replace(/(<meta name="twitter:image" content=")[^"]*(")/i, `$1${escapeHtml(image)}$2`);
  const body = `<main><h1>${escapeHtml(business.name)}</h1><h2>${escapeHtml(campaign.name)}</h2><p>${escapeHtml(description)}</p><p>Choose what stood out and share your review with ${escapeHtml(business.name)}.</p></main>`;
  out = out.replace("</head>", `    <meta property="og:url" content="${escapeHtml(url)}" />\n    <link rel="canonical" href="${escapeHtml(url)}" />\n  </head>`);
  return out.replace('<div id="root"></div>', `<div id="root" data-ssr-meta-only="true">${body}</div>`);
}

function reviewRoute(pathname: string) {
  return pathname.match(/^\/review\/([^/]+)\/([^/]+)\/?$/);
}

async function renderMarketingBodies(): Promise<Record<string, string>> {
  const root = path.resolve(import.meta.dirname);
  const server = await createServer({
    configFile: false,
    root,
    appType: "custom",
    plugins: [react()],
    resolve: {
      alias: {
        "@": path.resolve(root, "src"),
        "@assets": path.resolve(root, "..", "..", "attached_assets"),
      },
      dedupe: ["react", "react-dom"],
    },
    server: {
      middlewareMode: true,
      hmr: false,
    },
  });

  try {
    const module = (await server.ssrLoadModule(
      "/src/marketing-prerender.tsx",
    )) as {
      renderMarketingRoute: (route: string) => Promise<string>;
    };
    const renderedRoutes = await Promise.all(
      marketingRoutes().map(async (route) => [
        route,
        await module.renderMarketingRoute(route),
      ] as const),
    );
    return Object.fromEntries(renderedRoutes);
  } finally {
    await server.close();
  }
}

/** Serves SEO discovery files in dev and emits them into the build. */
function seoFilesPlugin(siteUrl: string): Plugin {
  const files: Record<string, { content: () => string; type: string }> = {
    "marketing-routes.json": {
      content: () => JSON.stringify(marketingRoutes()),
      type: "application/json",
    },
    "sitemap.xml": {
      content: () => buildSitemap(siteUrl),
      type: "application/xml",
    },
    "robots.txt": {
      content: () => buildRobots(siteUrl),
      type: "text/plain",
    },
    "llms.txt": {
      content: () => buildLlmsTxt(siteUrl),
      type: "text/plain; charset=utf-8",
    },
  };
  return {
    name: "seo-files",
    configureServer(server) {
      server.middlewares.use((req, res, next) => {
        const pathname = (req.url ?? "").split("?")[0];
        const match = Object.keys(files).find((f) =>
          pathname.endsWith(`/${f}`),
        );
        if (!match) return next();
        res.setHeader("Content-Type", files[match].type);
        res.end(files[match].content());
      });
    },
    transformIndexHtml: {
      order: "post",
        async handler(html, ctx) {
        // Dev-server per-request injection so raw HTTP requests (crawlers,
        // social bots) see route-specific metadata before any JS runs.
        const rawPath = (ctx.originalUrl ?? ctx.path ?? "/").split("?")[0];
        const route =
          rawPath.length > 1 && rawPath.endsWith("/")
            ? rawPath.slice(0, -1)
            : rawPath;
        const reviewMatch = reviewRoute(route);
        if (reviewMatch) {
          try {
            const apiResponse = await fetch(
              `http://127.0.0.1:${process.env.API_SERVER_PORT || "8080"}/api/v1/public/review/${encodeURIComponent(reviewMatch[1])}/${encodeURIComponent(reviewMatch[2])}`,
            );
            if (!apiResponse.ok) {
              if (apiResponse.status === 404) {
                return `<!doctype html><html><head><meta name="robots" content="noindex, nofollow"><title>Review link not found | 5-Star.AI</title></head><body><h1>Review link not found</h1><p>This business or campaign is unavailable.</p></body></html>`;
              }
              return html;
            }
            const payload = await apiResponse.json();
            return injectReviewMeta(html, payload?.data ?? payload, route, siteUrl);
          } catch {
            return html;
          }
        }
        if (route.startsWith("/review/")) {
          return `<!doctype html><html><head><meta name="robots" content="noindex, nofollow"><title>Review link not found | 5-Star.AI</title></head><body><h1>Review link not found</h1><p>This business or campaign is unavailable.</p></body></html>`;
        }
        const meta = marketingRouteMeta()[route || "/"];
        if (!meta) return html;
        return injectRouteMeta(html, route || "/", meta, siteUrl);
      },
    },
    generateBundle() {
      for (const [fileName, file] of Object.entries(files)) {
        this.emitFile({ type: "asset", fileName, source: file.content() });
      }
    },
    // Prerender: write a route-specific index.html for every marketing route
    // so static hosting serves crawler-visible per-page metadata.
    async closeBundle() {
      const outDir = path.resolve(import.meta.dirname, "dist/public");
      const shellPath = path.join(outDir, "index.html");
      if (!fs.existsSync(shellPath)) return;
      const shell = fs.readFileSync(shellPath, "utf8");
      const routeBodies = await renderMarketingBodies();
      for (const [route, meta] of Object.entries(marketingRouteMeta())) {
        const body = routeBodies[route];
        if (!body) {
          throw new Error(`Missing prerendered body for marketing route ${route}`);
        }
        const html = injectRouteBody(
          injectRouteMeta(shell, route, meta, siteUrl),
          body,
          route,
          basePath,
        );
        const target =
          route === "/"
            ? shellPath
            : path.join(outDir, route.replace(/^\//, ""), "index.html");
        fs.mkdirSync(path.dirname(target), { recursive: true });
        fs.writeFileSync(target, html);
      }
    },
  };
}

const rawPort = process.env.PORT;
const port = rawPort ? Number(rawPort) : 5173;

if (Number.isNaN(port) || port <= 0) {
  throw new Error(`Invalid PORT value: "${rawPort}"`);
}

const basePath = process.env.BASE_PATH || "/";

export default defineConfig(async ({ mode }) => {
  const env = loadEnv(mode, process.cwd(), "");
  const siteUrl = resolveSiteUrl(env.VITE_SITE_URL, mode === "production");
  const isDevelopment = mode !== "production";

  return {
    base: basePath,
    plugins: [
      react(),
      tailwindcss({ optimize: false }),
      ...(isDevelopment ? [runtimeErrorOverlay()] : []),
      seoFilesPlugin(siteUrl),
      ...(isDevelopment && process.env.REPL_ID !== undefined
        ? [
            await import("@replit/vite-plugin-cartographer").then((m) =>
              m.cartographer({
                root: path.resolve(import.meta.dirname, ".."),
              }),
            ),
            await import("@replit/vite-plugin-dev-banner").then((m) =>
              m.devBanner(),
            ),
          ]
        : []),
    ],
    resolve: {
      alias: {
        "@": path.resolve(import.meta.dirname, "src"),
        "@assets": path.resolve(
          import.meta.dirname,
          "..",
          "..",
          "attached_assets",
        ),
      },
      dedupe: ["react", "react-dom"],
    },
    root: path.resolve(import.meta.dirname),
    build: {
      outDir: path.resolve(import.meta.dirname, "dist/public"),
      emptyOutDir: true,
    },
    optimizeDeps: {
      // Product checkout is a nested lazy route; scan it during startup so
      // newly discovered checkout dependencies do not invalidate chunks while
      // the preview is loading.
      entries: [
        "index.html",
        "src/pages/marketing/ProductOffer.tsx",
        "src/pages/product-offer/offer-island.tsx",
      ],
    },
    server: {
      port,
      strictPort: true,
      host: "0.0.0.0",
      allowedHosts: true,
      fs: {
        strict: true,
      },
    },
    preview: {
      port,
      host: "0.0.0.0",
      allowedHosts: true,
    },
  };
});
