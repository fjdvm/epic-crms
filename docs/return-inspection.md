# Returns inspection: restock, write-off and approvals (#348)

After Goods received, Staff inspect each **whole line item** of a Return: **sellable** (the storefront adds it back to IMS stock) or **damaged** (needs a write-off). No part quantities, no exchange for another size, no store credit; resolution stays refund or same-item replacement.

| Action | Who | Notes |
| --- | --- | --- |
| `inspectReturn(id, inspectionId, items)` | Staff, Manager | Return must be Goods received and not yet inspected; every item must be marked. Never optimistic: restocking is an outside effect. Audit `return.inspected`. |
| `writeOffReturn(id, options)` | Staff request, Manager approves (final at any amount) | Shared Request approval workflow (`write-off`). Audit `writeoff.requested` (workflow) and `writeoff.approved` on execution. |
| `markReturnRefunded` | as before | Refused until the items are inspected (when goods came back and the Return has items). Sends the Order's payment method so the refund goes back the way the Customer paid; proof upload still required. Audit `return.refund_approved`. |

Admin can read the inspection but not act.

## Storefront contract

`POST /api/internal/returns/<id>/inspection` (Returns credential), body `{ action: "inspect", inspectionId, items: [{ orderLineId, condition }] }` or `{ action: "write-off", inspectionId }`, plus `staffId`, `staffName`. The response echoes `id`, `inspectionId`, `action`. A repeated `inspectionId` is a no-op, so explicit recovery after a timeout is safe; CREOMS never retries on its own. The storefront owns IMS add-back and the Customer email, once per decision.

Companion columns on `order_return_items` (storefront migration `0068_return_inspection`, fjdvm/brenraphaels-ecommerce#368; not applied from this repo): `condition` (`sellable`|`damaged`), `inspected_at`, `inspected_by_id`, `inspected_by_name`, `inspection_id`, `restocked_at`, `written_off_at`. CREOMS reads them with the existing `SELECT` grant and tolerates their absence. No CREOMS schema change. Production migration needs the owner's approval for the exact command; live checks belong to a separate verification ticket.

## Lot codes and the IMS Stock Write-Off (#906, owner's decision 2026-12-06)

Each returned item carries the lot code the Customer read off its label (`order_return_items.lot_code`). Only the Customer enters it; the CREOMS Edit and `POST /api/internal/returns/{id}/lot-codes` were removed (owner's decision, 2026-12-08). Old `return.lot_code_changed` audit entries stay readable. `GET /api/internal/returns/{id}/lot-check` asks IMS whether each code exists in the shop Warehouse and holds that product; the page streams it in.

**Lot check (owner's decision, 2026-12-08).** After a Customer's refund request is saved, the storefront runs the same check in the background (`lib/returns/lot-auto-reject.ts`, scheduled with `after()`, so the Customer never waits for IMS). A `not-found` or `other-product` result on any item rejects the Return: `requested → declined` with history actor type `system` (`lot-check`, "Lot check"), a fixed reason naming each failing item and code, the Customer notice and email, and the audit `return.declined` from the process `lot-check`. `unavailable` or `missing` leaves it Pending Review for a Manager. The storefront allows the `system` actor only that one move, so a repeat run or an already-decided Return changes nothing. CREOMS shows it as "Rejected automatically by the Lot check" and "Lot check (automatic)" in History.

After a Manager's Xendit refund starts for goods that do not come back, CREOMS calls `POST /api/internal/returns/{id}/ims-write-off`. The storefront calls IMS `POST /api/shop/write-offs`, which puts the sold unit back into the lot and holds it in a Pending Approval Stock Write-Off; IMS then approves, rejects or removes it as usual. A damaged-items write-off after inspection does the same. The SWO number, or IMS's refusal, is saved on the item (`ims_write_off_state`, `_number`, `_error`). A refusal never undoes the refund: the Return shows it, and a Manager retries, or records the loss in IMS by hand. Audit: `writeoff.requested` (success or failure).
