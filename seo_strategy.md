# SEO Strategy

## In scope
- Public marketing pages for 5-Star.AI (formerly ReviewMyStore.ai); canonical marketing origin: https://5-star.ai
- Public blog, resources, About, Contact, policy, and QR PDF / NFC standee purchase pages
- Public help center at https://docs.5-star.ai, linked from the homepage and pricing; source lives in docs-site
- Public customer review and campaign short-link entry pages where source-visible content affects discovery or accessibility

## Out of scope
- Authenticated owner, agency, teammate, and super-admin dashboards
- Internal API documentation and development-only artifacts
- Product-video and mockup artifacts unless linked as public landing pages
- The intentionally noindexed /home-legacy backup is not a search landing page

## Target audience
- Local business owners and agencies seeking to collect genuine Google reviews, manage customer feedback, and draft review replies
- Shop operators buying Google-review QR PDFs and NFC standees

## Primary keywords
- 5-Star.AI / 5-star.ai (branded discovery)
- Google review management software
- Google review QR codes
- AI-assisted review generation
- Customer review collection for local businesses
- Google review NFC standee

## Crawler assumptions
- Search, social-preview, and AI crawlers need meaningful metadata and content in the initial HTML response.
- Public marketing routes use build-time React prerendering, not an empty SPA shell; customer review metadata is supplied dynamically by the production web server.
- Source review does not establish Google's current index state, ranking, backlinks, or externally injected production environment variables.

## Dismissed categories
- (None yet)
