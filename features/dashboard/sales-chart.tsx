import { Skeleton } from "@/components/ui/skeleton";

import { salesHeadline, soFarNote, type Month } from "./sales-headline";
import { CHART, DASHBOARD_CARD } from "./chart-colors";

const CARD = `${DASHBOARD_CARD} items-start gap-3`;
const PLOT = "min-h-44 w-full flex-1";
/** Line and dots share this height, so the dots sit on the line. */
const PLOT_HEIGHT = "h-48";

const shortMonth = (label: string) =>
  new Date(`${label}-01T00:00:00Z`).toLocaleString("en-PH", {
    month: "short",
    timeZone: "UTC",
  });

/** The plot's height in viewBox units; x runs 0..100 so each month sits at the centre of its column. */
const H = 100;
const TOP = 0.82;

/**
 * Six months of Sales as one line with a soft area under it. The month still running is drawn dashed and its dot
 * open, so it never reads as a fall. Each column carries its month and amount (the table view), and hovering a
 * column lifts its value above the dot.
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
  const count = Math.max(months.length, 1);
  const points = months.map((m, i) => ({
    x: ((i + 0.5) / count) * 100,
    y: H - (m.sales / tallest) * H * TOP,
    month: m,
  }));
  const finished = points.filter((p) => !p.month.soFar);
  const running = points.find((p) => p.month.soFar);
  const path = (list: typeof points) => list.map((p, i) => `${i === 0 ? "M" : "L"}${p.x},${p.y}`).join(" ");
  const line = path(finished);
  const area = finished.length > 1
    ? `${line} L${finished.at(-1)!.x},${H} L${finished[0].x},${H} Z`
    : "";
  const tail = running && finished.length > 0 ? path([finished.at(-1)!, running]) : "";

  return (
    <section className={CARD}>
      <div className="flex w-full items-start justify-between gap-3">
        <h2 className="text-base font-semibold text-[#18181b]">{salesHeadline(months)}</h2>
        <span className="flex shrink-0 items-center gap-1.5 text-xs text-[#71717a]">
          <span className="size-2 rounded-full" style={{ background: CHART.primary }} aria-hidden />
          Sales
        </span>
      </div>
      <div className="relative w-full">
        <svg
          aria-hidden
          viewBox={`0 0 100 ${H}`}
          preserveAspectRatio="none"
          className={`pointer-events-none absolute inset-x-0 top-0 ${PLOT_HEIGHT} w-full overflow-visible`}
        >
          <defs>
            <linearGradient id="sales-area" x1="0" x2="0" y1="0" y2="1">
              <stop offset="0%" stopColor={CHART.primary} stopOpacity="0.22" />
              <stop offset="100%" stopColor={CHART.primary} stopOpacity="0" />
            </linearGradient>
          </defs>
          {[0.25, 0.5, 0.75, 1].map((f) => (
            <line key={f} x1="0" x2="100" y1={H * f} y2={H * f} stroke={CHART.grid} strokeWidth="1" vectorEffect="non-scaling-stroke" />
          ))}
          {area && <path d={area} fill="url(#sales-area)" />}
          {line && <path d={line} fill="none" stroke={CHART.primary} strokeWidth="2" strokeLinejoin="round" vectorEffect="non-scaling-stroke" />}
          {tail && (
            <path d={tail} fill="none" stroke={CHART.primary} strokeWidth="2" strokeDasharray="4 4" vectorEffect="non-scaling-stroke" />
          )}
        </svg>
        <ol className="relative grid" style={{ gridTemplateColumns: `repeat(${count}, minmax(0, 1fr))` }}>
          {points.map(({ month: m, y }) => (
            <li key={m.label} className="group relative flex min-w-0 flex-col items-center justify-end">
              <div className={`relative w-full ${PLOT_HEIGHT}`}>
                <span
                  className="absolute left-1/2 size-2.5 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 bg-white transition-transform group-hover:scale-125"
                  style={{
                    top: `${y}%`,
                    borderColor: CHART.primary,
                    background: m.soFar ? "#ffffff" : CHART.primary,
                    boxShadow: "0 0 0 2px #ffffff",
                  }}
                  aria-hidden
                />
                <span
                  className="pointer-events-none absolute left-1/2 -translate-x-1/2 -translate-y-[calc(100%+10px)] whitespace-nowrap rounded-md bg-[#18181b] px-2 py-1 text-[11px] font-medium text-white opacity-0 shadow-sm transition-opacity group-hover:opacity-100"
                  style={{ top: `${y}%` }}
                  aria-hidden
                >
                  {format(m.sales)}
                </span>
              </div>
              <span className="mt-2 text-xs text-[#71717a]">
                {shortMonth(m.label)}
                {m.soFar && <span className="ml-1 text-[11px] text-[#a1a1aa]">so far</span>}
              </span>
              <span className="text-xs font-medium tabular-nums text-[#18181b]">{format(m.sales)}</span>
            </li>
          ))}
        </ol>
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
