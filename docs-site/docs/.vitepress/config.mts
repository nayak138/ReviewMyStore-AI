import { defineConfig } from "vitepress";

const docsOrigin = "https://docs.5-star.ai";
const socialImage = "https://5-star.ai/social/landing-hero-card-2026.png";

export default defineConfig({
  lang: "en-US",
  title: "5-Star.AI Docs",
  titleTemplate: ":title | 5-Star.AI Docs",
  description:
    "Practical guides for agencies and store teams using 5-Star.AI.",
  cleanUrls: true,
  sitemap: {
    hostname: docsOrigin,
  },
  lastUpdated: true,
  vite: {
    build: {
      target: "esnext",
    },
  },
  head: [
    ["link", { rel: "icon", href: "/favicon.png" }],
    ["meta", { name: "theme-color", content: "#f7f8fc" }],
    ["meta", { property: "og:site_name", content: "5-Star.AI Docs" }],
  ],
  transformHead({ pageData }) {
    const title = `${pageData.title} | 5-Star.AI Docs`;
    const description =
      pageData.description ||
      "Practical guides for agencies and store teams using 5-Star.AI.";
    // VitePress serves clean URLs and maps index.md to its containing directory.
    const path = pageData.relativePath
      .replace(/(^|\/)index\.md$/, "$1")
      .replace(/\.md$/, "");
    const url = new URL(path, `${docsOrigin}/`).href;

    return [
      ["link", { rel: "canonical", href: url }],
      ["meta", { property: "og:type", content: "website" }],
      ["meta", { property: "og:title", content: title }],
      ["meta", { property: "og:description", content: description }],
      ["meta", { property: "og:url", content: url }],
      ["meta", { property: "og:image", content: socialImage }],
      ["meta", { property: "og:image:width", content: "1200" }],
      ["meta", { property: "og:image:height", content: "630" }],
      ["meta", { property: "og:image:alt", content: "5-Star.AI review management platform" }],
      ["meta", { name: "twitter:card", content: "summary_large_image" }],
      ["meta", { name: "twitter:title", content: title }],
      ["meta", { name: "twitter:description", content: description }],
      ["meta", { name: "twitter:image", content: socialImage }],
      ["meta", { name: "twitter:image:alt", content: "5-Star.AI review management platform" }],
    ];
  },
  themeConfig: {
    logo: "/favicon.png",
    siteTitle: "5-Star.AI Docs",
    outline: {
      level: [2, 3],
      label: "On this page",
    },
    search: {
      provider: "local",
    },
    nav: [
      { text: "Agency guide", link: "/agencies" },
      { text: "Store owner guide", link: "/store-owners" },
      { text: "Usage guide", link: "/usage-and-social" },
    ],
    sidebar: [
      {
        text: "Guides",
        items: [
          { text: "Overview", link: "/" },
          { text: "For Agencies", link: "/agencies" },
          { text: "For Store Owners", link: "/store-owners" },
          { text: "Usage & Social Publishing", link: "/usage-and-social" },
        ],
      },
    ],
    footer: {
      message: "Practical guidance for better review operations.",
      copyright: "© 5-Star.AI",
    },
  },
});