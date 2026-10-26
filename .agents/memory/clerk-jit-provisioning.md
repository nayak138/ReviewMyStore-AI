---
name: Clerk JIT provisioning + SUPER_ADMIN
description: How local User/Organization records relate to Clerk identities, and how the SUPER_ADMIN role is scoped.
---

Local `User`/`Organization` rows are just-in-time provisioned from the Clerk identity on first authenticated request, rather than via a webhook-driven sync. A `SUPER_ADMIN` role exists as a platform-level role and is granted via an allowlist rather than through organization membership, so a SUPER_ADMIN user has no `organizationId`.

**Why:** keeps auth simple for an early-stage app without needing to stand up Clerk webhooks yet; SUPER_ADMIN is a platform concern (support/ops), not a tenant concern.

**How to apply:** any route/service that is scoped to an Organization (e.g. Business CRUD) should require `req.appUser.organizationId` and return 403 for callers without one, including SUPER_ADMIN — this is a deliberate, unilateral design choice (business management is an Owner/tenant concern) that should be mentioned transparently to the user rather than assumed. If the user wants SUPER_ADMIN to manage all orgs' businesses later, that needs a distinct "impersonate org" or admin-scoped endpoint, not a relaxation of the tenant check.

An email on the super-admin allowlist must reconcile to `SUPER_ADMIN` with no organization, including when the same Clerk subject or a replacement subject already has a local Owner row. Do not use this email-based path for ordinary owner emails.

**Why:** The allowlist is the explicit platform authorization source. Preserving an older Owner role caused configured Super Admins to remain trapped in tenant business screens and unable to reach the admin portal.

**How to apply:** on authenticated lookup, promote an allowlisted local user to `SUPER_ADMIN` and clear organization membership; when Clerk replaces the subject, restrict normalized-email reconciliation to the allowlisted branch. Non-allowlisted owners still require their existing Clerk subject or the normal active-invitation flow.

When a `SUPER_ADMIN` email is removed from the allowlist, revoke the role on the next authenticated lookup and suspend the account. Promotion has already cleared its former organization, so do not assign it to a tenant without an explicit, verified membership.

**Why:** restoring tenant access from an absent or ambiguous prior organization could grant access to the wrong agency; leaving the elevated role intact defeats allowlist revocation.

**How to apply:** use the current allowlist as the source of truth on every authenticated lookup, and preserve suspension even if the email is later re-added so allowlisting cannot silently reactivate a suspended account.

For agency onboarding, first-login JIT provisioning must require a matching active invitation for non-SUPER_ADMIN users, attach the new owner to the invitation's pre-created organization, and consume the invitation in the same transaction. Public signup must not be able to create an uninvited organization.

**Why:** the platform is invitation-only after moving to a B2B agency model; falling back to creating an organization silently reopens public signup and can place an owner in the wrong tenant.

**How to apply:** keep invitation tokens hashed and one-time; validate email, expiry, invitation status, and target organization status before provisioning. Existing users still use the normal lookup path.
