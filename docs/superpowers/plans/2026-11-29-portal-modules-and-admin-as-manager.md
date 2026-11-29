# Portal CREOMS Modules and Admin as a Manager — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** The Portal shows CREOMS Modules as Overview and Customer Support, General Manager, VP and Admin can hold Management, and Admin acts as a Manager in CREOMS.

**Architecture:** Two repos, two PRs, Portal first. In the Portal, display-only labels map stored Module names. A migration retires Conversations, adds role templates and grants Management to existing Admins. In CREOMS, `shopRole` maps Admin to `manager`, and the `"admin"` shop Role and its view-only branches are deleted.

**Tech Stack:** Next.js, TypeScript, Prisma/Postgres (Portal), postgres.js (CREOMS), Vitest.

**Spec:** `docs/superpowers/specs/2026-11-29-portal-modules-and-admin-as-manager-design.md`

**Repos:**
- Portal: `/home/friedrich/workspace/monorepo/final/brenraphaels-authentication`. That checkout is on another branch (`portal-systems-proxy`), so work in a new worktree from `origin/main`, branch `creoms-module-labels-admin-management`.
- CREOMS: `/home/friedrich/workspace/monorepo/final/creoms`, new branch `admin-as-manager` from `main`.

## Global Constraints

- Stored Module names, the System name `CRMS` and the integration contract (`/api/integrations/*` module strings) do not change.
- Labels: CRMS `Dashboard` → `Overview`, CRMS `Tickets` → `Customer Support`. Other Systems' Modules keep their names.
- Manager-level plus Admin Roles for Management: `CRMS Manager`, `CREOMS Manager`, `Manager`, `General Manager`, `CEO`, `VP`, `Vice President`, `Admin`, `Super Admin`.
- Admin and Super Admin are never assigned Tickets (same as CEO and VP).
- Managers gain no Portal admin access (`lib/auth/role-authority.ts` is unchanged).
- Before each push: `npx next typegen`, `npx tsc --noEmit`, `npm test` (both repos). Then open the PR and stop (owner merges).
- Database migrations are pre-approved by the owner, production included.

## Review Focus

1. An Admin opening a Ticket's Assign or Reassign list must not appear as an assignee (CREOMS Task C1, test `isAssignable("Admin") === false`).
2. A `Super Admin` Role string must behave exactly like `Admin` in both repos (tests in C1 and P2).
3. An Admin with no Management grant must still be refused at Commerce Settings, because the Module gate still applies (C1, `tests/management-access.test.ts`).
4. The migration must not reactivate an Admin's revoked Management grant, and must not grant to deleted Users (P3, migration SQL `NOT EXISTS` on any Management grant row, `isDeleted = false`).
5. Users who held the retired Conversations grant keep Tickets access, shown as Customer Support. Retirement touches only the Conversations Module's rows (P3, SQL `WHERE m.name = 'Conversations'`).

---

## Portal PR

### Task P1: Module display labels

**Files:**
- Modify: `lib/utils/ui-label.ts`, `lib/utils/ui-label.test.ts`
- Modify (use the label where a Module name is shown): `components/admin/module-access-matrix.tsx:76`, `components/admin/account-requests-view.tsx:294`, `components/portal/system-launch-cards.tsx:62`, `lib/admin/user-access.ts:59` (`moduleList`), and the equivalent Module list text in `lib/admin/user-provisioning.ts`, if it has one. Before finishing, run `git grep -n "module.name\|moduleName" -- components lib app` and label any other place that shows a name to a person.

**Interfaces:**
- Produces: `moduleLabel(systemName: string, moduleName: string): string` in `lib/utils/ui-label.ts`.

- [ ] **Step 1: Write failing tests** in `lib/utils/ui-label.test.ts`:
```ts
expect(moduleLabel("CRMS", "Dashboard")).toBe("Overview");
expect(moduleLabel("CRMS", "Tickets")).toBe("Customer Support");
expect(moduleLabel("CRMS", "Orders")).toBe("Orders");
expect(moduleLabel("HRMS", "Dashboard")).toBe("Dashboard");
expect(moduleLabel("IMS", "Dashboard")).toBe("Dashboard");
```
In the existing component browser tests (`module-access-matrix`, `system-launch-cards`), add a test that a CRMS `Dashboard` Module renders as "Overview" and a CRMS `Tickets` Module renders as "Customer Support".
- [ ] **Step 2:** Run `npx vitest run lib/utils/ui-label.test.ts`. Expected: FAIL, `moduleLabel` is not exported.
- [ ] **Step 3:** Implement `moduleLabel` with a `Record<string, Record<string, string>>` map keyed by System name, and apply it at each display site. Checkbox values stay as Module ids.
- [ ] **Step 4:** Run `npx vitest run lib/utils components/admin components/portal`. Expected: PASS.
- [ ] **Step 5:** Commit `Portal: show CREOMS Dashboard as Overview and Tickets as Customer Support`.

### Task P2: Management for every Manager-level Role and Admin

**Files:**
- Modify: `lib/admin/management-module.ts`
- Create: `lib/admin/management-module.test.ts`. Also update any test that asserts the old refusal text: `git grep -n "Manager or the CEO"`.

**Interfaces:**
- Produces: `MANAGEMENT_ROLES` (the Global Constraints list); `MANAGEMENT_REFUSAL = "The Management Module can only be given to a Manager-level Role or an Admin."`

- [ ] **Step 1: Failing test:** `managementRefused(role, true)` is `false` for every Role in the Global Constraints list, and `true` for `"Staff/Employee"`, `"Cashier"`, `"IMS Manager"` and `null`. `managementRefused("Staff/Employee", false)` is `false`.
- [ ] **Step 2:** Run it. Expected: FAIL for `General Manager`, `VP` and `Admin`.
- [ ] **Step 3:** Update `MANAGEMENT_ROLES` and `MANAGEMENT_REFUSAL`, and fix the doc comments that say "Manager or CEO" in `management-module*.ts`, `user-access.ts` and `user-provisioning.ts`.
- [ ] **Step 4:** Run `npx vitest run lib/admin`. Expected: PASS.
- [ ] **Step 5:** Commit `Portal: General Manager, VP and Admin may hold Management`.

### Task P3: Migration and seed

**Files:**
- Create: `prisma/migrations/20261129000000_creoms_modules_admin_management/migration.sql`
- Modify: `lib/seed-data.ts` (remove `"Conversations"` from CRMS `modules`), `prisma/seed.ts`, `prisma/seed.test.ts`

**Interfaces:** none new.

- [ ] **Step 1: Failing seed tests** in `prisma/seed.test.ts` (in-memory store):
  - The CRMS modules seeded do not include `Conversations`.
  - Admin (`SUPER_ADMIN_ROLE_NAME`) has a template **and** a grant for CRMS `Management`.
  - `VP` has a template for every CRMS Module, Management included.
  - `General Manager` has a template for `Management`.
  - `Staff/Employee` still has no `Management` or `Reports` template.
- [ ] **Step 2:** Run `npx vitest run prisma/seed.test.ts`. Expected: FAIL.
- [ ] **Step 3: Seed:** change the CRMS template role list to `["CEO", "VP", "CRMS Manager", ...staff]`. Delete the `grantable` filter, so the Super Admin gets every Module's template and grant. Delete the Management `continue` in `seedGeneralManager`. Drop the now-unused `managementModuleId`, and the `MANAGEMENT_MODULE` import if nothing else uses it.
- [ ] **Step 4: Migration SQL**, in one `BEGIN … COMMIT`, following the patterns of `20261122000000_retire_marketing_module` and `20261125000000_management_module`:
  1. Retire CRMS `Conversations`: set `retiredAt`, revoke its active grants, delete its templates.
  2. Add templates (`'creoms-admin-mgmt-default-' || md5(r.id || ':' || m.id)`) for CRMS `Management` × Roles `Admin`, `Super Admin`, `General Manager`, `VP`, `Vice President`; and for every unretired CRMS Module × `VP`, `Vice President`. `ON CONFLICT ("roleId","moduleId") DO NOTHING`.
  3. Grant CRMS `Management` to every User whose Role is `Admin` or `Super Admin` and who is not deleted (check the column name in `schema.prisma`), only `WHERE NOT EXISTS` any `AccessGrant` row (active or revoked) for that User and Module. `grantedBy` is the User's own id. `ON CONFLICT DO NOTHING`.
  4. Update the CRMS `System.description` and the seed to `'Customer profiles, orders, support tickets and conversations, and feedback.'` (Conversations is no longer a Module).
- [ ] **Step 5:** Run `npx vitest run prisma/seed.test.ts`. Expected: PASS. Run `npx prisma validate`. Expected: OK.
- [ ] **Step 6: Apply.** Read `docs` (deploy/ADR) for how the Portal applies migrations. If deploy runs `prisma migrate deploy`, apply nothing by hand. Otherwise run `npx prisma migrate deploy` with the repo's `.env` variables. Verify the result with a `SELECT` showing: Conversations is retired, every active Admin holds an active Management grant, and VP has the templates.
- [ ] **Step 7:** Commit `Portal: retire CREOMS Conversations Module, Management for Admins, VP defaults`.

### Task P4: Portal checks and PR

- [ ] Run `npx next typegen && npx tsc --noEmit && npm test`. Expected: all pass.
- [ ] Push and open the PR against `main` with the `mattpocock-skills:pr` skill. Link the spec. Stop for the owner's merge.

---

## CREOMS PR

### Task C1: Admin is a Manager

**Files:**
- Modify: `lib/portal/roles.ts`, `features/orders/cod-settings.ts`, `app/api/cod/amount/route.ts`, and every file `npx tsc --noEmit` flags after `"admin"` leaves `ShopRole`. From the current search, those are: `app/(app)/dashboard/ai-insights/page.tsx`, `app/(app)/dashboard/ai-insights/complaint-themes/page.tsx`, `app/(app)/conversations/page.tsx`, `lib/portal/staff.ts:121`, `features/dashboard/unusual-activity.ts:36`, `features/orders/payments-actions.tsx:134`, `features/order-assistant/data.ts:7`, `features/tickets/conversations.ts:27`, `features/tickets/ticket-rows.tsx:26,162`, `features/approvals/approvals-list.tsx:53,98`, `features/reports/fulfilment-report.ts:25`, `features/reports/ticket-report.ts:85`, `features/feedback/complaint-themes.ts:141`, `features/returns/return-actions.tsx:434`, `features/ai-insights/store.ts:18`.
- Test: the role tests (find them with `grep -rln "shopRole\|isAssignable" tests`), plus the tests that assert Admin is view-only (`grep -rlE "\"admin\"|'admin'|Admin view only|View only" tests`).
- Keep `lib/portal/dev-bypass.ts` `admin` as a dev user. It now resolves to `manager`.

**Interfaces:**
- Produces: `type ShopRole = "staff" | "manager"`. `shopRole("Admin")` and `shopRole("Super Admin")` return `"manager"`. `OWNER_ROLES` is `["CEO", "VP", "Vice President", "Admin", "Super Admin"]`.

- [ ] **Step 1: Failing tests:**
```ts
expect(shopRole("Admin")).toBe("manager");
expect(shopRole("Super Admin")).toBe("manager");
expect(canManage({ role: "Admin" })).toBe(true);
expect(canWork({ role: "Admin" })).toBe(true);
expect(isAssignable("Admin")).toBe(false);
expect(isAssignable("Super Admin")).toBe(false);
expect(isAssignable("General Manager")).toBe(true);
```
Also:
- An Admin can approve in `tests/approval-actions.test.ts`, and the approval is recorded under the Admin's name.
- An Admin changes the COD amount; a `CREOMS Manager` also can; Staff is refused with `"Only a Manager or an Admin can change the Cash on Delivery amount."`.
- In `tests/management-access.test.ts`, an Admin **without** the Management Module is still refused Commerce Settings.
- [ ] **Step 2:** Run `npm test -- tests/<role test files>`. Expected: FAIL.
- [ ] **Step 3:** Change `roles.ts` and update its comments. Then run `npx tsc --noEmit` and remove each flagged `"admin"` branch:
  - A check of `manager || admin` becomes `manager`.
  - A view-only branch for Admin is deleted.
  - In `unusual-activity.ts`, Admin follows the Manager rule (cards for the Modules held).
  - `changeCodAmount` requires `shopRole(...) === "manager"` and uses the new refusal text.
  - Update the route comment "(Admin only)" to "(Manager or Admin)".
- [ ] **Step 4:** Update or remove the tests that asserted Admin view-only behaviour: "Admin view only: approving is for Managers.", "View only", and Admin with no Claim button. Each must now assert Manager behaviour for Admin.
- [ ] **Step 5:** Run `npx tsc --noEmit && npm test`. Expected: PASS.
- [ ] **Step 6:** Commit `Admin acts as a Manager in CREOMS`.

### Task C2: Rules and glossary

**Files:** `AGENTS.md`, `CLAUDE.md`, `CONTEXT.md`, `docs/superpowers/specs/2026-11-29-portal-modules-and-admin-as-manager-design.md` (commit it here).

- [ ] **Step 1: `AGENTS.md`:**
  - In "Roles and permissions", record the owner's 2026-11-29 decision: Admin has the same CREOMS access and permissions as a Manager, and keeps sole control of the Portal.
  - Admin is never assigned Tickets.
  - Management is open to Manager-level Roles and Admin.
  - Delete "Does not approve business decisions".
  - Change "Admin views AI results but never causes a model call" (in "For everyone" and the three exceptions' "Admin views, never causes a call") to say Admin acts as a Manager.
  - Note that the Figma notes showing Admin as "(view)" are out of date.
- [ ] **Step 2: `CLAUDE.md`:** update the Roles summary bullets to match.
- [ ] **Step 3: `CONTEXT.md`:**
  - **Role**: Admin is Manager-level in CREOMS.
  - **Module**: Dashboard is shown in the Portal as Overview, Tickets as Customer Support, and there is no Conversations Module.
  - Remove the "Admin and CEO only read" phrases.
- [ ] **Step 4:** Run `grep -nE "Admin \(view\)|Admin views|approves no business" AGENTS.md CLAUDE.md CONTEXT.md`. Expected: only the line that says the Figma notes are out of date.
- [ ] **Step 5:** Commit `Rules: Admin has a Manager's access in CREOMS`.

### Task C3: CREOMS checks and PR

- [ ] Run `npx next typegen && npx tsc --noEmit && npm test`. Expected: all pass.
- [ ] Push and open the PR with the `mattpocock-skills:pr` skill, linking the Portal PR. Stop for the owner's merge.
