---
name: Order recovery origin boundary
description: User-confirmed scope for cross-origin unpaid order recovery.
---

Order recovery supports browser tabs and site origins only when they reach the same server-side order database. It does not bridge Replit's separate development and production databases.

**Why:** the user selected same-database origins after learning that preview and published production use isolated data stores; development and production also use different Razorpay payment modes.

**How to apply:** keep recovery grants and order lookup scoped to one environment. Treat cross-environment order sharing or payment continuation as a separate design that needs explicit approval.
