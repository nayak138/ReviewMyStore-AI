---
name: Public origin selection by use case
description: Request-derived public hosts suit OAuth callbacks; QR downloads require the configured canonical origin
---

OAuth callback URLs and provider-facing asset URLs must be built from the incoming request's forwarded public host and protocol. Workspace domain environment variables identify development infrastructure and can send a production authorization flow back to the wrong host, where the user's session is unavailable.

Do not use request-derived origins for campaign QR downloads. Those destinations intentionally use the validated `PUBLIC_APP_ORIGIN` configuration so request host and protocol headers cannot change printed or downloaded QR targets.

**Why:** A published OAuth flow can complete successfully at the workspace domain while the user's authenticated session exists on the published domain, which looks like a sign-in or landing-page redirect failure. QR destinations have the opposite constraint: they need one stable canonical host independent of the request that created the file.

**How to apply:** For browser-initiated OAuth callbacks and provider-facing assets, derive the origin from the trusted forwarded host/protocol. For campaign QR files, read only the validated canonical origin setting. Keep the distinction scoped to these uses; do not globally replace the existing request-derived helper.