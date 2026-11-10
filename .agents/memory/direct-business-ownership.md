---
name: Direct-sale business ownership
description: Why platform-managed businesses stay separate from agency tenants and global admin roles.
---

Direct-sale businesses use a dedicated ownerless platform workspace, not the Super Admin's personal organization or an arbitrary agency. Platform ownership must be explicit, never inferred from a business name or missing owner.

**Why:** The user wants only the Super Admin and their team to manage direct purchases, while existing business and public-review infrastructure requires an organization. Assigning these purchases to an agency would allow its owner to manage buyer data.

**How to apply:** Keep the platform workspace out of agency onboarding, owner invitations, agency subscription editing and agency-data resets. Preserve normal tenant checks; new checkout provisioning should use the same platform ownership boundary.

Platform staff receive an explicit, revocable business-management grant, not the global Super Admin role. A regular agency teammate is not automatically platform staff.

**Why:** Business configuration does not require the destructive reset, agency administration or permission-granting powers of Super Admin.

**How to apply:** Only Super Admin grants/revokes staff access; check current grants and account status server-side on every request. Email/invitation automation remains separately deferred by the user.

Manual platform business creation is not proof of a paid lifetime entitlement.

**Why:** The user required manual administration first, then a separately approved checkout milestone with entitlement creation only after verified payment.

**How to apply:** Do not activate paid benefits simply because a business is platform-managed; attach lifetime purchase access to verified order fulfilment in the checkout milestone.

Treat payment reversals and disputes as manual-review cases until an access-revocation policy is agreed; do not automatically delete a purchased business or its lifetime access.

**Why:** The no-refund sales term does not define what should happen to service access after an actual refund or chargeback. Data deletion and automatic revocation would add an unapproved business policy.

**How to apply:** Surface the payment issue to platform staff, preserve the business and audit history, and obtain an explicit policy before automating reversals of service entitlements.
