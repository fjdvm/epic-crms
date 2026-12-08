# Exports

All exported documents use `lib/export/pdf-template.ts`.

The layout follows the Bren Raphael's Sales Report (the POS export): logo in a rounded box, "Bren Raphael's" in serif with "UBE JAM & HALAYA" under it, the title and subtitle lines on the right, a purple rule, then the body. The header is on the first page only; every page has the footer "Bren Raphael's · {title} · For internal use · Generated {Philippine time}" and "Page n of m".

- `createBrandedPdf({ title, subtitle?, now, numbered? })` returns `{ doc, width, room, line, meta, kpis, section, heading, table, pair, finish }`. `subtitle` may be several lines. Draw the body, then `await finish()` for the bytes.
  - `meta([{ label, value }])`: the grey card of labels and values (Period, Compared with, Prepared by, Generated).
  - `kpis([{ label, value, change?, note? }])`: up to four figure cards per row, with the change against the previous period in green or red.
  - `section(title, description?)`: a numbered section title ("1. Sales summary") with a muted description; `numbered: false` turns the numbers off. `heading(text)` is a section without a description.
  - `table(head, rows, { widths, right })`: a bordered table with a grey uppercase header, repeated on each page it continues to. A row is plain cells or `{ cells, style: "total" | "group", tones }`; tones are `up`, `down`, `warn` or `muted`.
  - `pair(left, right)`: two titled tables side by side, stacked when they would not fit on one page.
- `pesos(centavos)`, `change(current, previous, format?)` and `percentChange(current, previous)` format figures the Sales Report way ("₱45,678.00", "+₱39,483.00", "▲ 637.3%", "—" when there is nothing to compare).
- `pdfResponse(buffer, filename, { inline })` sets the PDF headers (`inline` opens in the viewer, otherwise it downloads; always `private, no-store`).
- `BRAND` holds the colours; the logo is `public/images/brand/logo-ube-jam-halaya.jpeg` and the fonts are DejaVu Sans, DejaVu Sans Bold and DejaVu Serif Bold in `lib/export/assets/` (they carry the ₱ sign).

Every page carries "***This is a system generated report***" (literal asterisks), centered in italic at 10 pt, above the footer (`SYSTEM_GENERATED`).

Current exports: the printable reports in **Settings › Reports** (owner's request, 2026-12-08), and the Order packing slip (`features/orders/packing-slip-pdf.ts`, `/api/orders/[id]/packing-slip`). The reports are one route, `/api/reports/[report]?from=YYYY-MM-DD&to=YYYY-MM-DD` (both dates included, Philippine time, up to 366 days), listed in `features/reports/catalog.ts`: Summary & AI insights in one PDF, Customers, Orders, Products, Transactions, Delivery, Refund requests, Tickets & Conversations in one PDF, and Approvals. They are for Manager-level Roles holding Management (Staff have no Reports), and each needs its own Module. The Summary reuses the Dashboard's loader and draws AI insights from the latest stored run (7 or 30 days, whichever is closer, since insights are not made for any dates); Transactions reuses `loadTransactions` with the exact dates, so it never reads Xendit itself; the rest are in `features/reports/module-reports.ts`. Only the Summary records an Audit Event (`dashboard.pdf_exported`, the dates as its choice); the others need new actions in the audit-logs service first. The Summary, AI insights and Transactions pages no longer have Export buttons.
