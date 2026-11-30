---
name: Marketing shell SSR constraints
description: React Query provider availability in the shared marketing layout during static prerender.
---

The shared marketing layout is rendered during static prerender without a React Query provider. Do not mount generated query or mutation hooks in the shell; use the generated direct API request function from a client effect when a read is needed there.

**Why:** A React Query hook in the marketing shell throws during prerender because `QueryClientProvider` is not present in that rendering path.

**How to apply:** Before adding data hooks to shared marketing header/footer components, confirm the server prerender provider setup. Prefer direct public API functions for client-only checks that do not need query cache behavior.
