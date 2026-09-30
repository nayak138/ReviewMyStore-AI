---
name: Workspace Chromium for browser checks
description: The workspace provides system Chromium for Playwright instead of Playwright's downloaded browser binary.
---

When local Playwright cannot find its cached Chromium executable, launch the workspace browser at `/repl/tools/bin/chromium` with `--no-sandbox`.

**Why:** The Playwright package can be present while its separately downloaded browser is absent; the workspace system Chromium is already available.

**How to apply:** For shell-driven Playwright checks, pass `executablePath: "/repl/tools/bin/chromium"` to `chromium.launch()` and include `--no-sandbox`.

For Clerk UI screenshots, wait for `.clerk-auth-controls` or `.cl-formButtonPrimary` before capturing. Replit's static preview screenshot can capture the auth shell before Clerk's async form has rendered.

**Why:** In this project, the initial preview capture showed only the shell, while Playwright waiting for Clerk's form found it rendered normally.

**How to apply:** Use a selector-aware Playwright wait when visually checking sign-in or recovery states; do not treat an early shell-only screenshot as proof that Clerk failed to render.