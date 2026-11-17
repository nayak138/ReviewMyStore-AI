---
name: Gradient button edge patches
description: How to diagnose opposite-color slivers on gradient pills and buttons with transparent borders.
---

For a gradient button with a transparent or translucent border, check background origin and repetition before changing its colors or shadow.

**Why:** The defaults `background-origin: padding-box`, `background-clip: border-box`, and `background-repeat: repeat` can repeat the gradient beneath the border. That exposes the rightmost pink at the left edge and leftmost purple at the right edge. Browser-only comparisons confirmed that removing the shadow left the patches intact, while aligning the background to the border box removed them. There were no pseudo-element overlays.

**How to apply:** When approved to fix this symptom, align the background using `background-origin: border-box` and prevent tiling with `background-repeat: no-repeat`. Preserve the intended gradient and unrelated font changes. A passing component test alone cannot establish that the visual defect is gone.
