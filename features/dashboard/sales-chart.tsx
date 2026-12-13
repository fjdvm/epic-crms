import { Skeleton } from "@/components/ui/skeleton";

import { salesHeadline, soFarNote, type Month } from "./sales-headline";
import { CHART, DASHBOARD_CARD } from "./chart-colors";

const CARD = `${DASHBOARD_CARD} gap-3`;
/** The plot grows with its card, so the chart fills the row it shares with Needs attention. */
const PLOT = "min-h-56 w-full flex-1";

const shortMonth = (label: string) =>
  new Date(`${label}-01T00:00:00Z`).toLocaleString("en-PH", {
    month: "short",
    timeZone: "UTC",
  });

/**
 * Six months of Sales as rounded columns on light gridlines. The month still running is lighter, so it never reads
 * as a fall. Each column carries its month and amount (the table view), and hovering one shows its amount on top.
 */
export function SalesChart({
  widget,
  format,
}: {
  widget: { ok: true; months: Month[] } | { ok: false };
  format: (centavos: number) => string;
}) {
  if (!widget.ok) {
    return (
      <section className={CARD}>
        <h2 className="text-[13px] font-medium text-[#71717a]">Sales by month</h2>
        <p className="text-sm text-[#71717a]">Couldn&apos;t load</p>
      </section>
    );
  }

  const { months } = widget;
  const tallest = Math.max(...months.map((m) => m.sales), 1);
  const note = soFarNote(months, format);

  return (
    <section className={CARD}>
      <div className="flex w-full items-start justify-between gap-3">
        <h2 className="text-base font-semibold text-[#18181b]">{salesHeadline(months)}</h2>
        <span className="flex shrink-0 items-center gap-3 text-xs text-[#71717a]" aria-hidden>
          <span className="flex items-center gap-1.5"><span className="size-2.5 rounded-[3px]" style={{ background: CHART.primary }} />Sales</span>
          <span className="flex items-center gap-1.5"><span className="size-2.5 rounded-[3px] opacity-40" style={{ background: CHART.primary }} />So far</span>
        </span>
      </div>
      <div className={`${PLOT} flex flex-col`}>
        <div className="relative flex-1">
          <div className="pointer-events-none absolute inset-0 flex flex-col justify-between" aria-hidden>
            {[0, 1, 2, 3].map((i) => <div key={i} className="border-t" style={{ borderColor: CHART.grid }} />)}
          </div>
          <ol
            className="absolute inset-0 grid border-b border-[#d4d4d8]"
            style={{ gridTemplateColumns: `repeat(${Math.max(months.length, 1)}, minmax(0, 1fr))` }}
          >
            {months.map((m) => (
              <li key={m.label} className="group relative flex min-w-0 flex-col items-center justify-end">
                <div
                  className={`relative w-3/5 rounded-t-[6px] rounded-b-[2px] transition-[filter] group-hover:brightness-110 ${m.soFar ? "opacity-40" : ""}`}
                  style={{ height: `${Math.max((m.sales / tallest) * 92, m.sales > 0 ? 2 : 0.5)}%`, maxWidth: 64, background: CHART.primary }}
                />
                <span
                  className="pointer-events-none absolute left-1/2 z-10 -translate-x-1/2 whitespace-nowrap rounded-md bg-[#18181b] px-2 py-1 text-[11px] font-medium text-white opacity-0 shadow-sm transition-opacity group-hover:opacity-100"
                  style={{ bottom: `calc(${Math.max((m.sales / tallest) * 92, 0.5)}% + 6px)` }}
                  aria-hidden
                >
                  {format(m.sales)}
                </span>
                <span className="absolute top-full mt-2 flex flex-col items-center">
                  <span className="text-xs text-[#71717a]">
                    {shortMonth(m.label)}
                    {m.soFar && <span className="ml-1 text-[11px] text-[#a1a1aa]">so far</span>}
                  </span>
                  <span className="whitespace-nowrap text-xs font-medium tabular-nums text-[#18181b]">{format(m.sales)}</span>
                </span>
              </li>
            ))}
          </ol>
        </div>
        <div className="h-11 shrink-0" aria-hidden />
      </div>
      {note && <p className="text-xs font-medium text-[#71717a]">{note}</p>}
    </section>
  );
}

/** The title is static chrome; only the plot is skeleton. */
export function SalesChartSkeleton() {
  return (
    <section role="status" aria-label="Loading Sales by month" className={CARD}>
      <h2 className="text-[13px] font-medium text-[#71717a]">Sales by month</h2>
      <Skeleton className={PLOT} />
    </section>
  );
}
