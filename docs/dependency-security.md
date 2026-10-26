# Dependency security remediation

Verified on 2026-10-26 against the requested set of 26 findings.

## Patched packages

| Package | Previous version | Patched version |
| --- | --- | --- |
| proxy-addr | 2.0.7 | 2.0.8 |
| fast-uri | 3.1.6 | 3.1.9 |
| source-map-js | 1.2.1 | 1.2.2 |
| brace-expansion | 5.0.9 | 5.0.12 |
| vite (docs) | 5.4.21 | 6.4.4 |
| vite (app/tooling) | 7.3.6 | 7.3.7 |
| undici | 8.10.0 | 8.12.3 |
| markdown-it | 14.3.0 | 14.3.3 |
| fast-copy | 4.0.4 | 4.3.0 |
| postcss-selector-parser | 6.0.10 | 7.1.7 |

Overrides enforce patched transitive dependencies where parent packages still
resolve to older releases. Existing fast-uri and brace-expansion pins were
updated. The VitePress override is parent-scoped: its latest stable release,
1.6.4, still depends on Vite 5. Using patched Vite 6 avoids adopting a prerelease
VitePress or unnecessarily forcing the docs onto the application's Vite 7.
The docs production build passed with this override.

## Withdrawn finding

`braces@3.0.3` / **GHSA-vfj7-8cjw-p6xm** was withdrawn on 2026-10-23:
the advisory states it is not practically exploitable. There is no published
patched release. Keep the upstream package unchanged; do not substitute
brace-expansion, which has a different API.

Source: https://github.com/advisories/GHSA-vfj7-8cjw-p6xm

## Verification

- `node --test scripts/src/dependency-security.test.mjs` guards patched versions.
- `pnpm install --frozen-lockfile --ignore-scripts` confirms reproducibility.
- `pnpm run typecheck` passed.
- Docs and application production builds passed, including marketing prerender
  verification and all four web-server tests.
- The API workflow built and started, `/api/healthz` returned `{"status":"ok"}`,
  and the public homepage rendered after restarting the application workflows.
- Frontend suite: 196/199 passed. Failures concern missing legacy-homepage markup
  and the footer's old “About 5-Star.AI” link expectation; no application source
  or those tests were changed.
- API suite: 228/230 passed. The public-review rate-limit assertions failed.
  Rerunning that file alone passed 9/10 with a different rate-limit failure.
  These tests use real network counters and wall-clock windows; this change
  does not alter their implementation.

The fresh dependency scan contains **none of the 25 active requested findings**.
It reports four additional findings outside this remediation set:
two in `@vitest/mocker@4.1.11`, one in `body-parser@2.3.0`, and one in
`zod@4.4.3`. They are not suppressed or claimed to be fixed.
