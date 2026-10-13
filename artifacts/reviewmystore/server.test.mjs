import assert from "node:assert/strict";
import test from "node:test";
import { buildNotFoundHtml, buildReviewHtml } from "./server.mjs";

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
