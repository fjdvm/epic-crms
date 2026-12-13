// Rendered only inside AreaSection, which is the client boundary.
import { useMemo, useState } from "react";

import { useClientPagination } from "@/components/shared/table-pagination";
import { OptionFilter, SearchBox, ClearFilters, ToolbarRow } from "@/components/shared/table-controls/table-toolbar";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import { ViewDropdown } from "@/components/shared/table-controls/view-dropdown";

import type { PeriodDays, ProductFigures } from "./insights";
import { PanelPager } from "./panel-pager";
import { formatMetric, METRIC_LABELS, METRICS, metricValue, MIN_RATINGS, productChange, productName, rankProducts, type Metric } from "./products";
import { RowBar } from "./row-bar";
import { EmptyState } from "@/components/shared/empty-state";
import { NoMatches } from "@/components/shared/table-controls/use-table-state";

/** How products are counted: the metric they are ranked by, and whether each size ranks on its own. Shared with Top areas. */
export interface ProductView { metric: Metric; bySize: boolean }

export const DEFAULT_PRODUCT_VIEW: ProductView = { metric: "units", bySize: false };

/** The Metrics a person may rank by; Rating needs the Feedback Module. */
export const metricsFor = (canSeeRatings: boolean) => METRICS.filter((m) => m !== "rating" || canSeeRatings);

/** Products per page in Top products. */
export const PAGE_SIZE = 8;

/** Fixed height shared by Top products and Top areas, so neither panel grows or shrinks the page. */
export const PANEL_HEIGHT = "h-[480px]";

function Toggle<T extends string>({ label, value, options, onChange }: {
  label: string; value: T; options: readonly { value: T; label: string }[]; onChange: (value: T) => void;
}) {
  return (
    <div className="flex flex-wrap items-center gap-1">
      <span aria-hidden className="mr-1 text-xs text-[#71717a]">{label}</span>
      <ToggleGroup type="single" variant="chip" size="xs" aria-label={label} value={value}
        onValueChange={(v) => v && onChange(v as T)} className="flex-wrap justify-start gap-1">
        {options.map((o) => (
          <ToggleGroupItem key={o.value} value={o.value}>{o.label}</ToggleGroupItem>
        ))}
      </ToggleGroup>
    </div>
  );
}

export function ProductViewControls({ view, onChange, canSeeRatings }: { view: ProductView; onChange: (view: ProductView) => void; canSeeRatings: boolean }) {
  return (
    <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
      <Toggle label="Rank by" value={view.metric} onChange={(metric) => onChange({ ...view, metric })}
        options={metricsFor(canSeeRatings).map((m) => ({ value: m, label: METRIC_LABELS[m] }))} />
      <Toggle label="Products" value={view.bySize ? "size" : "product"} onChange={(v) => onChange({ ...view, bySize: v === "size" })}
        options={[{ value: "product", label: "Product" }, { value: "size", label: "Product + size" }]} />
    </div>
  );
}

function Change({ row, metric }: { row: ProductFigures; metric: Metric }) {
  const change = productChange(row, metric);
  if (!change) return null;
  return <span className={change.up ? "text-xs font-medium text-[#15803d]" : "text-xs font-medium text-[#b91c1c]"}>{change.label}</span>;
}

/** A ranked list of products, used by Top products and by an area's favourites. */
export function ProductList({ rows, metric, limit, start = 0, rankOf }: {
  rows: ProductFigures[]; metric: Metric; limit?: number; start?: number;
  /** The row's place in the full ranking, when the list is searched, filtered or reversed. */
  rankOf?: (row: ProductFigures) => number;
}) {
  const top = Math.max(...rows.map((row) => metricValue(row, metric) ?? 0), 0);
  return (
    <ol className="flex flex-col" start={start + 1}>
      {rows.slice(start, limit === undefined ? undefined : start + limit).map((row, index) => (
        <li key={productName(row)} className="flex items-center justify-between gap-3 rounded-lg px-2 py-1.5 text-sm">
          <span className="w-5 text-xs text-[#a1a1aa]">{rankOf ? rankOf(row) : start + index + 1}</span>
          <span className="flex min-w-0 flex-1 flex-col gap-1">
            <span className="truncate text-[#18181b]">{productName(row)}</span>
            <RowBar share={top > 0 ? (metricValue(row, metric) ?? 0) / top : 0} />
          </span>
          <span className="tabular-nums font-medium text-[#18181b]">{formatMetric(row, metric)}</span>
          <span className="w-12 text-right"><Change row={row} metric={metric} /></span>
        </li>
      ))}
    </ol>
  );
}

/**
 * "Top products": every product sold in the period, ranked by units, sales value, Orders or Customer rating. From the
 * stored morning run; nothing is worked out on the server again and no model is asked.
 */
export function ProductRanking({ products, view, onView, canSeeRatings, days, hasData }: {
  products: ProductFigures[] | null; view: ProductView; onView: (view: ProductView) => void; canSeeRatings: boolean;
  /** Any orders in the period: even a few are ranked. */
  days: PeriodDays; hasData: boolean;
}) {
  const [query, setQuery] = useState("");
  const [size, setSize] = useState<string | undefined>(undefined);
  const [lowestFirst, setLowestFirst] = useState(false);
  const ranked = useMemo(
    () => (products && hasData ? rankProducts(products, { scope: "all", bySize: view.bySize, metric: view.metric }) : []),
    [products, hasData, view.bySize, view.metric],
  );
  const rank = useMemo(() => new Map(ranked.map((row, i) => [row, i + 1])), [ranked]);
  const sizes = useMemo(
    () => [...new Set(ranked.map((r) => r.size).filter((s): s is string => Boolean(s)))].sort().map((s) => ({ value: s, label: s })),
    [ranked],
  );
  // Searched, filtered and ordered in the browser; each row keeps its place in the full ranking.
  const shown = useMemo(() => {
    const needle = query.trim().toLowerCase();
    const kept = ranked.filter(
      (r) => (!needle || productName(r).toLowerCase().includes(needle)) && (!view.bySize || !size || r.size === size),
    );
    return lowestFirst ? kept.reverse() : kept;
  }, [ranked, query, size, lowestFirst, view.bySize]);
  const filtered = Boolean(query.trim()) || (view.bySize && Boolean(size));
  const pagination = useClientPagination(shown, PAGE_SIZE);
  const start = (pagination.page - 1) * PAGE_SIZE;
  // A new ranking, search, filter or order starts again from the first page.
  const changeView = (next: ProductView) => { pagination.setPage(1); onView(next); };
  const narrow = (change: () => void) => { pagination.setPage(1); change(); };
  const clear = () => narrow(() => { setQuery(""); setSize(undefined); });

  return (
    <section aria-label="Top products" className={`flex ${PANEL_HEIGHT} min-w-0 flex-col gap-3 overflow-hidden rounded-2xl border border-[#e4e4e7] bg-white px-5 py-4 leading-[normal]`}>
      <div className="flex shrink-0 flex-wrap items-center gap-2">
        <h2 className="min-w-0 flex-1 text-[15px] font-semibold text-[#18181b]">Top products</h2>
        <span className="rounded-full bg-[#f4f4f5] px-2.5 py-1 text-xs text-[#52525b]">Last {days} days</span>
      </div>
      <div className="shrink-0"><ProductViewControls view={view} onChange={changeView} canSeeRatings={canSeeRatings} /></div>
      {!products ? (
        <EmptyState bare title="No product rankings yet." description="Product rankings show after the next morning run at 6:00 am." />
      ) : ranked.length === 0 ? (
        <EmptyState bare title="No products to rank yet." description="Rankings appear with the first order in the period." />
      ) : (
        <>
          <p className="shrink-0 text-xs text-[#71717a]">
            {view.metric === "rating"
              ? `Average star rating from Customer Feedback on Orders with the product. Shown from ${MIN_RATINGS} rated Orders.`
              : `All products sold, compared with ${days === 7 ? "the week" : "the 30 days"} before.`}
          </p>
          <div className="shrink-0">
            <ToolbarRow label="Search and filter Top products">
              <SearchBox label="Search products" placeholder="Search product" value={query} onChange={(v) => narrow(() => setQuery(v))} />
              {view.bySize && sizes.length > 0 && (
                <OptionFilter label="Size" options={sizes} value={size} onChange={(v) => narrow(() => setSize(v))} />
              )}
              <ViewDropdown label="Sort" align="end" value={lowestFirst ? "low" : "high"} changed={lowestFirst}
                onChoose={(v) => narrow(() => setLowestFirst(v === "low"))}
                options={[{ value: "high", label: "Highest first" }, { value: "low", label: "Lowest first" }]} />
              {filtered && <ClearFilters onClear={clear} />}
            </ToolbarRow>
          </div>
          <div className="min-h-0 flex-1 overflow-y-auto">
            {shown.length === 0 ? (
              <NoMatches noun="products" onClear={clear} />
            ) : (
              <ProductList rows={shown} metric={view.metric} limit={PAGE_SIZE} start={start} rankOf={(row) => rank.get(row) ?? 0} />
            )}
          </div>
          <PanelPager label="Top products pages" pagination={pagination} />
        </>
      )}
    </section>
  );
}
