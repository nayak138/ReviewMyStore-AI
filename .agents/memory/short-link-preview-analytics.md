---
name: Short-link preview analytics
description: Why share-link previews and customer scan recording must remain separate.
---

**Rule:** Public short-link preview lookups must be read-only: no QR scan events and no customer tracking sessions.

**Why:** Social-preview and AI crawlers fetch shared links without a customer visit. Counting those requests inflates scan analytics. Business-specific initial HTML was chosen instead of an HTTP redirect to preserve the existing browser-only scan POST and tab-scoped token handoff.

**How to apply:** Keep future preview improvements separate from scan recording. If changing to an HTTP redirect, explicitly preserve customer scan attribution without recording crawler GET/HEAD requests.
