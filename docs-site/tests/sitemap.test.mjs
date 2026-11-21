import assert from "node:assert/strict";
import { readFile, readdir } from "node:fs/promises";
import test from "node:test";

const docs = new URL("../docs/", import.meta.url);
const dist = new URL(".vitepress/dist/", docs);

test("generated sitemap includes every public guide's clean canonical URL", async () => {
  const sitemap = await readFile(new URL("sitemap.xml", dist), "utf8");
  const urls = [...sitemap.matchAll(/<loc>([^<]+)<\/loc>/g)].map(([, url]) => url);
  const pages = (await readdir(docs)).filter((file) => file.endsWith(".md"));
  const expected = pages.map((file) =>
    `https://docs.5-star.ai/${file === "index.md" ? "" : file.replace(/\.md$/, "")}`,
  );
  assert.deepEqual([...urls].sort(), expected.sort());
  assert.equal(new Set(urls).size, urls.length);
  assert.ok(!urls.some((url) => /\.html|404|localhost/.test(url)));
  const robots = await readFile(new URL("robots.txt", dist), "utf8");
  assert.match(robots, /User-agent: \*\s+Allow: \//);
  assert.match(robots, /Sitemap: https:\/\/docs\.5-star\.ai\/sitemap\.xml/);
});
