# Order lifecycle: Orders, Payments and Fulfilment

The business process from checkout to delivery, with every Status email the Customer gets. The words are defined in
`CONTEXT.md` (Order status, Delivery fee, Payment proof, Payment account, Free delivery threshold, Reservation,
Fulfilment board, Courier details, Failed delivery, COD collection, Status email); this page only puts them in order.
Returns, refunds and Tickets start after delivery and are not covered here.

- The storefront owns the Order and sends every email. CREOMS asks the storefront to make each change and never
  sends an email itself; a failed email never undoes the change, CREOMS shows "Email not sent" and Staff can Resend.
- Online payment goes through Xendit (test keys in this project). A GCash, Maya or bank Order pays first: the checkout
  button says Pay, the fee, discount and total are fixed at checkout, and the Customer goes straight to Xendit's page with
  no Staff confirmation. Xendit's webhook marks the Order paid and the Customer is emailed a receipt. Cash on Delivery
  still says Place order and waits for Staff to confirm. The storefront holds the
  keys; CREOMS never takes money. The manual proof flow below is kept for Orders without Xendit.
- The Delivery fee is the live Lalamove quote the Customer saw at checkout for their pin, locked when Staff confirm.
  Without a quote, Staff quote it by hand. Staff can book Lalamove from the dispatch dialog.
- The Free delivery threshold, the payment window and the Approval limit are Commerce Settings under Management
  (Manager-level Roles, CEO and VP included), never values in code. Payment accounts are hidden from Commerce
  Settings since 2026-12-01: online Orders pay on Xendit's page from checkout.
- Screens name the Order phase, not the status (owner's decision, 2026-12-06; see Order phase in `CONTEXT.md`):
  **To pay** (unpaid online, or Cash on Delivery waiting for Staff to confirm) → **To ship** (To pack, then Packed) →
  **To receive** → **Completed**, with **Failed** and **Cancelled** beside them. The flow below keeps the stored statuses.

## Flow

```mermaid
flowchart TD
  A([Customer checks out<br/>items, address and map pin, GCash / Maya / Bank or COD<br/>live Lalamove fee · free delivery if over threshold]) -->|"COD: Place order"| P[Placed<br/>stock reserved]
  A -->|"GCash / Maya / Bank: Pay<br/>amounts fixed, no Staff step"| OP[Confirmed · waiting for payment<br/>stock reserved]
  OP -. "✉ Complete your payment" .-> C1
  OP -->|"straight to Xendit, or Pay now later"| XP
  OP -->|"unpaid by the deadline"| X2
  P -. "✉ Order received" .-> C1((Customer))
  P -->|"not confirmed in 48 h"| OD[Overdue on Dashboard<br/>Managers alerted, never auto-cancelled]
  P -->|"Staff reject, with reason"| X1[Cancelled<br/>stock released]
  X1 -. "✉ We couldn't accept your Order + reason" .-> C1
  P -->|"Staff confirm with the Lalamove quote<br/>(by hand if none) · ₱0 locked if free"| M{Payment method}
  M -->|COD| CF[Confirmed]
  CF -. "✉ Confirmed: pay the rider ₱X" .-> C1
  M -->|GCash / Maya / Bank| AP[Awaiting payment]
  AP -. "✉ Pay your Order: amount, deadline,<br/>every active account number + QR,<br/>write Order # in the transfer note" .-> C1
  AP -->|"Customer pays on Xendit (Pay now)"| XP[Xendit webhook]
  XP -->|"paid, right amount"| PD
  AP -->|"no Xendit: Customer pays outside the shop and uploads<br/>reference number + screenshot"| PV[Pending Verification<br/>deadline paused · Proof reader runs]
  AP -->|"no proof by the deadline"| X2[Cancelled · Expired<br/>stock released]
  X2 -. "✉ Payment window expired" .-> C1
  AP -->|"Customer cancels in To pay, with reason"| X3[Cancelled at once<br/>stock released]
  X3 -. "✉ Order cancelled + reason" .-> C1
  PV -->|"Staff reject proof, with reason"| AP
  PV -. "✉ Proof rejected: reason, new deadline" .-> C1
  PV -->|"3rd rejection"| MR[Manager payment review]
  MR -. "✉ Your payment is under Manager review" .-> C1
  PV -->|"Staff verify the real transfer, Mark paid<br/>reused reference: Manager approves anyway"| PD[Paid]
  MR -->|"Manager marks paid"| PD
  MR -->|"Manager cancels"| X1
  PD -. "✉ Payment verified (Xendit: itemised receipt)" .-> C1
  PD -->|"Staff pack"| PR[Preparing]
  CF -->|"Staff pack"| PR
  PR -. "✉ Preparing your Order" .-> C1
  PR -->|"Staff dispatch: Book Lalamove now,<br/>or Lalamove / Grab booked by hand"| DS[Out for delivery<br/>IMS deducts stock]
  DS -. "✉ Out for delivery + Track Your Order" .-> C1
  DS -->|"Lalamove: no rider (Expired, Rejected,<br/>Cancelled before pickup)<br/>bell + email to Fulfilment"| PR
  DS -->|"failed delivery, with reason<br/>(Lalamove or Staff)"| FD[Failed tab<br/>stays Out for delivery<br/>cancellation waits for a Manager]
  FD -. "✉ We couldn't deliver: cancelled and refunded once approved, order again" .-> C1
  FD -->|"Manager approves the cancellation<br/>(no redelivery)"| X4[Cancelled and refunded<br/>stock back only after inspection<br/>Customer's fault: Delivery fee kept]
  DS -->|"Staff mark delivered<br/>COD: record the cash collected"| DL[Delivered<br/>24 h Return window starts]
  DL -. "✉ Delivered (COD: payment collected)" .-> C1
  DL -->|"Customer marks received"| RC[Received<br/>Return window ends]
  PD -->|"Staff cancel, with reason"| X5[Cancelled<br/>refund handled by Staff]
  X5 -. "✉ Your Order was cancelled + reason, refund to follow" .-> C1
```

## Who does what

| Step | Customer | Staff | Manager (also General Manager, CEO, VP) |
|---|---|---|---|
| Place the Order | yes | never (except a Replacement Order) | |
| Confirm with a Delivery fee, or reject with a reason | | yes | yes |
| Cancel | at once in To pay; a request in To ship; never from To receive | see the Customer's request; Request approval for their own | decide the Customer's To ship request (emailed; refunds a paid Order); cancel after dispatch, with a plan for courier, money and stock |
| Upload payment proof | yes | | |
| Mark paid / Reject proof | | yes | yes |
| Reused reference, 3rd rejection | | Request approval | approves |
| Pack, dispatch, failed delivery, mark delivered | | yes | yes |
| Mark received | yes | | |
| Threshold, payment window | | | yes |

## Money

- Total = subtotal + Delivery fee. There is no online discount: the shop gives the Senior/PWD discount only to walk-in customers in the store.
- Free delivery is judged on the subtotal after discounts, saved on the Order at placement, and never changed by a
  later threshold change. Below the threshold Staff quote the fee by hand (₱0 is allowed).
- Money and Manager decisions are never optimistic: confirming with a fee, Mark paid, approve anyway and a
  cancellation after dispatch wait for the server with a spinner.

## Emails

| Event | Email | Kind recorded |
|---|---|---|
| Staff confirm, online payment | Pay your Order: amount, deadline, every active Payment account with its number and QR (inline image), write the Order number in the transfer note, Pay order / Cancel order | `online-delivery-confirmed` |
| Staff confirm, COD | Confirmed: pay the rider in cash | `delivery-confirmed` |
| Staff reject or cancel | We couldn't accept your Order (or Your Order was cancelled), the reason, not charged or refund to follow | `cancelled-by-shop` |
| Proof verified / rejected / 3rd rejection | Payment verified / Proof rejected with reason and new deadline / Manager review started | `payment-verified`, `payment-rejected`, `manager-review-started` |
| Payment window expired | Your Order was cancelled because the payment window expired | `payment-expired` |
| Preparing, dispatched, delivered | Preparing / Out for delivery / Delivered | `preparing`, `dispatched`, `completed` |
| Customer's cancel request received / declined | We received your request / Your request was declined, with the reason (epic-crms#914) | outbox email, not recorded on the Order |
| Customer cancels in To pay, or a request is approved | Your Order was cancelled: nothing charged or refund to follow, and you're welcome to order again | sent directly |
| Lalamove finds no rider at all (Expired) | Your delivery is delayed: the Order is still with the shop and a rider is booked again | `delivery-delayed` |
| Refund refused by Xendit | Your refund is delayed; the team is fixing it | `refund-failed` |
| Refund waiting for an account, 3 and 7 days | Reminder: tell us where to send your refund (it never expires); a Ticket opens at 14 days | `refund-account-reminder-3d`, `refund-account-reminder-7d` |
| Failed delivery (Lalamove or Staff) | We couldn't deliver your Order: it will be cancelled and refunded once a Manager approves, and you can order again (no redelivery, owner's decision, 2026-12-07) | `delivery-failed` (Lalamove), Staff's message (Staff) |

The Pay your Order email reads the active accounts when it is sent, so a retry or Resend shows the accounts as they
are then. QR codes travel inside the email, because their signed links expire. With no active account the email
shows the "contact the shop" notice; it never switches the Order to Cash on Delivery.
