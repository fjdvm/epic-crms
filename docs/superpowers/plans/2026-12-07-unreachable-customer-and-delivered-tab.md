# Unreachable Customer and Delivered tab Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A "Recipient unreachable" failed delivery keeps the payment, opens no cancellation, and lets the Customer choose Request refund or Raise a ticket. Delivered Orders show under a new Delivered phase until "I received my order" or until the Return window closes.

**Architecture:** There are two repos.
- **Storefront** (`../ecommerce-failed-delivery`, branch `failed-delivery-ticket`) owns:
  - recording failures
  - the Customer emails
  - the new Customer server action that opens the existing cancellation after dispatch
  - the storefront's `orderPhaseOf`
- **CREOMS** (`../creoms-failed-delivery`, same branch) mirrors the phase rules (`phaseOf`, `PHASE_SQL`), adds the badge, and changes the next-step copy.
- The phase stays derived at read time and is never stored.

**Tech Stack:** Next.js (read `node_modules/next/dist/docs` before writing route or action code), Drizzle (storefront), postgres.js `sql` (CREOMS), Vitest + Testing Library.

**Spec:** `docs/superpowers/specs/2026-12-07-unreachable-customer-and-delivered-tab-design.md`

## Global Constraints
- Unreachable reason string: `"Recipient unreachable"`. Storefront: `LALAMOVE_FAILED_REASON`. CREOMS: `LALAMOVE_FAILED_REASON` in `features/orders/failed-delivery.ts`.
- Badge text: `Customer unreachable`.
- Return window: 24 h from `coalesce(delivered_at, collected_at)`, or 48 h when `refund_window_extended_at is not null`. This is the same rule as `lib/returns/return-window.ts`.
- New phase key `delivered`, label `Delivered`. It sits between `to-receive` and `completed` in every list.
- Customer button labels: `Request refund`, `Raise a ticket`. The ticket link is `/support/new?order=<id>`.
- Request refund is a money step. It is never optimistic and shows a spinner within 100 ms.
- No polling, no new DB columns, no migrations.
- Run every command in its repo's worktree. Storefront first.

## Review Focus
- **Lalamove webhook replay after the Customer already requested a refund:** the webhook must not open a second cancellation or overwrite the Customer's. It is covered by the unique index; a test is in Task 2.
- **Customer clicks Request refund twice, or on two tabs:** this must return the same request, not an error page. Test in Task 3.
- **Request refund on an Order that is not theirs, or not failed-unreachable** (for example after a Manager cancelled it): refused with a plain message. Test in Task 3.
- **A delivered Order whose `delivered_at` is null** (legacy rows): it must read as Completed, never stuck in Delivered. Covered in Tasks 1 and 5.
- **The Order received by the Customer while the window is still open:** it is Completed at once. Covered in the shared fixture, Tasks 1 and 5.

---

### Task 1: Storefront phase `delivered`

**Files:**
- Modify: `lib/orders/order-view.ts`
- Modify: `__tests__/fixtures/order-phases.json`
- Modify: `components/features/orders/orders-browser.tsx` (pass the new inputs through)
- Modify: `app/(site)/(protected)/profile/orders/page.tsx` (only if it needs extra fields)
- Test: `__tests__/order-view.test.ts`

**Interfaces:**
- Produces:
  - `orderPhaseOf(order: Pick<OrderView,"status"|"paymentMethod"> & { deliveredAt?: Date|null; collectedAt?: Date|null; refundWindowExtendedAt?: Date|null }, failedOpen = false, now = Date.now()): OrderPhase`
  - `OrderPhase` gains `"delivered"`.
  - `ORDER_TABS` gains `{ id: "delivered", label: "Delivered" }` after To receive.
  - `ONGOING_PHASES` gains `"delivered"`.
  - `OrderView` gains the three date fields, which `Order` already has.

- [ ] Step 1. Add these fixture cases. Each case gets `completedAgoHours` (null means no time) and `extended`:
  - delivered, 2 h ago → `delivered`
  - delivered, 30 h ago → `completed`
  - delivered, 30 h ago, extended → `delivered`
  - collected, 2 h ago → `delivered`
  - received → `completed`
  - delivered with no time → `completed`
- [ ] Step 2. Extend the test to build `deliveredAt = now - completedAgoHours*3600e3` and assert. Run `npx vitest run __tests__/order-view.test.ts`. Expect FAIL.
- [ ] Step 3. Implement:
  - `delivered`/`collected` with a completion time inside the window gives `"delivered"`. Reuse `returnWindowMs` from `lib/returns/return-window.ts`.
  - Add `delivered` to `ORDER_PHASE_LABELS` and `phaseTone` (lavender) and `stageByPhase` (3, done like completed).
  - Fix every `Record<OrderPhase,…>` that tsc flags.
- [ ] Step 4. Run the test and `npx tsc --noEmit`. Expect PASS.
- [ ] Step 5. Commit: `My orders: Delivered until received or the Return window closes`.

### Task 2: Storefront, unreachable opens no cancellation, new wording

**Files:**
- Modify: `lib/orders/lalamove-failure.ts`
- Modify: `lib/orders/failed-deliveries.ts`
- Modify: `lib/orders/lalamove-booking.ts` (`recordLalamoveFailure`)
- Modify: `lib/email/delivery-emails.ts`
- Test: `__tests__/failed-deliveries.test.ts`, `__tests__/xendit-lalamove.test.ts` (or `lalamove-webhook-route.test.ts`, wherever the failure is tested)

**Interfaces:**
- Produces:
  - `isUnreachable(reason: string): boolean`, which is `reason === LALAMOVE_FAILED_REASON`.
  - `LALAMOVE_FAILED_MESSAGE` becomes: "The rider couldn't reach you at the delivery address, so your order is coming back to us. Your payment is safe and nothing has been refunded yet. Open your order to request a refund or raise a ticket."
  - `openFailedDeliveryCancellation`'s `actor.type` widens to `"staff" | "courier" | "customer"`.

- [ ] Step 1. Tests:
  - Staff record with reason `Recipient unreachable`: no `order_cancellations` row, and one email row whose payload body contains "nothing has been refunded".
  - Staff record with reason `Wrong or incomplete address`: one cancellation row, as today.
  - Lalamove unable-to-deliver: no cancellation, a failed_deliveries row, and the notification body equals the new message.
  - A replay records nothing new.
- [ ] Step 2. Run them. Expect FAIL.
- [ ] Step 3. Implement:
  - Skip `openFailedDeliveryCancellation` when `isUnreachable(reason)`, in both paths.
  - For unreachable, the Staff email payload gains `button: { label: "View Order", link: viewOrderUrl(orderId) }`. Use the helper `delivery-emails.ts` already uses.
  - `delivery-failed` email `extra` becomes `Request a refund or raise a ticket from your order. If you have questions, call us at ${STORE_PHONE}.`
- [ ] Step 4. Run the tests. Expect PASS.
- [ ] Step 5. Commit: `Recipient unreachable keeps the payment: no cancellation until the Customer asks`.

### Task 3: Storefront, Customer's Request refund action

**Files:**
- Create: `lib/orders/failed-delivery-refund.ts`
- Modify: `app/(site)/(protected)/profile/orders/actions.ts`
- Test: `__tests__/failed-delivery-refund.test.ts`

**Interfaces:**
- Produces:
  - `requestFailedDeliveryRefund(db, input: { orderId: number; customerId: string; customerName: string }): Promise<{ ok: true; replayed: boolean } | { ok: false; message: string }>`
  - Server action `requestRefundForFailedDelivery(orderId: number)`, which uses the signed-in customer, like `cancelOrder` does.

- [ ] Step 1. Tests:
  - Opens one cancellation with `actorType "customer"` and reason `failedDeliveryCancellationReason("Recipient unreachable")`. This keeps the fee via `keptDeliveryFee`.
  - A second call gives `{ ok: true, replayed: true }`.
  - Another customer's Order gives `{ ok:false, message:"Order not found." }`.
  - An Order that is not dispatched, or has no open unreachable attempt, gives `{ ok:false, message:"This order can't be refunded here. Raise a ticket and we'll help." }`.
  - It queues one audit event, `order.refund_requested`, via `queueAudit`.
- [ ] Step 2. Run. Expect FAIL.
- [ ] Step 3. Implement in one transaction, locking the Order row `for update`.
- [ ] Step 4. Run. Expect PASS.
- [ ] Step 5. Commit: `Customer can request a refund after an unreachable delivery`.

### Task 4: Storefront My orders, failed card buttons and Delivered chip

**Files:**
- Create: `components/features/orders/failed-delivery-choices.tsx`
- Modify: `components/features/orders/orders-browser.tsx`
- Modify: `app/(site)/(protected)/profile/orders/page.tsx`
- Modify: `lib/orders/open-failed-deliveries.ts`
- Test: `__tests__/orders-browser-failed.test.tsx`

**Interfaces:**
- Consumes: `requestRefundForFailedDelivery` from Task 3, and `CancellationStatus`.
- Produces:
  - `openFailedDeliveries` returns `Map<number, { message: string; reason: string }>`. Update every caller.
  - `OrderWithFeedback.failedDelivery` becomes `{ message: string; reason: string } | null`.
  - `<FailedDeliveryChoices orderId refundInCentavos cancellation />`

- [ ] Step 1. Tests, on a failed unreachable Order:
  - The `Request refund` and `Raise a ticket` buttons show. The latter links to `/support/new?order=5084`.
  - Confirming calls the action. The button shows "Requesting…" while it waits.
  - With `cancellation.status` `waiting-manager`, the card shows "Refund requested · a manager is reviewing it" and has no Request refund.
  - With `declined`, it shows the decline reason and only Raise a ticket.
  - A non-unreachable failed Order shows neither button.
  - The Delivered chip lists a delivered Order whose window is open.
- [ ] Step 2. Run. Expect FAIL.
- [ ] Step 3. Implement:
  - Use the row layout of `OrderReturn`/`OrderReceivedButton`: `pill-outline`, `size="pill-sm"`, right-aligned.
  - The dialog text reads: `We'll refund ₱X (your delivery fee of ₱Y is kept because the rider couldn't reach you). A manager reviews it first.` The amount is total minus `deliveryFeeInCentavos`.
- [ ] Step 4. Run the storefront's full `npm test` and `npx tsc --noEmit`. Expect PASS.
- [ ] Step 5. Commit, push, and open the storefront PR. Its body states: owner's decision 2026-12-07, it reverses #911 decision 3 for Recipient unreachable, and CREOMS PR follows.

### Task 5: CREOMS phase `delivered`

**Files:**
- Modify: `features/orders/order-phase.ts`
- Modify: `tests/fixtures/order-phases.json` (the same cases as Task 1)
- Modify: `tests/order-phases-shared.test.ts`
- Modify: `features/orders/orders.ts` and the loaders feeding `phaseOf`. Select `delivered_at`, `collected_at` and `refund_window_extended_at` where the Orders list and Order detail rows are built.
- Test: `tests/order-phase.test.ts`, `tests/order-phases-shared.test.ts`

**Interfaces:**
- Produces:
  - `PhaseInput` gains `completedAt?: string | Date | null; windowExtended?: boolean`.
  - `phaseOf(input, now = Date.now())`.
  - `ORDER_PHASES` gains `{ key: "delivered", label: "Delivered" }` after to-receive. `PHASE_PILLS.delivered = PILL.blue`, or teal if `PILL` has it.
  - `PHASE_SQL` gains `when o.status in ('delivered','collected') and coalesce(o.delivered_at,o.collected_at) + (case when o.refund_window_extended_at is not null then interval '48 hours' else interval '24 hours' end) > now() then 'delivered'`. It goes before the completed line, and `received` stays completed.

- [ ] Step 1. Copy the Task 1 fixture cases. Extend `tests/order-phase.test.ts`'s SQL-versus-`phaseOf` check to the delivered rows.
- [ ] Step 2. Run `npx vitest run tests/order-phase.test.ts tests/order-phases-shared.test.ts`. Expect FAIL.
- [ ] Step 3. Implement, and fix every `Record<OrderPhase,…>` that tsc flags. The Orders page tab appears through `ORDER_TABS`.
- [ ] Step 4. Run `npx next typegen && npx tsc --noEmit` and the two tests. Expect PASS.
- [ ] Step 5. Commit: `Orders: Delivered phase until received or the Return window closes`.

### Task 6: CREOMS "Customer unreachable" badge and next step

**Files:**
- Modify: `features/orders/failed-delivery.ts` (add `UNREACHABLE_BADGE = "Customer unreachable"` and `isUnreachable(reason)`)
- Modify: `features/orders/failed-delivery-view.tsx` (`NextStep`)
- Modify: `features/orders/order-detail.tsx`, `features/orders/order-table.tsx` (row), `features/orders/fulfilment-board.tsx`, plus the loaders that set `failedOpen` (also select the open attempt's reason as `failedReason`)
- Test: `tests/failed-delivery-view.test.tsx`, `tests/fulfilment-views.test.tsx`, plus the order-detail and order-table tests

**Interfaces:**
- Produces: the `failedReason?: string | null` order field, next to `failedOpen`.

- [ ] Step 1. Tests:
  - With an unreachable attempt and no cancellation, NextStep reads "Waiting for the Customer: refund request or Ticket".
  - With a cancellation `waiting-manager`, it reads "Cancellation waiting for a Manager", as today.
  - The badge "Customer unreachable" shows on the detail header, the list row and the board card when `failedReason` is unreachable and `failedOpen`.
  - The badge does not show for "Damaged in transit".
- [ ] Step 2. Run. Expect FAIL.
- [ ] Step 3. Implement. The badge uses `Pill` with `PILL.amber`.
- [ ] Step 4. Run the full `npx next typegen && npx tsc --noEmit && npm test`. Expect PASS.
- [ ] Step 5. Commit: `Customer unreachable badge; next step waits for the Customer`.

### Task 7: Docs and CREOMS PR

**Files:**
- Modify: `AGENTS.md` (Fulfilment "No redelivery" paragraph: add the unreachable exception, and the Delivered phase)
- Modify: `CONTEXT.md` (Order phases at :83, Failed delivery at :424, Failed delivery email at :155, a new **Customer unreachable** entry)
- Modify: storefront docs if any mention the phases (`grep -rn "To receive" docs`)

- [ ] Step 1. Write the docs.
- [ ] Step 2. Run `npx next typegen && npx tsc --noEmit && npm test`. Expect PASS.
- [ ] Step 3. Commit, push, and open the CREOMS PR. It links the storefront PR and says it merges after it. Leave both for owner merge, per AGENTS.md "Checks and PR completion" step 2.
- [ ] Step 4. Open a verification ticket for the live-production checks (AGENTS.md step 5).
