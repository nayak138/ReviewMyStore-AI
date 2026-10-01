---
name: Vitest resource contention
description: Interpreting flaky UI test timeouts during concurrent workspace builds
---

A full ReviewMyStore Vitest run hit two failures while workspace typecheck, builds, and additional test processes were running concurrently; rerunning the suite alone passed all 180 tests.

**Why:** CPU and process contention can push async UI tests beyond their default timeout even when the application behavior is correct.

**How to apply:** When a UI test fails only by timing out during a heavy validation batch, rerun Vitest without concurrent builds before changing test timeouts or application code. Treat repeated functional assertion failures as real failures.