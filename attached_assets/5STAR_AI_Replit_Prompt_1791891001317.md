# 5-STAR.AI — Replit Agent Prompt

Copy this prompt into the existing 5-STAR.AI Replit project.

Fix social sharing previews and page routing across the entire 5-STAR.AI website.

Please inspect the existing application architecture first, then implement a permanent, reusable solution. Do not hardcode individual restaurant URLs or rebuild unrelated parts of the application.

## 1. Homepage and generic links

- When someone shares `https://5-star.ai`, the preview must represent the real landing-page hero section: the actual headline, description, brand, and a suitable hero image.
- Use a dedicated social preview image, ideally 1200 × 630 pixels, based on the existing hero design.
- Give other existing marketing pages, such as pricing or features, their own appropriate title, description, image, and canonical URL.

## 2. Restaurant and campaign links

Fix routes such as:

`https://5-star.ai/review/the-mirchi-masala-grand-restaurant/restaurant-cafe-table`

- Resolve the correct restaurant and campaign from the database.
- Display the correct business name, logo, branding, welcome message, campaign details, and review experience.
- Generate the sharing preview dynamically from the actual business and campaign data.
- Do not show unrelated sample-business content when a requested restaurant or campaign is missing.

## 3. Metadata for social platforms

For every relevant page, generate correct:

- `og:title`, `og:description`, `og:image`, `og:url`, `og:type`, `og:site_name`
- `twitter:card`, `twitter:title`, `twitter:description`, `twitter:image`
- HTML title, meta description, and canonical URL

Use absolute HTTPS URLs. Keep generic homepage metadata separate from restaurant-specific metadata. Avoid duplicate or conflicting metadata tags.

## 4. Preview images

- Automatically generate or render suitable social preview images for new restaurants and campaigns.
- Use the restaurant's logo, name, and branding when available, plus 5-STAR.AI branding.
- Use a professional fallback if optional images are missing.
- Make images publicly accessible without authentication.
- Do not require manual image creation or source-code changes for each new business.
- Do not alter QR codes or the existing review workflow.

## 5. Server and crawler compatibility

- Ensure correct metadata exists in the initial HTML response; do not rely only on client-side JavaScript.
- Inspect the current hosting and framework, then implement an appropriate server-rendered or server-generated metadata solution.
- Keep public review pages accessible to social crawlers while keeping private dashboards and account data protected.

## 6. Caching and future-proofing

- Ensure newly created restaurants and campaigns automatically receive correct content, metadata, and preview images.
- Refresh cached metadata and images when business branding or campaign information changes.
- Normalize URLs and canonical URLs consistently, and avoid redirect loops.
- Return an appropriate not-found page for invalid business or campaign slugs.

## 7. Test before declaring completion

- Test `https://5-star.ai`.
- Test the Mirchi Masala URL above.
- Test at least two other existing restaurant/campaign URLs.
- Create a test business and verify it works without code changes.
- Test an invalid URL and ensure it does not display unrelated sample content.
- Inspect the initial HTML and verify metadata is present before JavaScript runs.
- Verify preview images are accessible without authentication.
- Use the [Meta Sharing Debugger](https://developers.facebook.com/tools/debug/) to test the deployed URLs if available.
- Run available tests and the production build.

First report the root cause, then implement the fix. At completion, list files changed, tests actually performed, deployment requirements, and remaining limitations. Do not claim a test succeeded unless it was actually performed.

## Acceptance criteria

Generic links show previews appropriate to their own page, with `https://5-star.ai` representing the actual landing-page hero. Restaurant and campaign links show the correct business-specific page and preview. The solution must work automatically for future businesses and campaigns without hardcoding URLs or manually creating every image.

Preserve unrelated features, authentication, billing, and the existing review-generation workflow.
