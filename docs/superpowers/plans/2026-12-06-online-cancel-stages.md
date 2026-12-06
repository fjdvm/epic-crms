# Online cancel stages: No rider, and keeping the delivery fee — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:**
- When no Lalamove rider takes a booking, the Order goes back to Preparing, and everyone holding Fulfilment gets a bell alert and an email.
- When a delivery fails because of the Customer, cancelling refunds the items but keeps the delivery fee.

**Architecture:**
- The storefront (SF) owns the Order and the refund:
  - its Lalamove webhook moves the Order back and stamps the booking;
  - its dispatched-cancellation settle works out the refund amount.
- CREOMS (CR) reads the stamp in its notification sync, which already runs on the storefront's signal, and alerts Fulfilment holders.
- CR shows the fee-kept amount in the Settle dialog.

**Tech Stack:** Next.js 16 and TypeScript in both repos. The SF uses Drizzle and Postgres. CR uses `postgres` (porsager) on the shared Neon database. Both use Vitest.

**Spec:** `/home/friedrich/.claude-account2/plans/sunny-foraging-puffin-of-5ffe9ab8-7dd3-4c34-b210-754f5b7f0afe.md`. The owner changed it after approving it:
- Part 1 (To pay) is **dropped**. CR `main` already shows unpaid online `confirmed` Orders as To pay (`phaseOf`, `features/orders/order-phase.ts`, #896), and so does the SF (`orderPhaseOf`).
- The No-rider email goes to **everyone holding Fulfilment**, not only Managers.
- No Portal change. Portal `main` already returns `email` in recipients (#347), and CR's `portalGateway().recipients()` already types it.

## Global Constraints
- **Where to branch:**
  - SF: work in a fresh worktree of `../brenraphaels-ecommerce` from `origin/main`, branch `no-rider-and-fee-kept`.
  - CR: work in a fresh worktree from `origin/main`, branch `online-cancel-stages`.
  - Both local checkouts hold unrelated uncommitted work. Never touch it.
- **Before every push**, in each repo: `npx next typegen && npx tsc --noEmit && npm test`.
- **Merge order:** SF first (it adds the column CR reads). CR reads the column defensively, so it is safe if deployed early.
- **No polling:** CR learns only through the SF's `scheduleStaffSignal("Order")`, which POSTs CR `/api/notifications/signal`, plus its existing (re)connect and user-action syncs.
- **Refunds and settling stay non-optimistic.** Spinner within 100 ms (AGENTS.md "Instant UI").
- **AI never acts.** This is a courier fact handled by code, not AI. Audit it under the actor `LALAMOVE`.
- **Customer-fault failed-delivery reasons, exact strings:** `"Customer not home"`, `"Wrong or incomplete address"`, `"Refused the item"`.
  - Every other reason (`"Damaged in transit"`, `"Refused to pay COD"`), and a dispatched cancel with no open failed delivery, refunds in full.
- **Copy, exact:**
  - Bell: `No rider took Order #{id}. It is back in To ship: book Lalamove again or use a manual courier.`
  - Email title: `Order #{id}: no Lalamove rider`
  - Email button: `Open the Delivery page` → `{CREOMS_APP_URL}/delivery/{id}`
  - Order-page notice: `Lalamove found no rider, so this Order is back in To ship. Book again or use a manual courier.`
  - Settle line: `Xendit refunds {refund} to the Customer's {method}. The delivery fee of {fee} is kept: {reason}.`

## Review Focus
1. **A rider cancels after picking up the goods.** Lalamove `CANCELED` arrives while the saved status is `PICKED_UP`. The Order must stay `dispatched`. Task 2 has a test.
2. **The webhook is replayed, or several arrive** (e.g. EXPIRED, then the same EXPIRED). The Order moves once, one audit entry, one bell row, one email per person. Tests in Tasks 2 and 4.
3. **A newer booking already exists.** Staff re-booked, then the old booking's EXPIRED arrives late. The Order must not move. Task 2 has a test (`blocksCourierDelivery` covers "not latest").
4. **The delivery fee is larger than what is left to refund** (an earlier partial item refund). The amount is floored at 0, and a 0 returns the earlier refund rather than issuing one. Task 3 has a test.
5. **A free-delivery Order** (`delivery_fee_in_centavos = 0`) that fails because of the Customer. Refund in full, and no "fee kept" line in the dialog. Tests in Tasks 3 and 5.

---

## Storefront (SF)

### Task 1: `no_rider_at` on Lalamove bookings

**Files:**
- Modify: `lib/db/schema.ts` (`orderLalamoveBookings`): add `noRiderAt: timestamp("no_rider_at", { withTimezone: true })`.
- Create: the next Drizzle migration via `npm run db:generate`. Expect `drizzle/0079_*.sql` containing only `ALTER TABLE "order_lalamove_bookings" ADD COLUMN "no_rider_at" timestamptz;`.

**Interfaces:**
- Produces: `public.order_lalamove_bookings.no_rider_at timestamptz null`.
  - Set once, when a booking ending without a rider moved its Order back to `preparing`.
  - CR reads it (Tasks 4 and 5).

- [ ] **Step 1:** Add the column, then run `npm run db:generate`. Check that the SQL is exactly the one ALTER above.
- [ ] **Step 2:** `npx tsc --noEmit`. Expected: passes.
- [ ] **Step 3:** Commit: `git commit -m "Lalamove bookings record when no rider moved the Order back"`.

### Task 2: No rider moves the Order back to Preparing

**Files:**
- Modify: `lib/orders/lalamove-booking.ts` (`applyLalamoveEvent`, `LalamoveEventOutcome`)
- Modify: `app/api/webhooks/lalamove/route.ts`
- Test: `__tests__/xendit-lalamove.test.ts`, extending its existing fake-client pattern

**Interfaces:**
- Consumes: `noRiderAt` from Task 1.
- Produces: `LalamoveEventOutcome` `updated` gains `released: boolean`, true only on the call that moved the Order.

**Rule.** It runs inside the existing transaction, after the rider-sync block and before the COMPLETED branch. The Order moves back when all of these hold:
- `ENDED.has(booking.status)`
- `saved.status !== "PICKED_UP"`
- `saved.noRiderAt === null`
- the locked Order is `dispatched` with courier `Lalamove`
- `!(await blocksCourierDelivery(transaction, order.id, lalamoveOrderId))`

When it does:
- Update the Order to `status: "preparing"` and null `courier`, `courierTrackingUrl`, `riderName`, `riderPlate` and `riderPhone`, guarded by `where status = 'dispatched'`.
- Set the booking's `noRiderAt: new Date()`.
- `queueAudit` with:
  - `action: "delivery.no_rider"`, `actor: LALAMOVE`, `target: orderTarget(order.id)`;
  - description `Lalamove found no rider for booking {id} ({status}); Order #{orderId} is back in Preparing.`;
  - `idempotency_key: \`lalamove:${id}:no-rider\``.
- No Customer notification or email (owner's spec).

**Route.** On `outcome.released`:
- `scheduleStaffSignal("Order")` (from `lib/notifications/staff-signal.ts`);
- publish the customer `order.updated` event, as the existing `riderChanged || delivered` branch does.

- [ ] **Step 1: Write the failing tests** in `__tests__/xendit-lalamove.test.ts`:
  - `"EXPIRED with no rider moves a dispatched Lalamove Order back to preparing"`: the Order is `preparing`; courier, tracking URL and rider fields are null; `no_rider_at` is set; the outcome has `released: true`; one `delivery.no_rider` audit row.
  - `"REJECTED and CANCELED before pickup do the same"`: a parameterised test over both statuses.
  - `"CANCELED after PICKED_UP leaves the Order dispatched"`: saved status is `PICKED_UP`; the Order stays `dispatched`; `released: false`.
  - `"a replayed EXPIRED moves the Order once"`: apply twice; the second call gives `released: false`; one audit row.
  - `"an EXPIRED on an older booking does not move the Order"`: a newer booking row exists; the Order stays `dispatched`.
  - `"an open failed delivery or waiting cancellation blocks the move"`.
- [ ] **Step 2:** `npx vitest run __tests__/xendit-lalamove.test.ts`. Expected: the new tests FAIL.
- [ ] **Step 3:** Implement the rule and the route change.
- [ ] **Step 4:** Run the same command. Expected: PASS.
- [ ] **Step 5:** Commit: `git commit -m "No Lalamove rider: the Order goes back to Preparing and CREOMS is signalled"`.

### Task 3: Settle keeps the delivery fee when the Customer caused the failure

**Files:**
- Modify: `lib/refunds/cancellation-refund.ts`
- Modify: `app/api/internal/orders/[id]/cancellation/route.ts` (settle branch)
- Test: `__tests__/cancellation-refund.test.ts`

**Interfaces:**
- Produces:
  - `export const CUSTOMER_FAULT_REASONS: readonly string[]`, using the exact strings from Global Constraints.
  - `export function keptDeliveryFee(input: { reason: string | null; deliveryFeeInCentavos: number | null }): number`. It returns the fee when the reason is a Customer-fault reason, otherwise 0. Null is treated as 0.
  - `refundCancelledOrder` input gains `keepDeliveryFeeInCentavos?: number`. When given, the computed full amount is reduced by it, then `<= 0` takes the existing "already refunded" path.
- Route, settle branch: read the Order's latest `failed_deliveries` row with `rebooked_at is null` (newest `created_at`). Pass `keepDeliveryFeeInCentavos: keptDeliveryFee({ reason: row?.reason ?? null, deliveryFeeInCentavos: order.deliveryFeeInCentavos })`, only when `source === "dispatched-cancellation"`.

- [ ] **Step 1: Write the failing tests:**
  - `keptDeliveryFee` returns the fee for each of the 3 reasons, and 0 for `"Damaged in transit"`, `"Refused to pay COD"`, null, and a fee of 0.
  - `refundCancelledOrder` with paid 50000 and `keepDeliveryFeeInCentavos: 12000` issues 38000.
  - With an earlier committed refund of 45000 and a fee of 12000, it issues nothing and returns the earlier refund (or null).
  - The route settle test: a "Customer not home" failed delivery refunds paid minus the fee; "Damaged in transit" refunds in full.
- [ ] **Step 2:** `npx vitest run __tests__/cancellation-refund.test.ts`. Expected: FAIL.
- [ ] **Step 3:** Implement.
- [ ] **Step 4:** Run again. Expected: PASS. Then run the full `npm test`.
- [ ] **Step 5:** Update the SF `CONTEXT.md` Failed delivery and Refund entries with the fee rule and the No-rider rule (owner's decision, 2026-12-06).
- [ ] **Step 6:** Commit: `git commit -m "Cancelling after a Customer-caused failed delivery keeps the delivery fee"`.
- [ ] **Step 7:** Run the checks, push, and open the SF PR. Apply the migration to production per AGENTS.md (pre-approved) and verify the column exists.

## CREOMS (CR)

### Task 4: No-rider bell alert and email to Fulfilment holders

**Files:**
- Create: `features/notifications/no-rider-events.ts`
- Create: `docs/db/crms-no-rider-notifications.sql`. Run it as `creoms_writer` and make it safe to rerun, following `docs/db/crms-return-notifications.sql`:
  - add `delivery-no-rider` to `notifications_kind_check`;
  - create `crms.seen_no_rider (booking_id text primary key, seen_at timestamptz not null default now())`;
  - create `crms.no_rider_sync_state` (a singleton, as `return_sync_state`).
  - Also mirror these in `docs/db/crms-schema.sql`.
- Modify: `features/notifications/notifications.ts`:
  - add `"delivery-no-rider"` to `NotificationKind`;
  - add `fulfilment: boolean` to `Viewer`;
  - add `or (kind = 'delivery-no-rider' and ${viewer.fulfilment})` to `visibleTo`;
  - set `fulfilment: false` in `NEW_CUSTOMER_VIEWER`.
- Modify: `features/notifications/load.ts` (`viewerFor`: `fulfilment: permittedPages.includes("/delivery")`, and include it in the non-null check).
- Modify: `features/notifications/portal-copies.ts` (`staffViewer`: `fulfilment: modules.includes(FULFILMENT_MODULE)`).
- Modify: `features/notifications/describe.ts`: add a `delivery-no-rider` case that returns the bell copy and `href: /delivery/${orderId}`.
- Modify: `features/notifications/sync.ts`: add a `noRider` feed to `SyncBatch` and `syncNotifications`.
- Test: `tests/no-rider-notifications.test.ts`, modelled on `tests/return-notifications.test.ts`.

**Interfaces:**
- Produces: `syncNoRiderEvents(writer: postgres.Sql, reader: postgres.Sql, email: (bookings: { bookingId: string; orderId: number }[]) => Promise<void>, schema?: string): Promise<SyncResult>`.
  - It reads `select id as booking_id, order_id from public.order_lalamove_bookings where no_rider_at is not null`.
    - First check `to_regclass` and the column, as `lalamoveBookingOf` in `features/orders/orders.ts` does. Return `{ baselined: false, created: 0 }` if they are missing.
  - It uses the advisory lock, the ledger and the baseline exactly as `syncReturnEvents` does. It inserts `kind = 'delivery-no-rider'` with `order_id` for fresh rows.
  - After the transaction commits, it calls `email(fresh)`.
- Produces: `emailNoRider(bookings)` in the same file, used as the production `email` argument in `sync.ts`:
  - It calls `portalGateway().recipients()` and keeps the people whose `modules` include `FULFILMENT_MODULE` and who have an `email`. Every role is included (owner's decision, 2026-12-06).
  - It calls `sendAppEmail` once per person per booking. The body is `Lalamove found no rider for Order #{id}, so it is back in To ship. Book Lalamove again or dispatch it with a manual courier.` Use the title and button from Global Constraints, with `idempotencyKey: \`no-rider:${bookingId}:${person.id}\``.
  - A failure for one person is logged with `console.error` and never throws, so the sync still succeeds.

- [ ] **Step 1: Write the failing tests:**
  - `"the first sync baselines existing no-rider bookings without alerting"`.
  - `"a new no-rider booking creates one delivery-no-rider notification and emails once"`. Sync twice: still 1 row, and the `email` spy was called once with `[{ bookingId, orderId }]`.
  - `"only Fulfilment holders see it"`: `visibleTo` with `fulfilment: true` sees the row; with `false` it does not.
  - `"emailNoRider emails every Fulfilment holder with an email, any role, and skips others"`: fake recipients are Staff with Fulfilment, a Manager with Fulfilment, Staff without Fulfilment, and Fulfilment with no email. Expect 2 calls with the exact title, button and idempotency key.
  - `"a missing column returns created 0"`.
  - Also extend `tests/portal-copies.test.ts` and `tests/header-notifications.test.tsx` for the new viewer field if their fixtures build a `Viewer`.
- [ ] **Step 2:** `npx vitest run tests/no-rider-notifications.test.ts`. Expected: FAIL.
- [ ] **Step 3:** Implement. Apply `docs/db/crms-no-rider-notifications.sql` to the dev database, then to production (pre-approved), and verify with `\d crms.seen_no_rider`.
- [ ] **Step 4:** Run the test again. Expected: PASS. Also run `npx vitest run tests/notifications.test.ts tests/portal-copies.test.ts tests/no-polling.test.ts`.
- [ ] **Step 5:** Commit: `git commit -m "No Lalamove rider: Fulfilment holders get a bell alert and an email"`.

### Task 5: Order-page notice, and the fee-kept amount in Settle

**Files:**
- Modify: `features/orders/orders.ts` (`LalamoveBookingView` gains `noRiderAt: string | null`; `lalamoveBookingOf` selects `no_rider_at`, defensively, as Task 4 does).
- Modify: `features/orders/order-detail.tsx`. When `order.status === "preparing"` and `order.lalamoveBooking?.noRiderAt`, render the notice copy as `<p role="note" aria-label="No rider">`. Use the amber note style already used by `CancellationNote` in `cancel-dispatched.tsx`.
- Create: `features/orders/delivery-fee-kept.ts`, holding `CUSTOMER_FAULT_REASONS` and `keptDeliveryFee`. These are the same names and rules as the SF's Task 3, and the comment points to the SF copy.
- Modify: `features/orders/cancellation-state.ts`. `CancellationState` gains `feeKept: { reason: string; amount: number } | null`, filled in `loadCancellationState` from:
  - the latest `public.failed_deliveries` row with `rebooked_at is null`;
  - `public.orders.delivery_fee_in_centavos`.
  - It is null when `keptDeliveryFee` returns 0.
- Modify: `features/orders/cancel-dispatched.tsx` (`Settle`):
  - When prepaid and `state.feeKept`, show the Settle line from Global Constraints with `refund = total − feeKept.amount`.
  - Base `successMessage` on that refund.
  - Otherwise keep today's line.
- Test: `tests/cancel-dispatched-view.test.tsx`, and the Order detail test that renders the Lalamove card (find it with `grep -l lalamoveBooking tests`).

- [ ] **Step 1: Write the failing tests:**
  - Settle with `feeKept: { reason: "Customer not home", amount: 12000 }` and total 50000 shows `Xendit refunds ₱380.00 … The delivery fee of ₱120.00 is kept: Customer not home.`
  - Settle with `feeKept: null` shows the full-refund line.
  - A Cash on Delivery Order still shows "no refund".
  - `keptDeliveryFee` unit cases, mirroring Task 3.
  - The Order detail of a `preparing` Order with `noRiderAt` shows the "No rider" note; without it, no note.
- [ ] **Step 2:** Run the touched test files. Expected: FAIL.
- [ ] **Step 3:** Implement.
- [ ] **Step 4:** Run them again. Expected: PASS.
- [ ] **Step 5:** Update the CR `CONTEXT.md` Failed delivery, Refund and Cancellation entries, `docs/order-lifecycle.md`, and AGENTS.md "Fulfilment" with the No-rider and fee-kept rules (owner's decision, 2026-12-06).
- [ ] **Step 6:** Commit: `git commit -m "Order page explains a no-rider return; Settle shows the delivery fee kept"`.
- [ ] **Step 7:** Run `npx next typegen && npx tsc --noEmit && npm test`, push, and open the CR PR, linking the SF PR. Per AGENTS.md: leave it for the owner to merge unless auto-merge and the `ci-gate` ruleset are verified. Open a separate verification ticket for the live checks below.

## Verification (live, tracked in its own ticket)
1. Book Lalamove (sandbox), then let the booking expire or replay an EXPIRED webhook to the SF route.
   - The Order shows To ship / Packed in CR, with the notice.
   - The bell and the email reach a Staff member and a Manager who hold Fulfilment.
   - Booking again works.
2. Record a failed delivery "Customer not home", request the cancel, approve it and settle.
   - The Transactions refund equals paid minus the delivery fee.
3. Repeat step 2 with "Damaged in transit": the refund is in full.
