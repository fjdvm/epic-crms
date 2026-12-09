"use client";

import Link from "next/link";
import { ChevronDown, ChevronRight } from "lucide-react";

import { RowLink } from "@/components/shared/row-link";
import { SortableHead } from "@/components/shared/table-controls/sortable-head";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Badge, type BadgeProps } from "@/components/ui/badge";

import { Field } from "./field";
import { StarRating } from "./star-rating";
import { formatDate, formatPesos } from "./format";
import { orderAnchor, type CustomerOrder } from "./orders";
import { orderLabel as label, paymentStatusOf } from "./rules";
import {
  NoMatches,
  TableToolbar,
  useTableState,
} from "@/components/shared/table-controls/use-table-state";
import type { ColumnDef } from "@/lib/table/sort-filter";
import { EmptyState } from "@/components/shared/empty-state";

const PAYMENT_VARIANTS: Record<ReturnType<typeof paymentStatusOf>, BadgeProps["variant"]> = {
  Paid: "success",
  Unpaid: "warning",
  Cancelled: "secondary",
};

function statusVariant(status: string): BadgeProps["variant"] {
  if (status === "delivered" || status === "received") return "success";
  if (status === "cancelled") return "secondary";

  return "info";
}


const itemsText = (o: CustomerOrder) => o.lines.map((l) => `${l.product} ×${l.quantity}`).join(", ");

/** Each column's share of the card, so the table spans it edge to edge; money and the last column sit right. */
const ORDER_COLUMNS: (ColumnDef<CustomerOrder> & { width: string; right?: boolean })[] = [
  { key: "order", label: "Order", width: "w-[10%]", sortValue: (o) => o.id, searchText: (o) => `#${o.id}` },
  { key: "date", label: "Date", width: "w-[13%]", sortValue: (o) => new Date(o.createdAt) },
  { key: "items", label: "Items", width: "w-[34%] min-w-[240px]", sortValue: (o) => o.lines.reduce((n, l) => n + l.quantity, 0), searchText: itemsText },
  { key: "total", label: "Total", width: "w-[13%] pr-6", right: true, sortValue: (o) => o.total },
  {
    key: "payment",
    label: "Payment",
    width: "w-[15%]",
    sortValue: (o) => paymentStatusOf(o.status),
    filter: { label: "Payment", value: (o) => paymentStatusOf(o.status) },
  },
  {
    key: "status",
    label: "Status",
    width: "w-[15%]",
    right: true,
    sortValue: (o) => label(o.status),
    filter: { label: "Status", value: (o) => label(o.status) },
  },
];

function OrderDetails({ order }: { order: CustomerOrder }) {
  const address = order.address;

  return (
    <div className="space-y-md rounded-lg bg-secondary p-md">
      <dl className="grid gap-sm sm:grid-cols-2">
        <Field label="Fulfillment">{label(order.fulfillmentMethod)}</Field>
        <Field label="Payment method">{label(order.paymentMethod)}</Field>
      </dl>

      <div className="overflow-x-auto">
<Table>
        <TableHeader>
          <TableRow>
            <TableHead className="static bg-transparent">Product</TableHead>
            <TableHead className="static bg-transparent">Size</TableHead>
            <TableHead align="right" className="static bg-transparent">Qty</TableHead>
            <TableHead align="right" className="static bg-transparent pr-0">Price</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {order.lines.map((l, i) => (
            <TableRow key={i}>
              <TableCell>{l.product}</TableCell>
              <TableCell>{l.size}</TableCell>
              <TableCell align="right">{l.quantity}</TableCell>
              <TableCell align="right" className="pr-0">{formatPesos(l.price)}</TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
      </div>

      <dl className="ml-auto w-full max-w-[20rem] space-y-1 text-sm">
        <div className="flex justify-between">
          <dt className="text-muted-foreground">Subtotal</dt>
          <dd>{formatPesos(order.subtotal)}</dd>
        </div>
        <div className="flex justify-between">
          <dt className="text-muted-foreground">Delivery fee</dt>
          <dd>{formatPesos(order.deliveryFee ?? 0)}</dd>
        </div>
        <div className="flex justify-between font-medium">
          <dt>Total</dt>
          <dd>{formatPesos(order.total)}</dd>
        </div>
      </dl>

      {address && (
        <p className="text-sm text-foreground">
          <span className="text-xs font-medium text-muted-foreground">Delivery address at checkout: </span>
          {address.label} — {address.street}, {address.barangay}, {address.city}, {address.province} {address.postalCode}, {address.country}
        </p>
      )}

      {order.feedback && (
        <div className="space-y-1">
          <p className="text-xs font-medium text-muted-foreground">Order feedback</p>
          <StarRating rating={order.feedback.rating} />
          {/* The Customer's words in a box of their own, as a comment. */}
          {order.feedback.comment && <p className="whitespace-pre-wrap break-words rounded-lg border border-[#e6e1ee] bg-[#faf9fc] px-3 py-2.5 text-sm text-foreground">{order.feedback.comment}</p>}
        </div>
      )}
    </div>
  );
}

export function OrdersTab({
  orders,
  expanded,
  onToggle,
  canOpenOrder = false,
}: {
  orders: CustomerOrder[];
  /** Order ids whose details are open. */
  expanded: ReadonlySet<number>;
  onToggle: (orderId: number) => void;
  /** Staff who hold the Orders, Payments or Fulfilment Module get a link to each Order's detail page. */
  canOpenOrder?: boolean;
}) {
  const table = useTableState(orders, ORDER_COLUMNS);

  return (
    <div className="space-y-[14px] rounded-xl border border-border bg-card p-5">
      <div className="flex items-center justify-between">
        <h2 className="text-base font-semibold text-foreground">Order history</h2>
        <p className="text-[13px] font-medium text-primary">Read-only here · managed in Sales</p>
      </div>

      {orders.length === 0 ? (
        <EmptyState bare title="This customer has no orders yet." />
      ) : (
        <>
        <TableToolbar state={table} label="Search and filter Order history" searchLabel="Search Order history" placeholder="Order no. or product" />
        {table.rows.length === 0 ? (
          <NoMatches noun="Orders" onClear={table.clear} />
        ) : (
        <div className="@container overflow-x-auto">
        <Table className="min-w-max whitespace-nowrap">
          <TableHeader>
            <TableRow>
              {ORDER_COLUMNS.map((c) => (
                <SortableHead key={c.key} state={table} columnKey={c.key} align={c.right ? "right" : "left"} className={c.width} />
              ))}
            </TableRow>
          </TableHeader>
          {table.rows.map((o) => {
            const open = expanded.has(o.id);

            return (
              <tbody key={o.id} id={orderAnchor(o.id)}>
                {/* The whole row opens the Order, or for someone without its page, shows its details here. */}
                <TableRow clickable>
                  <TableCell className="font-medium text-primary">
                    {canOpenOrder ? (
                      <RowLink href={`/orders/${o.id}`} className="inline-flex items-center gap-1">
                        #{o.id}
                      </RowLink>
                    ) : (
                      <button
                        type="button"
                        aria-expanded={open}
                        onClick={() => onToggle(o.id)}
                        className="inline-flex items-center gap-1 after:absolute after:inset-0 after:content-['']"
                      >
                        {open ? <ChevronDown className="size-3.5" /> : <ChevronRight className="size-3.5" />}#{o.id}
                      </button>
                    )}
                  </TableCell>
                  <TableCell>{formatDate(o.createdAt)}</TableCell>
                  <TableCell>{itemsText(o)}</TableCell>
                  <TableCell align="right" className="pr-6">{formatPesos(o.total)}</TableCell>
                  <TableCell>
                    <Badge variant={PAYMENT_VARIANTS[paymentStatusOf(o.status)]}>{paymentStatusOf(o.status)}</Badge>
                  </TableCell>
                  <TableCell align="right" className="pr-0">
                    <Badge variant={statusVariant(o.status)}>{label(o.status)}</Badge>
                  </TableCell>
                </TableRow>
                {open && !canOpenOrder && (
                  <tr>
                    <td colSpan={6} className="whitespace-normal border-b border-[#efebf4] pb-3 text-left">
                      {/* Zero intrinsic width, pinned to the scroll area's visible width: the details never widen
                          the table's columns and never scroll out of sight with them. */}
                      <div className="sticky left-0 w-[100cqw]">
                        <OrderDetails order={o} />
                      </div>
                    </td>
                  </tr>
                )}
              </tbody>
            );
          })}
        </Table>
        </div>
        )}
        </>
      )}
    </div>
  );
}
