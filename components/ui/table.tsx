import * as React from "react"

import { CLICKABLE_ROW } from "@/components/shared/row-link"
import { cn } from "@/lib/utils"

/**
 * The one look for every table row in CREOMS (the Orders list): a sticky 12 px header on a hairline, 14 px rows
 * with 11 px of air above and below, a hairline between rows and a soft hover on rows that open something.
 * Every list uses these, either as real table elements below or, for the few lists laid out on a CSS grid, the
 * same class strings, so a row looks the same wherever it is.
 */
export const TABLE_LINE = "border-[#efebf4]"
/** A header row of a grid list. Above `ABOVE_ROW_LINK` (z-10) so pills and buttons in rows scroll under it. */
export const TABLE_HEAD_ROW = `sticky top-0 z-20 border-b ${TABLE_LINE} bg-white py-1.5 text-xs font-medium leading-[normal] text-[#6e6680]`
/** A body row of a grid list. */
export const TABLE_ROW = `border-b ${TABLE_LINE} py-[11px] text-sm leading-[normal] text-[#1f1a2e]`
/** A grid list's row that opens something: pair with a `RowLink` or `rowButton`. */
export const TABLE_CLICKABLE_ROW = CLICKABLE_ROW
/** A body cell of a real table. The hairline sits on the cells, so the sticky header keeps its own. */
export const TABLE_CELL = `overflow-hidden text-ellipsis border-b ${TABLE_LINE} py-[11px] pr-3 align-middle text-sm leading-[normal] text-[#1f1a2e] [tbody:last-child>tr:last-child>&]:border-b-0`
/** A header cell of a real table. */
export const TABLE_HEAD_CELL = `sticky top-0 z-20 overflow-hidden text-ellipsis border-b ${TABLE_LINE} bg-white py-1.5 pr-3 text-left align-middle text-xs font-medium leading-[normal] text-[#6e6680] whitespace-nowrap`

type Align = "left" | "right"
/** Money and counts end clear of the next column, so a right-aligned figure never runs into the text beside it. */
const ALIGN: Record<Align, string> = { left: "text-left", right: "text-right tabular-nums pr-8" }

/** A full-width table. Put it in a `TableCard` (or a panel with its own scroller and padding). */
const Table = React.forwardRef<HTMLTableElement, React.HTMLAttributes<HTMLTableElement>>(({ className, ...props }, ref) => (
  // Separate borders, so the sticky header carries its hairline while the rows scroll under it. One line per row,
  // so every row has the same height; a wide table scrolls sideways in its card.
  // Fixed layout: every column gets an equal share of the width (a cell that sets its own width, such as a checkbox
  // column, keeps it), and text too long for its column ends in an ellipsis instead of widening it.
  <table ref={ref} className={cn("w-full table-fixed border-separate border-spacing-0 whitespace-nowrap", className)} {...props} />
))
Table.displayName = "Table"

const TableHeader = React.forwardRef<HTMLTableSectionElement, React.HTMLAttributes<HTMLTableSectionElement>>((props, ref) => (
  <thead ref={ref} {...props} />
))
TableHeader.displayName = "TableHeader"

const TableBody = React.forwardRef<HTMLTableSectionElement, React.HTMLAttributes<HTMLTableSectionElement>>((props, ref) => (
  <tbody ref={ref} {...props} />
))
TableBody.displayName = "TableBody"

/** `clickable`: the row opens something (give it a `RowLink`, or spread `rowButton`). */
const TableRow = React.forwardRef<HTMLTableRowElement, React.HTMLAttributes<HTMLTableRowElement> & { clickable?: boolean }>(
  ({ className, clickable = false, ...props }, ref) => (
    <tr ref={ref} className={cn(clickable && CLICKABLE_ROW, className)} {...props} />
  ),
)
TableRow.displayName = "TableRow"

const TableHead = React.forwardRef<HTMLTableCellElement, React.ThHTMLAttributes<HTMLTableCellElement> & { align?: Align }>(
  ({ className, align = "left", ...props }, ref) => (
    <th ref={ref} className={cn(TABLE_HEAD_CELL, ALIGN[align], className)} {...props} />
  ),
)
TableHead.displayName = "TableHead"

/** `align="right"` for money and counts, which then line up digit for digit. */
const TableCell = React.forwardRef<HTMLTableCellElement, React.TdHTMLAttributes<HTMLTableCellElement> & { align?: Align }>(
  ({ className, align = "left", ...props }, ref) => (
    <td ref={ref} className={cn(TABLE_CELL, align === "right" && ALIGN.right, className)} {...props} />
  ),
)
TableCell.displayName = "TableCell"

/**
 * The white card a list sits in. It is the scroller, with no padding of its own, so the sticky header sits flush
 * at its top edge; the content inside carries the 20 px inset. `minWidth` keeps wide tables scrolling sideways.
 */
function TableCard({ children, className, minWidth = "min-w-[860px]", notice }: {
  children: React.ReactNode
  className?: string
  minWidth?: string
  /** Banners above the table (a source that could not be read), full width. */
  notice?: React.ReactNode
}) {
  return (
    <div className={cn("min-h-0 min-w-0 flex-1 overflow-auto rounded-xl border border-[#e6e1ee] bg-white", className)}>
      {notice}
      <div className={cn(minWidth, "px-5 pb-5 pt-3")}>{children}</div>
    </div>
  )
}

export { Table, TableHeader, TableBody, TableRow, TableHead, TableCell, TableCard }
