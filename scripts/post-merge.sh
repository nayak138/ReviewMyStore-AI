#!/bin/bash
set -e
pnpm install --frozen-lockfile
pnpm --filter @workspace/scripts exec tsx ensure-social-media-provider-teams.ts
pnpm --filter @workspace/scripts run ensure-shared-provider-usage-schema
pnpm --filter @workspace/scripts run ensure-api-test-schema
pnpm --filter @workspace/scripts run ensure-product-offer-settings-schema
pnpm --filter @workspace/scripts run ensure-team-schema
pnpm --filter @workspace/scripts run ensure-business-subscription-schema
pnpm --filter @workspace/scripts run ensure-platform-business-schema
pnpm --filter @workspace/scripts run cleanup-legacy-redirect-columns
pnpm --filter @workspace/scripts run verify-team-schema
