---
name: Public checkout order limits
description: The buyer-facing QR/NFC product checkout must not block repeat purchases by client IP.
---

Allow customers to create repeat product orders from the same client IP. Preserve the aggregate order-creation abuse ceiling.

**Why:** The user chose to remove the per-IP limit because it blocked legitimate buyers and development testing.

**How to apply:** Do not reintroduce a per-IP order-creation cap without the user's approval; keep the aggregate safeguard.
