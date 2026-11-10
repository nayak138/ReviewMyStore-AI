# API rate limiting operations

The API uses **Upstash Redis REST** as its shared fixed-window counter store.
Each request is counted by one atomic Redis Lua operation (`INCR` with
first-hit `PEXPIRE`). Keys include the stable endpoint category, a SHA-256
digest of the trusted identity, and the fixed-window start. Counter state is
shared across API processes and expires automatically in Redis.

## Configuration

Production requires both of these environment variables:

- `UPSTASH_REDIS_REST_URL` — the HTTPS REST URL for the Upstash Redis database.
- `UPSTASH_REDIS_REST_TOKEN` — its bearer token; store it as a Replit Secret.

The API validates both variables and the HTTPS URL during startup. Do not
commit the token or expose it to frontend code. Do not configure only one
variable.

When Upstash is configured locally, the API uses it too. If both variables are
omitted in non-production, the API uses a process-local development store with
a hard limit of 10,000 active counters. Expired entries are pruned on writes;
expired counters reset on access, and expired entries are pruned when new keys
need capacity. When all slots are active, new counters fail closed rather than
evicting an active limit. This fallback is not shared across server processes
and must never be used in production.

## Budgets

All public budgets are keyed by Express-resolved `req.ip` behind the trusted
proxy setting. The API does not parse client-supplied forwarding headers.
Authenticated account actions use the local user ID plus organization ID;
platform users without an organization are isolated by local user ID.

| Endpoint category | Budget |
| --- | ---: |
| Places autocomplete | 30 requests / minute |
| Places details | 20 requests / minute |
| Places photos | 30 requests / minute |
| Public review page | 30 requests / minute |
| Public review generation | 10 requests / minute |
| Google redirect tracking | 20 requests / minute |
| Customer-action tracking | 20 requests / minute |
| Private feedback submission | 5 requests / minute |
| Demo review generation | 10 requests / minute |
| QR/NFC redirect resolution | 20 requests / minute |
| Public demo/contact submissions | 5 requests / 10 minutes |
| Authenticated account data export | 3 requests / hour |
| Authenticated account deactivation requests | 3 requests / day |
| QR order creation | 10 requests / hour / IP; 1,000 / hour aggregate |
| Private order status | 40 requests / minute / IP |
| QR payment verification and reconciliation | 10 requests / minute / IP |
| Paid lifetime AI generation safety budget | 10,000 requests / UTC day aggregate |

Each category has an independent fixed-window counter. In particular, Google
redirect tracking and customer-action tracking do not share a budget.

Paid QR entitlements bypass the business's monthly commercial AI allowance and
the legacy organization quota, but retain per-IP/session safeguards. Their
aggregate daily budget is an anti-abuse circuit breaker, not a per-buyer
subscription allowance. Outputs are capped at 800 tokens. The pending generation
record remembers whether organization quota was debited so compensation never
adds quota for an entitled request that did not consume it.

## Outages and client responses

If Redis is missing, unreachable, returns an invalid response, or times out,
the API does not continue with a process-local production counter. The
affected request fails closed with HTTP `503`, code
`RATE_LIMIT_STORE_UNAVAILABLE`, a generic retry message, and `Retry-After: 30`.
The service logs the category and backend error but does not return backend
details to clients.

When a counter exceeds its budget, the API returns HTTP `429`, code
`RATE_LIMITED`, the standard “Too many requests” message, and `Retry-After`
set to the end of the current fixed window.