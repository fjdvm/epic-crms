# Transactions read the shop's own log; Xendit only on "Sync with Xendit"

## Context
Every open of `/transactions` (and every period change) makes the storefront call Xendit's
transaction list and balance. Xendit answers `RATE_LIMIT_EXCEEDED` / `SERVER_ERROR` in bursts, and
the page loses the top-up, payout and balance figures (screenshot: "Xendit could not be reached").
#960 (`f5daaff`, on `main`) already falls back to `order_xendit_invoices` for paid Orders. The owner
wants the shop's own transaction log to be the page's only source, with Xendit used as a backup.

**Decision (owner, 2026-12-08):** opening the page never calls Xendit. A Manager-only
**Sync with Xendit** button gets Xendit's list and balance for the chosen period and saves into our
log anything it doesn't already have.

## Approaches considered
- **A: Saved copy in CREOMS's own `crms` schema (chosen).** CREOMS already has a write role for `crms`
  (`lib/crms-db.ts`). The button calls the existing storefront endpoint
  (`readXenditLedger`, `lib/storefront.ts:478`) and upserts the lines. No storefront change or deploy.
- B: A new table in the storefront DB, filled by a new storefront sync endpoint. This adds storefront work
  and a deploy, and the storefront itself never reads the data. Not used.
- C: One physical `transactions` table that also copies invoices, refunds and COD. That would duplicate the
  storefront records already kept, and they could drift apart. Not used. "Our log" means the shop records
  already kept, plus the saved Xendit copy.

## Design
**Our log = what the shop already records + a saved copy of Xendit's lines**
- Online payments: `public.order_xendit_invoices` (webhook), via `loadPaidInvoices` (`features/orders/online-payments.ts`).
- Refunds: `order_refunds`, via `loadRefundRows` (`features/orders/refunds.ts`).
- COD: `codCollections` plus the to-collect rows (unchanged).
- New `crms.xendit_transactions`: id (Xendit's) PK, type, status, amount_in_centavos, channel_code,
  channel_category, reference_id, created_at, synced_at, synced_by_name. An upsert on id updates the status
  (e.g. a pending refund that later succeeds).
- New `crms.xendit_balance`: one row with balance_in_centavos, test_mode, synced_at, synced_by_name.
- Migration SQL goes in `docs/db/` next to the existing `crms` schema files, with grants for `creoms_writer`.
  It is applied to production as the pre-approval allows.

**Page (`app/(app)/transactions/page.tsx`)**
- Remove `readXenditLedger(range)` from the page load. Read the saved lines for the period and the saved balance from `crms` instead.
- `buildLedger` (`features/orders/transactions-ledger.ts`) takes the saved lines in the shape `xendit` has
  today (`XenditTransaction[]`), so the matching to refunds and invoices and the de-duplication stay as they are.
- Cards: Balance shows the saved balance with "as of <PH time>, synced by <name>". Before any sync it shows
  "Not synced yet". Top up totals the saved lines.
- Change the yellow "Xendit could not be read" notice to: "Top-ups and payouts made outside CREOMS show after a
  Sync with Xendit. Last synced <time>." Show this only when the period has never been synced, or was last
  synced more than a day ago.

**Sync with Xendit button (Managers only; Staff don't see it)**
- A server action in `features/orders/` (next to `actions.ts`). It checks `shopRole === "manager"`, then
  calls `readXenditLedger(range)` for the page's period, then upserts into `crms` in one transaction, then refreshes
  the page. As built, the sync writes no audit entry. The audit-logs service refuses any action it doesn't list, a new
  action would need that service changed and deployed first, and a sync moves no money. Who synced, and when, is
  saved on the rows and shown on the Balance card.
- Not optimistic (an outside effect): show a spinner within 100 ms. If it fails, keep the saved data and
  say in plain words: "Xendit is busy (rate limit). Try again in a minute." or "Xendit could not be reached."
- Disable the button while a sync is running. Add no timers, so the no-polling rule holds.
- If Xendit reports `truncated`, the message says only the newest 500 lines were saved and suggests a shorter period.

**Detail page (`app/(app)/transactions/[id]/page.tsx`)**: opening a row still reads that one line live
from Xendit, since this happens on a click and happens rarely. If that read fails, the page now shows the
saved line from `crms.xendit_transactions` instead of an error.

**Docs**: update the page subtitle (`PAYMENTS_SUBTITLE`) and the Transactions part of `CONTEXT.md`.
Record the decision in AGENTS.md's Payments bullet. Save the short design to
`docs/superpowers/specs/2026-12-08-transactions-own-log-design.md`.

## Steps
1. Work in a new git worktree branched from `origin/main`, because the local checkout is behind #960. That leaves the
   uncommitted changes on `return-detail-organize` untouched.
2. Write the migration SQL and apply it (crms tables + grants). Add `features/orders/xendit-log.ts` with
   `loadSavedXendit(range)`, `loadSavedBalance()` and `saveXenditSync(ledger, staff)`.
3. Page reads the saved copy; drop the live read. Update the cards and the notice in `payment-queue.tsx`
   and `transactions-table.tsx`.
4. Sync button + server action + audit; Manager-only.
5. Detail page fallback to the saved line.
6. Tests (below), docs.

## Verification
- `tests/transactions-ledger.test.ts`: saved lines go through `buildLedger`; an upsert updates the status.
- A new `tests/xendit-sync.test.ts` checks three things: Staff are refused, a Manager's sync saves the lines and
  the balance, and a failure keeps the old data and shows the reason.
- Page test: rendering `/transactions` never calls `readXenditLedger` (mock asserts 0 calls).
- `tests/no-polling.test.ts` still passes.
- Run `npx next typegen`, `npx tsc --noEmit` and `npm test`. Then open the page locally: it shows the saved
  data with no Xendit call, a Manager clicks Sync, and the lines and balance appear with "as of".
- Open the PR per AGENTS.md "Checks and PR completion".
