# Unreachable Customer: no automatic refund; and a Delivered tab

Owner's decisions, 2026-12-07 (after #911/#912 the same day).

## Intent
- When the Customer is unreachable, the shop must not refund automatically. The money stays, the Customer decides, and a person handles it.
- Customers and Staff should not see an Order as "Completed" while the Customer can still return it.

## 1. Customer unreachable
"Unreachable" means a failed delivery whose reason is **Recipient unreachable**. That covers Lalamove's own report after pickup, and Staff picking that reason.

- **No cancellation is opened** when it is recorded. This replaces #911 decision 3 for this reason only. The Order stays `dispatched`, the payment stays, and the Order sits in the **Failed** tab on both apps. There is no redelivery.
- **Other reasons** (Customer not home, Wrong or incomplete address, Refused the item, Damaged in transit) keep #911's behaviour: the cancellation with refund is opened at once, waiting for a Manager.
- **Customer email and bell:**
  - The message: "The rider couldn't reach you at the delivery address, so your order is coming back to us. Your payment is safe and nothing has been refunded yet. Open your order to request a refund or raise a ticket."
  - The button is View Order (`/profile/orders?order=N`).
  - The Lalamove `delivery-failed` email and Staff's record email both use this wording.
- **Storefront My orders, failed card.** The bottom action row (the same layout as Request a refund / I received my order) shows:
  - **Request refund.** A confirm dialog shows the amount: total minus the Delivery fee, because unreachable is Customer-caused (`keptDeliveryFee`). It then opens the Order's cancellation after dispatch with `actorType: "customer"`, waiting for a Manager in Approvals.
    - It is not optimistic: it shows a spinner, because it starts a money decision.
    - There is one per Order (unique index). A replay returns the same request.
    - After the request is sent, the card shows "Refund requested · a manager is reviewing it". If a Manager declines, it shows the reason, and only Raise a ticket remains.
  - **Raise a ticket** goes to `/support/new?order=N`.
- **CREOMS:**
  - A "Customer unreachable" badge (amber pill) appears on the Order page header, the Orders list row, and the Delivery board's Failed card.
  - The failed-delivery page's next step reads "Waiting for the Customer: refund request or Ticket" until a cancellation exists. After that, it reads "Cancellation waiting for a Manager" as today.
  - A Manager can still cancel and refund it directly through the existing cancellation after dispatch, for example from a Ticket.
  - The existing Lalamove-failure Ticket and alerts are unchanged.

## 2. Delivered phase and tab (both apps)
- **New phase `delivered`** ("Delivered"). The status is `delivered` or `collected`, and the Return window is still open: completion time + 24 h, or 48 h when `refund_window_extended_at` is set.
- **Completed** is `received`, or `delivered`/`collected` once the window has closed.
- The phase is derived and never stored. It is computed at read time; there is no timer or polling.
- **Storefront My orders:**
  - A new chip **Delivered** sits between To receive and Completed. Ongoing includes Delivered.
  - The stepper's last stop shows done once delivered; the card badge says Delivered.
  - To rate is unchanged.
- **CREOMS:**
  - `ORDER_PHASES` gains Delivered (teal/green pill), with `PHASE_SQL` mirrored.
  - The Orders page gains a Delivered tab.
  - `PhaseInput` gains `completedAt` and `windowExtended`. When they are missing, delivered and collected read as Completed, as today, so the change stays backwards-safe.

## Non-goals
- No change to the refund engine, the fault rule, Lalamove handling or other failure reasons.
- No new DB columns: `next_step` is text, and the window columns already exist.

## Approaches considered
- **Customer's Request refund reuses the cancellation after dispatch (chosen).** Managers already approve and settle it, and it carries the fee rule and the IMS loss handling.
- **A new "refund request" table.** Rejected: it duplicates approvals and settlement.
- **Making every reason ticket-only.** Rejected by the owner: "keep it like this".
