"use client";

import { TABLE_HEAD_ROW, TABLE_ROW } from "@/components/ui/table";
import { Link2, Pencil } from "lucide-react";
import { useMemo, useState } from "react";

import Link from "next/link";

import { EmptyState } from "@/components/shared/empty-state";
import { StatusTabs } from "@/components/shared/status-tabs";
import { PRIORITY, PRIORITY_SORT } from "@/components/shared/table-controls/sort-menu";
import { CLICKABLE_ROW, RowLink, rowButton } from "@/components/shared/row-link";
import { ProductThumbnail } from "@/components/product-thumbnail";
import { Button } from "@/components/ui/button";
import { Dialog, DialogClose, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { ProductEditDrawer } from "./product-edit-drawer";
import { PILL, Pill } from "@/features/tickets/pill";
import { cn } from "@/lib/utils";
import {
  StateSortHeader,
  stateAriaSort,
  NoMatches,
  TableToolbar,
  useTableState,
} from "@/components/shared/table-controls/use-table-state";
import type { ColumnDef } from "@/lib/table/sort-filter";

import { LOW_STOCK_BELOW, rowLabel, shopLabel, type HoldingOrder, type StockPage, type StockRow } from "./stock";

type Tab = "in-store" | "all" | "low" | "sold-out";

const GRID = "flex items-center gap-2 px-5";
const COLUMN = { product: "min-w-[340px] flex-1", price: "w-[110px] shrink-0 text-right", stock: "w-[120px] shrink-0 text-right", reserved: "w-[160px] shrink-0 text-right", shows: "w-[170px] shrink-0 pl-6", edit: "w-8 shrink-0" };

/** On the shop now: CREOMS gave it what the shop needs and the IMS still sells it. */
const inStore = (row: StockRow) => row.marker === null;
const isLow = (row: StockRow) => row.marker === null && typeof row.shows === "object";
const isSoldOut = (row: StockRow) => row.marker === null && row.shows === "Sold out";

function ShowsPill({ row }: { row: StockRow }) {
  if (row.marker) return <Pill className={PILL.grey}>{row.marker.kind === "discontinued" ? "Discontinued" : row.marker.kind === "removed" ? "Removed from store" : "Not on shop"}</Pill>;
  const tone = isSoldOut(row) ? PILL.red : isLow(row) ? PILL.amber : row.shows === "Unknown" ? PILL.grey : PILL.green;
  return <Pill className={tone}>{shopLabel(row.shows)}</Pill>;
}

const showsText = (row: StockRow) =>
  row.marker
    ? row.marker.kind === "discontinued" ? "Discontinued" : row.marker.kind === "removed" ? "Removed from store" : "Not on shop"
    : shopLabel(row.shows);

const STOCK_COLUMNS: ColumnDef<StockRow>[] = [
  { key: "product", label: "Products", sortValue: rowLabel, searchText: rowLabel },
  { key: "price", label: "Price", sortValue: (r) => r.price },
  { key: "stock", label: "Stocks", sortValue: (r) => r.available },
  { key: "reserved", label: "Reserved", sortValue: (r) => r.reserved },
  { key: "shows", label: "Shop shows", sortValue: showsText, filter: { label: "Shop shows", value: showsText } },
  { key: "size", label: "Size", filter: { label: "Size", value: (r) => r.size || null } },
];

/** Priority: sold out, then low, then the rest; fewest in stock first within each. Unknown stock goes last. */
const STOCK_SORTS: ColumnDef<StockRow>[] = [{
  key: PRIORITY,
  label: "Priority",
  sortValue: (r) => (isSoldOut(r) ? 0 : isLow(r) ? 1 : 2) * 1e13 + (r.available ?? 1e12),
}];

const quantity = (value: number | null) => (value === null ? "–" : value);
const sizes = (count: number) => `${count} ${count === 1 ? "size" : "sizes"}`;

const orderCount = (count: number) => `${count} ${count === 1 ? "Order" : "Orders"}`;

/** "12 reserved"; with Orders holding it, the figure opens the list of those Orders. */
function ReservedCell({ row, onOpen }: { row: StockRow; onOpen: (row: StockRow) => void }) {
  if (row.reserved === null) return <>–</>;
  const count = row.orders?.length ?? 0;
  if (row.orders === null || count === 0) return <>{row.reserved} reserved</>;
  return (
    <button type="button" onClick={(event) => { event.stopPropagation(); onOpen(row); }} aria-label={`${row.reserved} reserved: ${orderCount(count)} holding ${rowLabel(row)}`} className="font-medium text-[#5b2a86] underline-offset-2 hover:underline">
      {row.reserved} reserved
    </button>
  );
}

function HoldingOrders({ row, onClose }: { row: StockRow | null; onClose: () => void }) {
  const orders: HoldingOrder[] = row?.orders ?? [];
  return (
    <Dialog open={row !== null} onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="max-w-[32rem]">
        <DialogHeader>
          <DialogTitle>Orders holding {row ? rowLabel(row) : ""}</DialogTitle>
          <DialogDescription>{row?.reserved ?? 0} reserved across {orderCount(orders.length)}.</DialogDescription>
        </DialogHeader>
        <ul className="flex max-h-[60vh] flex-col overflow-y-auto">
          {orders.map((order) => (
            <li key={order.orderId} data-holding-order className={cn(CLICKABLE_ROW, TABLE_ROW, "flex items-center gap-3 last:border-b-0")}>
              <RowLink href={`/orders/${order.orderId}`} className="w-16 shrink-0 font-medium text-[#5b2a86] hover:underline">#{order.orderId}</RowLink>
              <span className="min-w-0 flex-1 truncate text-[#18181b]">{order.customer}</span>
              <span className="shrink-0 text-[#6e6680]">× {order.quantity}</span>
              <Pill className={order.status === "Placed" ? PILL.grey : order.status === "Awaiting payment" ? PILL.amber : PILL.green}>{order.status}</Pill>
            </li>
          ))}
        </ul>
        <DialogFooter>
          <DialogClose asChild>
            <Button type="button" variant="outline" className="h-auto rounded-lg px-4 py-[9px] leading-[normal] shadow-none">Close</Button>
          </DialogClose>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/** The product's image tile; a click zooms it. No image, or a broken one, shows the brand logo. */
function ProductImage({ row }: { row: StockRow }) {
  return (
    <div data-image-tile className="size-10 shrink-0 overflow-hidden rounded-lg border border-[#e6e1ee] bg-[#f5f2f9]">
      <ProductThumbnail src={row.image} alt={row.product} className="size-10" />
    </div>
  );
}

const peso = (value: number | null) => (value === null ? "–" : `₱${value.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`);

/** "Open IMS" goes straight to the IMS Finished Products page, where products and their stock are changed. */
export const IMS_FINISHED_PRODUCTS_URL = new URL("inventory/finished-products",
  (process.env.NEXT_PUBLIC_IMS_URL ?? "https://br-sims.vercel.app/").replace(/\/?$/, "/")).toString();

/** Shared by the page and its loading state, so the Open IMS button never pops in after load. */
export function StockHeader() {
  return (
    <div className="flex shrink-0 items-start gap-2">
      <div className="min-w-0 flex-1 space-y-1">
        <div className="flex items-center gap-2.5">
          <h1 className="text-2xl font-semibold leading-[normal] text-[#1f1a2e]">Products</h1>
          <Pill className="bg-[#e1f5ee] text-[#0f6e56]"><Link2 className="mr-1 inline size-3" aria-hidden />From IMS</Pill>
        </div>
        <p className="text-sm text-[#6e6680]">What the online shop can sell. Products and stock come live from the IMS. CREOMS sets the shop name, image and description, and Managers set the price; these stay in CREOMS. Reserved is what open Orders hold; Stocks is what is left after them.</p>
      </div>
      <a href={IMS_FINISHED_PRODUCTS_URL} target="_blank" rel="noreferrer" className="flex shrink-0 items-center gap-2 rounded-lg border border-[#e4e4e7] bg-white px-3.5 py-[9px] text-sm font-medium text-[#18181b]">
        <Link2 className="size-4" aria-hidden />
        Open IMS
      </a>
    </div>
  );
}

function Tile({ label, value, note, tone }: { label: string; value: string; note: string; tone?: string }) {
  return (
    <div className="flex min-w-0 flex-1 flex-col gap-1 rounded-xl border border-[#e6e1ee] bg-white px-[18px] py-4">
      <p className="text-[13px] font-medium text-[#6e6680]">{label}</p>
      <p className="text-2xl font-semibold text-[#1f1a2e]">{value}</p>
      <p className={cn("text-xs text-[#6e6680]", tone)}>{note}</p>
    </div>
  );
}

/** `canEdit` is false for the read-only Roles (Admin), who see no edit button; `canPrice` is for Manager-level Roles only. */
export function StockView({ page, canEdit = false, canPrice = false, initialQuery = "" }: { page: StockPage; canEdit?: boolean; canPrice?: boolean; /** The search the page opened with, e.g. from an Order line. */ initialQuery?: string }) {
  const [tab, setTab] = useState<Tab>("in-store");
  const [opened, setOpened] = useState<StockRow | null>(null);
  const [editingId, setEditingId] = useState<number | null>(null);
  const { summary } = page;
  const tabs: { id: Tab; label: string; count: number }[] = [
    { id: "in-store", label: "In store", count: page.rows.filter(inStore).length },
    { id: "all", label: "All sizes", count: page.rows.length },
    { id: "low", label: "Low stock", count: summary.low },
    { id: "sold-out", label: "Sold out", count: summary.soldOut },
  ];
  const inTab = useMemo(
    () => page.rows.filter((row) => (tab === "in-store" ? inStore(row) : tab === "low" ? isLow(row) : tab === "sold-out" ? isSoldOut(row) : true)),
    [page.rows, tab],
  );
  const table = useTableState(inTab, STOCK_COLUMNS, { initialQuery, sorts: STOCK_SORTS, initialSort: PRIORITY_SORT });
  const rows = table.rows;
  const heading = (key: string, className: string, align?: "right") => (
    <div role="columnheader" aria-sort={stateAriaSort(table, key)} className={className}>
      <StateSortHeader state={table} columnKey={key} align={align} />
    </div>
  );

  return (
    <div className="flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto">
      {!page.hasStock && (
        <p role="alert" className="rounded-[10px] bg-[#fdf1d8] p-3 text-sm text-[#8a5a00]">
          CREOMS has no stock copy yet, so quantities are not shown. They appear once CREOMS has read the IMS. The shop still refuses to sell what is not there.
        </p>
      )}
      <div className="flex flex-wrap gap-4">
        {page.hasStock ? (
          <>
            <Tile label="Sizes on sale" value={String(summary.sizes - summary.soldOut)} note={`${summary.soldOut} sold out`} />
            <Tile label="Reserved by open orders" value={`${summary.reserved} items`} note="Released if the order is cancelled" />
            <Tile label="Low stock" value={sizes(summary.low)} note={`Below ${LOW_STOCK_BELOW} left`} tone={summary.low > 0 ? "text-[#b45309]" : undefined} />
            <Tile label="Sold out" value={sizes(summary.soldOut)} note="Checkout blocks at 0" tone={summary.soldOut > 0 ? "text-[#b42318]" : undefined} />
          </>
        ) : (
          <>
            <Tile label="Sizes on sale" value="–" note="Unknown until CREOMS has read the IMS" />
            <Tile label="Reserved by open orders" value="–" note="Released if the order is cancelled" />
            <Tile label="Low stock" value="–" note={`Below ${LOW_STOCK_BELOW} left`} />
            <Tile label="Sold out" value="–" note="Checkout blocks at 0" />
          </>
        )}
      </div>
      <StatusTabs label="Stock filter" active={tab} onSelect={setTab} tabs={tabs.map(({ id, label, count }) => ({ key: id, label, count }))} />
      <div className="overflow-x-auto rounded-xl border border-[#e6e1ee] bg-white">
        <div className="min-w-[920px]">
          <div className="p-3">
            <TableToolbar state={table} label="Search and filter products" searchLabel="Search product" placeholder="Search product" />
          </div>
          <div role="row" className={cn(GRID, "justify-between", TABLE_HEAD_ROW)}>
            {heading("product", COLUMN.product)}
            {heading("price", COLUMN.price, "right")}
            {heading("stock", COLUMN.stock, "right")}
            {heading("reserved", COLUMN.reserved, "right")}
            {heading("shows", COLUMN.shows)}
            <div className={COLUMN.edit} />
          </div>
          {rows.length === 0 && (
            <div>
              {table.filtered ? (
                <NoMatches noun="sizes" onClear={table.clear} />
              ) : tab === "in-store" ? (
                <EmptyState bare title="Nothing is on the shop yet." description="Sizes show here once they are set to show on the shop." />
              ) : (
                <EmptyState bare title="No sizes here." description="Nothing in this tab right now. Try another tab." />
              )}
            </div>
          )}
          {rows.map((row) => {
            // The row opens the edit drawer for those who may edit, otherwise the Orders holding it, if any.
            const open = canEdit ? () => setEditingId(row.sizeId) : (row.orders?.length ?? 0) > 0 ? () => setOpened(row) : null;
            return (
            <div key={row.sizeId} data-stock-row {...(open ? rowButton(open, `Open ${rowLabel(row)}`) : {})}
              className={cn(GRID, "justify-between", TABLE_ROW, open && CLICKABLE_ROW, isSoldOut(row) && "bg-[#fff7f7]")}>
              <div className={cn(COLUMN.product, "flex items-center gap-3")}>
                <ProductImage row={row} />
                <div className="min-w-0 flex-1">
                  <p className="truncate font-medium">{rowLabel(row)}</p>
                  {row.product !== row.imsName && <p data-ims-name className="truncate text-xs font-normal text-[#6e6680]">IMS: {row.imsName}</p>}
                  {row.marker?.kind === "not-on-shop" && <p data-missing className="truncate text-xs font-normal text-[#6e6680]">Missing: {row.marker.missing.join(", ")}</p>}
                </div>
              </div>
              <div className={COLUMN.price}>{peso(row.price)}</div>
              <div className={COLUMN.stock}>{quantity(row.available)}</div>
              <div className={COLUMN.reserved}><ReservedCell row={row} onOpen={setOpened} /></div>
              <div className={COLUMN.shows}><ShowsPill row={row} /></div>
              <div className={COLUMN.edit}>
                {canEdit && (
                  <button
                    type="button" onClick={() => setEditingId(row.sizeId)} aria-label={`Edit ${rowLabel(row)}`}
                    className="flex size-8 items-center justify-center rounded-lg text-[#6e6680] hover:bg-[#f5f2f9] hover:text-[#5b2a86]"
                  >
                    <Pencil className="size-4" aria-hidden />
                  </button>
                )}
              </div>
            </div>
            );
          })}
        </div>
      </div>
      <HoldingOrders row={opened} onClose={() => setOpened(null)} />
      <ProductEditDrawer row={page.rows.find((row) => row.sizeId === editingId) ?? null} canPrice={canPrice} onClose={() => setEditingId(null)} />
    </div>
  );
}

/** Same chrome as the loaded page, so it reaches the browser before the data does. */
export function StockSkeleton() {
  return (
    <div role="status" aria-label="Loading Stock" className="flex flex-col gap-4">
      <div className="flex gap-4">{[0, 1, 2, 3].map((i) => <div key={i} data-skeleton-tile className="h-[92px] flex-1 animate-pulse rounded-xl bg-[#efebf4]" />)}</div>
      <div className="h-8 w-72 animate-pulse rounded-lg bg-[#efebf4]" />
      <div className="rounded-xl border border-[#e6e1ee] bg-white">
        <div className="p-3"><div className="h-8 w-[260px] animate-pulse rounded-lg bg-[#efebf4]" /></div>
        {[0, 1, 2, 3, 4, 5, 6].map((i) => <div key={i} data-skeleton-row className={cn(TABLE_ROW, "px-5")}><div className="h-4 animate-pulse rounded bg-[#efebf4]" /></div>)}
      </div>
    </div>
  );
}
