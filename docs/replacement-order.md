# Replacement Order and the Refund window extension (#349)

> **Refund-only since 2026-12-06 (owner's decision).** There is no replacement: a Manager decides a Return as Reject or Refund (through Xendit), and a Customer who wants a new item places a new Order. Returns are asked for only on online-paid Orders after delivery; Cash on Delivery Returns are switched off on the storefront. `Replaced` Returns and Replacement Orders from before that date stay readable as history; the replacement rules below describe them only.

CREOMS never owns these rules; it asks the storefront (`returns` credential) and audits the result.

- **Replacement Order.** `markReturnReplaced` (a Manager approves; Staff "Request approval") first calls
  `POST /api/internal/returns/{id}/replacement-order`. The storefront creates a ₱0 Order linked by `replacement_for_order_id`
  and `replacement_for_return_id`, reserves its stock, quotes no Delivery fee, and emails the Customer once. The Return id
  is the idempotency key. A refusal (for example no stock) leaves the Return un-Replaced. Audit: `return.replacement_order_created`.
- **Not counted.** Total spent, order count, Stage, Buyers and Sales filter these Orders out with `notReplacement()`
  (`lib/replacement-order.ts`), read through `to_jsonb` so CREOMS works before the storefront adds the column.
- **Window extension.** `extendRefundWindow(orderId, reason)` is an approval action `return.extend-window` (amount 0).
  The storefront (`POST /api/internal/orders/{id}/refund-window/extend`) allows one extension of 24 hours on a delivered Order
  and stores `refund_window_extended_at` and the reason. Audit: `return.window_extended`.

Storefront columns CREOMS reads on `orders`: `replacement_for_order_id`, `replacement_for_return_id`, `refund_window_extended_at`.
CREOMS has no database migration of its own for this; the storefront owns them.

## Completed and the outcome on the Order

`features/returns/outcome.ts` derives the label, with no storefront status change: `refunded` is **Completed · Refunded**; `replaced` is
**Replacement in progress** until the Replacement Order (`replacement_for_return_id`) is `delivered` or `received`, then
**Completed · Replaced**; a cancelled Replacement Order shows **Replacement cancelled**. A Replaced Return with no Replacement
Order (from before they existed) counts as Completed. The Returns list, Order and Customer Profile tables and the Return detail
pill all use it; the tabs keep the storefront statuses.

`loadOrderReturnSummary` gives the Order detail a **Return outcome** card for viewers without the Returns Module (Returns
Staff see the Returns table), and on a Replacement Order a "Replacement for Order #N · RMA-n" line, linking the Return only
for Returns Staff. Tests: `tests/return-outcome.test.ts`, `tests/returns-on-orders.test.tsx`.
