---
name: Marketing tracking policy
description: Current project boundary for GTM-based marketing tracking
---

The owner approved removing the custom marketing consent banner, persisted choice, app consent signals/defaults, and footer preference controls. Keep GTM-M25V6PXR as the only Meta integration. Do not add direct Pixel code or change GTM tags, triggers, consent settings, or event mappings without separate owner approval.

**Why:** the owner chose to remove the visitor-facing consent choice, while GTM is configured separately from the website and can change independently.

**How to apply:** verify the current published tag setup before removing or changing any remaining app tracking signal. Preserve exactly one direct-load PageView and one per approved SPA route change where the published setup requires them. Do not claim that Meta tracking occurred from GTM configuration or script loading alone; distinguish script loading from an actual event request.

For cookie inventories, separate app-created cookies and storage from hosting-layer cookies and from tags that merely exist in GTM. Replit's serving infrastructure sets the `GAESA` cookie for request routing; the app cannot read or change it. A configured GTM tag does not prove that it fired or set cookies.

**Why:** GTM configuration can change independently, and a tag's presence does not prove a vendor request occurred.

**How to apply:** describe runtime observations as a dated snapshot, qualify untested payment or vendor flows, and verify event requests before stating that a third party tracked a visitor.
