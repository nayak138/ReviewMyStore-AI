---
name: Google Places photo refresh and details cache
description: Prevent a cached stale photo reference from defeating the photo retry path.
---

When a Google Places photo request fails because its resource name is stale, fetch place details with the details-cache bypass enabled before retrying the photo. Normal place-details lookups remain cached.

**Why:** A successful place-details cache entry can contain the same expired photo resource for up to 10 minutes; reusing it makes the existing refresh-and-retry path ineffective.

**How to apply:** Keep the explicit cache bypass limited to stale-photo recovery. Continue caching normal details requests for the configured TTL.