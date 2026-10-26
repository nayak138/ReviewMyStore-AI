---
name: Object upload visibility boundary
description: Durable rules for private uploads and explicit public asset access.
---

Generic object uploads must be finalized by the authenticated uploader and receive a private owner ACL by default. Public-asset delivery requires an explicit public ACL. User-uploaded business logo and cover fields are retired; do not add an ACL fallback keyed to those values. Public Google Places photos use their separate same-origin photo proxy.

Treat stored object bytes and their supplied content type as untrusted on every download route. Restrict served MIME types, force download behavior, send `nosniff` and a sandboxed CSP, and avoid caching user-uploaded responses; preserve supported image/video content types needed by social integrations.

**Why:** Business logo/cover values no longer exist in application contracts or storage references, while social uploads and Google-provided photos have distinct active access paths.

**How to apply:** Keep private reads authenticated, keep public assets behind explicit ACL checks, and preserve the Google Places photo proxy independently of generic object storage.