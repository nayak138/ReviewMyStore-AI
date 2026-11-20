import assert from "node:assert/strict";
import { readFile, readdir } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import test from "node:test";

const docsDir = new URL("../docs/", import.meta.url);
const distDir = new URL(".vitepress/dist/", docsDir);
const image = "https://5-star.ai/social/landing-hero-card-2026.png";

function attributes(tag) {
  return Object.fromEntries(
    [...tag.matchAll(/([\w:-]+)="([^"]*)"/g)].map(([, key, value]) => [
      key,
      value.replace(/&amp;/g, "&").replace(/&quot;/g, '"').replace(/&#39;/g, "'"),
    ]),
  );
}

// Check the actual static HTML social crawlers receive, not client-side state.
for (const file of (await readdir(docsDir)).filter((name) => name.endsWith(".md"))) {
  test(`${file} emits route-specific social metadata`, async () => {
    const markdown = await readFile(new URL(file, docsDir), "utf8");
    const title = markdown.match(/^title: (.+)$/m)[1];
    const description = markdown.match(/^description: (.+)$/m)[1];
    const route = file === "index.md" ? "" : file.replace(/\.md$/, "");
    const url = `https://docs.5-star.ai/${route}`;
    const html = await readFile(
      fileURLToPath(new URL(file.replace(/\.md$/, ".html"), distDir)),
      "utf8",
    );
    const head = html.split("</head>")[0];
    const meta = [...head.matchAll(/<meta\b[^>]*>/g)].map(([tag]) => attributes(tag));
    const links = [...head.matchAll(/<link\b[^>]*>/g)].map(([tag]) => attributes(tag));
    const expected = {
      "og:site_name": "5-Star.AI Docs",
      "og:type": "website",
      "og:title": `${title} | 5-Star.AI Docs`,
      "og:description": description,
      "og:url": url,
      "og:image": image,
      "og:image:width": "1200",
      "og:image:height": "630",
      "og:image:alt": "5-Star.AI review management platform",
      "twitter:card": "summary_large_image",
      "twitter:title": `${title} | 5-Star.AI Docs`,
      "twitter:description": description,
      "twitter:image": image,
      "twitter:image:alt": "5-Star.AI review management platform",
    };
    for (const [key, value] of Object.entries(expected)) {
      const matches = meta.filter((tag) => (tag.property ?? tag.name) === key);
      assert.equal(matches.length, 1, `${key} must appear exactly once`);
      assert.equal(matches[0].content, value, key);
    }
    assert.deepEqual(links.filter((tag) => tag.rel === "canonical"), [
      { rel: "canonical", href: url },
    ]);
    assert.ok(links.some((tag) => tag.rel === "icon" && tag.href === "/favicon.png"));
  });
}
