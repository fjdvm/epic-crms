# Automatic refunds through Xendit, and returns that follow the shop's policy

## Context
- **Cancelled paid Orders get no refund.** Today, cancelling a paid Order before dispatch only emails the Customer "our team will contact you". After dispatch, a Manager transfers the money by hand and uploads a screenshot.
- **Returns are refunded by hand.** Refunds for returns are manual GCash, Maya or bank transfers.
- **Nothing calls Xendit's refund API**, so refunds never show up on Transactions. The Refunds tab lists refunded returns only.

The owner wants three things:
1. **A paid Order that gets cancelled is refunded automatically** through Xendit, and the refund is recorded in Transactions.
2. **Returns follow the shop's published policy.** The policy covers damaged, defective or spoiled items. The Customer must send photos and a video showing the batch code and expiry date, and QA checks the request. Damage caused by the courier (Lalamove, Grab or J&T) is not covered, but the shop helps the Customer raise it with the courier. An approved request is refunded or replaced.

Decisions made in this conversation (2026-11-30):
- **Staff cancelling a paid Order sees "Request approval".** When a Manager approves, the Order is cancelled and the refund is sent. This keeps the roles rule.
- **Every refund goes through Xendit:**
  - **GCash and Maya:** Xendit's Refund API, back to the original payment.
  - **Bank transfer:** Xendit Payouts to the Customer's bank account, since bank payments can't be refunded through the Refund API.
- **Approach A:** one refund record on the storefront for every refund.
- **Return policy changes as proposed:**
  - a "Spoiled" reason;
  - batch code and expiry date are required, and so are photos plus a video;
  - QA gets a checklist;
  - courier damage is declined, and a Support Ticket opens to help the Customer;
  - J&T is added as a manual courier.

My own calls (correct any):
- **Cash on Delivery returns** are refunded with a Xendit Payout to the Customer's GCash, Maya or bank account, so nothing stays manual.
- **Manual refund with proof stays only as a fallback** for when Xendit refuses a refund. A Manager picks it, and it uses the existing proof flow.
- **Refunds are not optimistic.** They move money, so the screen shows a spinner and waits for Xendit.

## Design

### 1. Storefront: one refund record (brenraphaels-ecommerce)
- **New table `order_refunds`** (Drizzle migration `0073_order_refunds.sql`):
  - `id`, `order_id`
  - `source`: `cancellation` | `dispatched-cancellation` | `return`
  - `source_id`: the cancellation or return id
  - `amount_in_centavos`
  - `rail`: `xendit-refund` | `xendit-payout` | `manual`
  - `status`: `waiting-destination` | `pending` | `succeeded` | `failed` | `manual-done`
  - `xendit_id`, `failure_reason`
  - `destination_method` and `destination_masked`; the full account number is never kept here
  - `approved_by_name`, `created_at`, `settled_at`
  - `proof_file_id` (manual only)
  - a unique index on (`source`, `source_id`), so a retry never sends money twice
- **Xendit client** (`lib/payments/xendit.ts`). Both calls send an `Idempotency-key` equal to the refund id.
  - `createRefund({ invoiceId, amount, reason, refundId })` calls `POST /refunds` with the `invoice_id`.
  - `createPayout({ channelCode, accountName, accountNumber, amount, refundId })` calls `POST /v2/payouts`. Channel codes are `PH_GCASH`, `PH_PAYMAYA` and the bank codes.
- **`lib/refunds/issue-refund.ts` picks how the money goes back:**
  - An online GCash or Maya Order uses a Xendit refund against its paid `order_xendit_invoices` row (`payment_channel`).
  - A bank-paid Order or a Cash on Delivery return uses a Xendit payout to the refund destination.
  - If there is no destination yet, the status is `waiting-destination`. The Customer gets an email with a link to the existing refund-destination form (`customer_refund_destinations`, already used by returns). Saving the form sends the payout.
- **Webhooks.** Extend `app/api/webhooks/xendit/route.ts` for the `refund.succeeded`/`refund.failed` and `payout.succeeded`/`payout.failed` events.
  - The existing `verifyCallbackToken` checks each call.
  - On success, the refund becomes `succeeded`, the Customer is emailed a refund receipt, and an Order history entry is written.
  - On failure, the refund becomes `failed` with Xendit's reason.
- **Internal API.** The routes, for CREOMS, are:
  - `POST /api/internal/refunds`: issue one, called after the Manager approves.
  - `POST /api/internal/refunds/{id}/retry`.
  - `POST /api/internal/refunds/{id}/manual`: the fallback, with proof.
  - `GET /api/internal/refunds?from&to`.
- **Read grant.** `creoms_readonly` is granted read access on `order_refunds`.
- **Old refund columns on `order_returns`.** Existing returns keep them for history. New returns write to `order_refunds` only. A one-off backfill copies existing refunded returns in as `manual-done`.

### 2. CREOMS: cancelling a paid Order
- **Paid Orders need a Manager.** In `features/orders/actions.ts` (`cancel` / `cancelOrder`), `rejectOrder` and `cancelOrderItems`, an Order already paid online needs a Manager:
  - **Staff** see **Request approval**. This is the new approval `order.cancel-paid` in `features/approvals/workflow.ts`.
  - **A Manager** sees **Cancel and refund ₱X**, which shows a spinner, not an optimistic update.
  - **On approval**, the Order status changes to cancelled, then `POST /api/internal/refunds`. Both happen in one storefront call, so a cancelled Order is never left without its refund.
  - **Unpaid and Cash on Delivery Orders** cancel as they do today.
- **Cancelling individual paid items** (`cancelOrderItems`) refunds only those items' amount.
- **Customer cancel requests** (`approveCancelRequest`) refund the same way when the Order was paid.
- **After dispatch** (`features/orders/cancellation-actions.ts`): `settleDispatchedCancellation` stops asking for a refund screenshot. It issues the refund through the same internal API. The screenshot stays only for the manual fallback.
- **Fix the misleading email.** The storefront's "our team will contact you about your refund" (`lib/email/order-rejected-email.ts`) becomes "₱X is on its way back to your GCash / Maya / bank account".

### 3. CREOMS: refunds for returns
- **`decideReturn` with a refund outcome** creates the `order_refunds` row once the goods are received and inspected, or straight away if no goods come back.
- **`markReturnRefunded` and the refund-proof path become the fallback only.** The status becomes `refunded` when the refund's webhook says it succeeded. The storefront sets it when it handles the webhook.

### 4. Transactions page
- **Refunds tab** (`features/orders/refunds.ts`, `loadRefunds`) reads `order_refunds` and lists every refund, whatever caused it. It shows the source, amount, how it was paid, the status, who approved it and the Xendit id. Failed refunds show **Retry** and **Refund manually** to Managers.
- **Ledger.** The Xendit `REFUND` and `PAYOUT` lines in `buildLedger` (`features/orders/transactions-ledger.ts`) are matched to their refund by `xendit_id`, so they link to the Order.
- **Updates live** through the existing WebSocket refund event, with no polling.

### 5. Returns that follow the policy
- **Storefront return form** (`lib/returns/return-input.ts`, `app/api/returns/route.ts`; migration adds the columns to `order_returns`):
  - a new reason, `spoiled`;
  - required `batch_code` (text) and `expiry_date` (date);
  - at least 1 photo and 1 video are required;
  - the help text says "Show the batch code and expiry date on the label";
  - the policy text is shown on the form.
- **CREOMS QA step** (`requestReturnDecision`):
  - Staff tick "Batch code visible and matches" and "Expiry date visible and matches".
  - Then they pick the cause: **product fault** (damaged, defective or spoiled; covered) or **courier damage after handover** (not covered).
  - These show in the Manager's `decideReturn` panel.
- **Courier damage:**
  - The Manager declines with the policy reason. The decline email quotes the policy and says the shop will help.
  - A Support Ticket opens automatically ("Courier damage — help raise with <courier>"). It carries the Order, the booking details (Lalamove order id, or the Grab or J&T reference) and the evidence.
  - Opening the Ticket is a person's decision, the Manager's decline, not an AI action.
- **J&T Express** is added to the manual courier list in Fulfilment, next to the Lalamove and Grab links.

### 6. Docs and rules
- **AGENTS.md**, Staff → Orders: cancelling a paid Order needs a Manager, and refunds go through Xendit.
- **CONTEXT.md:** add a **Refund** entry and update the Return, Cancellation and Transactions entries.
- **`docs/`:** update `dispatched-cancellations.md`, `return-decisions.md` and `refund-destination.md`.

## Delivery order (separate PRs and issues)
1. Storefront: `order_refunds`, the Xendit refund and payout calls, the webhooks, the internal API and the backfill.
2. CREOMS: cancelling a paid Order goes through approval and refunds, and dispatched cancellations use it.
3. CREOMS: return refunds use it, and the Transactions Refunds tab reads `order_refunds`.
4. Return policy: the storefront form, the CREOMS QA checklist, courier damage with a Ticket, and J&T.

A separate verification ticket covers what can only be checked live: the Xendit sandbox refund and payout webhooks, after the owner registers their callback URLs in Xendit's test dashboard.

## Owner steps
- **Xendit test dashboard:**
  - Register the Refund and Payout callback URLs.
  - Switch on Payouts for the test account.
- **Bank transfer refunds.** Confirm whether Xendit can refund a bank-transfer payment by itself. If it can, those Orders use the Refund API and the Customer needn't give an account.

## Verification
- **Unit tests:**
  - `issue-refund` picks the right way to pay (GCash or Maya refund, bank payout, waiting for a destination).
  - Idempotency: a second call returns the same refund.
  - The webhook moves the status, and a bad callback token is refused.
  - A Staff cancel of a paid Order yields Request approval; a Manager cancel issues a refund.
  - A Xendit refusal shows the reason, and Retry works.
  - The return form validation covers the batch code, expiry date and video.
  - Courier damage opens a Ticket on decline.
- **Existing checks stay green:** `tests/no-polling.test.ts` and `tests/live-updates.test.tsx`.
- **Before each push:** `npx next typegen`, `npx tsc --noEmit` and `npm test`, in both repos.
- **Manual run against the Xendit sandbox:**
  1. Pay a test Order with GCash, cancel it as Staff, and approve it as a Manager. The refund should succeed and show on Transactions.
  2. Repeat with a bank-paid Order and a test payout.
  3. Submit a return for a spoiled item with a batch code and expiry date, approve it as a refund, and check the refund.
  4. Submit a courier-damage return, decline it, and check that the Ticket opens.
