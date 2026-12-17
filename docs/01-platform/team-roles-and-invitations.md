---
id: team-roles-and-invitations
title: Team Roles, Permissions & 7-Day Invitation Lifecycle
category: 01-platform
audience:
  - merchant
  - ai-agent
  - support-chatbot
  - developer
dashboard_routes:
  - /store/[shopId]/settings
  - /join-team
storefront_routes: []
summary: Staff RBAC roles, shop-level permission enforcement, 7-day team invitation expiration rules, and how logged-out, matching, and mismatched email users accept invitations.
keywords:
  - team
  - invitations
  - rbac
  - roles
  - permissions
  - security
  - expiry
last_verified: "2026-12-17"
---

# Team Roles, Permissions & 7-Day Invitation Lifecycle

## Overview

Tenants can invite team members into their workspace with custom Role-Based Access Control (RBAC) roles (`TeamRole`) defining fine-grained dashboard permissions across orders, products, customers, settings, theme editing, billing, and webhooks.

## Core Business Logic & Rules

### Invitation Lifecycle (`TeamService`)
- **7-Day Token Validity (`INVITATION_EXPIRY_DAYS = 7`)**: Every invitation sets `expiresAt = Instant.now().plus(Duration.ofDays(7))`. Resending an invitation refreshes `expiresAt` by another 7 full days from the resend timestamp.
- **Email Normalization**: Invitee emails are stored and compared in trimmed lowercase (`email.trim().toLowerCase()`) so casing differences never break matching.
- **Acceptance Security Check (`TeamService.acceptInvitation`)**:
  - Rejects expired or missing tokens (`team.invitation.expired` / `team.invitation.not.found`).
  - Requires an authenticated dashboard `User`.
  - Verifies that either the signed-in user's normalized email matches `invitation.email`, **or** `invitation.user.id` already points to that user.
  - Mismatched authenticated users receive `400 Bad Request` (`team.invitation.email_mismatch`) without consuming or deleting the invitation so the intended user can still accept afterward.

### Authenticated vs. Unauthenticated Click Handling (`/join-team`)
- **Not signed in**: Users clicking an email invitation link land on the join-team flow, view non-sensitive invitation metadata (workspace name and invited email), and are guided to **Sign In** or **Create Account** with the invitation token preserved in `callbackUrl` so acceptance completes immediately after auth.
- **Signed in with matching email**: Clicking Accept immediately activates/creates their `TenantMember` row with the assigned `TeamRole`, deletes the consumed `TeamInvitation`, and routes them into the workspace.
- **Signed in with a different email**: The UI clearly warns that the active session email does not match the invited email and offers a **Switch Account / Sign Out** action (re-routing back with the same token) instead of failing silently.
- **Existing Workspace Owners**: If a user already holds `OWNER` role on the tenant, accepting cleans up the redundant invitation row while preserving `OWNER` privileges.

## Merchant Configuration

- **Manage Team & Roles**: Invite staff by email, assign a custom `TeamRole` (e.g., Catalog Manager, Order Fulfillment, Theme Designer), resend pending 7-day invitations, or block/remove active members.
- **Permission Guarding**: Every admin REST endpoint is guarded by `@RolesAllowed` / `@PermissionsAllowed`, and `@StoreAdminFilter` verifies the caller has access to the requested `shopId` under their tenant.

## Customer Experience

This is a merchant workspace feature and does not appear on public customer storefronts.

## Limits, Constraints & Edge Cases

- Invitations expire strictly after **7 days (168 hours)** unless resent.
- Accepting a link while logged into another account in the same browser **never** silently grants access to the wrong user — it raises `team.invitation.email_mismatch` and keeps the invitation valid for the real recipient.

## FAQ & Troubleshooting

**Q: A teammate says their invitation says "email mismatch" when they click the link. Why?**  
A: They are currently signed into the dashboard with a different email address than the one invited. Have them click Switch Account / Sign Out on `/join-team`, then sign in or register using the exact invited email address.

**Q: How long is a team invitation link valid?**  
A: 7 days from creation or the most recent resend.
