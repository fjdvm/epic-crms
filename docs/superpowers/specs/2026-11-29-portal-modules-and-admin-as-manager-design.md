# Portal CREOMS Modules, and Admin as a Manager

Date: 2026-11-29. Spans the Portal repo (`brenraphaels-authentication`) and CREOMS.

## Why

The Portal's CREOMS Module checkboxes no longer match the CREOMS sidebar, and the
owner wants Managers and Admin to have the same access and permissions in CREOMS.

## Goals

1. **Portal shows the CREOMS Modules the way the sidebar groups them.**
   - "Dashboard" is shown as **Overview** (Summary and AI insights).
   - "Tickets" is shown as **Customer Support** (Tickets and Conversations).
   - The **Conversations** Module, which CREOMS never checks, is retired.
   - Customer Profiles, Senior/PWD, Orders, Payments, Fulfilment, Returns, Feedback,
     Reports and Management stay as they are.
2. **Admin acts as a Manager in CREOMS.** Admin can do Staff work, approve (refunds,
   "approve anyway", write-offs, replacements, cancellations after dispatch, ID
   checks, shop prices), reassign Tickets and open Commerce Settings. Like CEO and VP,
   Admin is never assigned a Ticket.
3. **Fix the Portal role gaps.** General Manager and VP may hold Management, and VP
   gets the same CREOMS default ticks as CEO.

## Non-goals

- Managers, General Manager, CEO and VP gain **no** Portal admin powers. Admin alone
  keeps user management, logs and health.
- No change to existing grants, with one exception: every existing, not-deleted Admin
  or Super Admin User is granted the Management Module by the migration (owner's
  decision, 2026-11-29). Revoked Management history is not reactivated. Role defaults
  (templates) change for everyone else; an Admin ticks Management for existing Managers.
- No change to what Staff can do.

## Approaches (Portal Module names)

- **A. Display labels only (chosen).** The Portal stores Dashboard and Tickets as
  today and shows "Overview" and "Customer Support", as it already shows CRMS as
  CREOMS. Portal-only, no risk to sign-in. The cost is stored names that differ from
  the screen.
- B. Real rename in the database and CREOMS code: names match everywhere, but needs a
  migration and a careful release order across both apps, with a lock-out risk if it
  goes wrong.

For Admin, the owner chose "Admin gets everything a Manager has" over also giving
Managers the Portal. Accepted trade-off: one Admin can create an account, grant it
access, and approve money.

## Design

### Portal

- A `moduleLabel(systemName, moduleName)` helper beside `uiLabel`, mapping CRMS
  Dashboard → Overview and Tickets → Customer Support. Use it everywhere a Module name
  is shown: the access matrix, account requests, launch cards, and the grant/revoke
  text in audit logs and notifications. Stored values and the integration contract are
  unchanged.
- Migration: retire the CRMS Conversations Module the way Marketing was retired
  (`retiredAt`, revoke active grants, drop templates); remove it from `SEED_SYSTEMS`.
- `MANAGEMENT_ROLES` becomes every Manager-level Role plus Admin: CRMS Manager, CREOMS
  Manager, Manager, General Manager, CEO, VP, Vice President, Admin, Super Admin. The
  refusal message names Managers and Admin.
- Migration and seed: Management template for Admin, General Manager and VP; every
  CREOMS template for VP. The migration also grants Management to every existing,
  not-deleted Admin or Super Admin User without an active grant (only where the User
  never had a revoked Management grant), and the seed stops excluding Management from
  the bootstrap Admin.

### CREOMS

- `shopRole` maps Admin and Super Admin to `manager`; both join `OWNER_ROLES` so they
  are never assigned a Ticket. The `"admin"` shop Role and its view-only branches go
  (AI insights read-only, Approvals "Admin view only", Returns and Payments "View
  only", Conversations, ticket rows, reports, unusual activity, COD route).
- The Cash on Delivery amount is the one thing only Admin could change. It becomes
  Manager-level, so Admin keeps it and Managers gain it (my call: "same permissions").
- The dev bypass keeps an `admin` user, who now behaves as a Manager.
- Approvals and audit entries show the Admin's own name, as they do for Managers.
- AI features: Admin triggers them as a Manager does. The "Admin never causes a model
  call" rule is retired.
- Update the roles rule in `AGENTS.md`, `CLAUDE.md` and `CONTEXT.md`. The Figma role
  notes will be out of date, and these files win until they are changed.

## Left to the builder

- The exact list of screens that show Module names in the Portal.
- The order of the checkboxes (Overview first, matching the sidebar, if order is
  configurable).
- Updating the tests that assert Admin is view-only.

## Delivery

Two PRs, one per repo. The Portal PR can ship first: the labels and Management fix
work with today's CREOMS. CREOMS then ships the Admin change.
