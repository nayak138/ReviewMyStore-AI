import { rateLimit } from "./rateLimit";

// Shared, fail-closed safety budget for the new quota-free paid review flow.
// This is an aggregate anti-abuse ceiling, not a monthly per-buyer allowance.
export const lifetimeGlobalRateLimit = rateLimit({
  category: "public-review:lifetime-global", windowMs: 86400_000,
  max: 10000, identity: () => "all",
});
