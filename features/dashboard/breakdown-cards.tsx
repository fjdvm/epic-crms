import { Skeleton } from "@/components/ui/skeleton";

import {
  bestSellersHeadline, buyersHeadline, METHOD_LABELS, paymentHeadline,
} from "./breakdown-headlines";
import { BUYERS_CARD_NOTE, PAYMENT_NOTE } from "./count-notes";
import type { BestSellers, Breakdown, MonthlyBuyers, PaymentAndReceiving } from "./breakdowns";
import { EmptyState } from "@/components/shared/empty-state";
import { CHART, DASHBOARD_CARD, SERIES } from "./chart-colors";

const CARD = `${DASHBOARD_CARD} items-start gap-4 py-5`;
const TITLE = "text-[13px] font-medium text-[#71717a]";
const MUTED = "text-sm text-[#71717a]";
const EMPTY = "No Orders in this period";

const percent = (share: number | null) => (share === null ? "–" : `${Math.round(share * 100)}%`);

const shortMonth = (label: string) =>
  new Date(`${label}-01T00:00:00Z`).toLocaleString("en-PH", { month: "short", timeZone: "UTC" });

/** A rounded-rectangle bar on a light track; the share sets its length. */
function Bar({ share, color = CHART.primary }: { share: number; color?: string }) {
  return (
    <div className="h-4 w-full overflow-hidden rounded-[5px]" style={{ background: CHART.track }}>
      {share > 0 && <div className="h-full rounded-[5px]" style={{ width: `${Math.max(Math.round(share * 100), 2)}%`, background: color }} />}
    </div>
  );
}

function Dot({ color }: { color: string }) {
  return <span className="inline-block size-2 shrink-0 rounded-full" style={{ background: color }} aria-hidden />;
}

function Failed({ title }: { title: string }) {
  return (
    <section className={CARD}>
      <h2 className={TITLE}>{title}</h2>
      <p className={MUTED}>Couldn&apos;t load</p>
    </section>
  );
}

function Empty({ title }: { title: string }) {
  return (
    <section className={CARD}>
      <h2 className={TITLE}>{title}</h2>
      <EmptyState bare compact className="w-full" title={EMPTY} />
    </section>
  );
}

function CardSkeleton({ title, rows }: { title: string; rows: number }) {
  return (
    <section role="status" aria-label={`Loading ${title}`} className={CARD}>
      <h2 className={TITLE}>{title}</h2>
      <div className="flex w-full flex-col gap-3">
        {Array.from({ length: rows }, (_, i) => <Skeleton key={i} className="h-8 w-full" />)}
      </div>
    </section>
  );
}

export function BestSellersCard({
  widget,
  format,
}: {
  widget: Breakdown<BestSellers>;
  format: (centavos: number) => string;
}) {
  if (!widget.ok) return <Failed title="Best sellers" />;
  if (widget.products.length === 0) return <Empty title="Best sellers" />;

  return (
    <section className={CARD}>
      <h2 className="text-[15px] font-semibold leading-snug text-[#18181b]">{bestSellersHeadline(widget.products)}</h2>
      <ol className="flex w-full flex-col gap-4">
        {widget.products.map((p) => (
          <li key={p.productName} className="flex flex-col gap-1">
            <div className="flex items-baseline justify-between gap-2 text-sm">
              <span className="min-w-0 truncate font-medium text-[#18181b]">{p.productName}</span>
              <span className="text-xs font-medium text-[#71717a]">{percent(p.share)}</span>
            </div>
            <Bar share={p.share ?? 0} />
            <span className="text-xs text-[#71717a]">{`${p.units} sold · ${format(p.sales)}`}</span>
          </li>
        ))}
        {widget.remainder.sales > 0 && (
          <li className="flex items-baseline justify-between gap-2 text-xs text-[#71717a]">
            <span>Other products and Delivery fees</span>
            <span>{percent(widget.remainder.share)}</span>
          </li>
        )}
      </ol>
    </section>
  );
}

export function BestSellersSkeleton() {
  return <CardSkeleton title="Best sellers" rows={4} />;
}

export function BuyersCard({ widget }: { widget: Breakdown<MonthlyBuyers> }) {
  if (!widget.ok) return <Failed title="New vs returning Buyers" />;
  if (widget.months.length === 0) return <Empty title="New vs returning Buyers" />;

  return (
    <section className={CARD}>
      <h2 className="text-[15px] font-semibold leading-snug text-[#18181b]">{buyersHeadline(widget.months)}</h2>
      <p className="text-xs text-[#71717a]">{BUYERS_CARD_NOTE}</p>
      <div className="flex gap-4 text-xs text-[#52525b]" aria-hidden>
        <span className="flex items-center gap-1.5"><Dot color={CHART.primary} />Returning</span>
        <span className="flex items-center gap-1.5"><Dot color={CHART.secondary} />New</span>
      </div>
      <BuyerColumns months={widget.months} />
    </section>
  );
}

/**
 * One rounded column per month, returning Buyers at the base and new ones stacked on top with a 2px gap. The month
 * still running is lighter. Hovering a column shows its counts; its returning share sits under the month.
 */
function BuyerColumns({ months }: { months: MonthlyBuyers["months"] }) {
  const tallest = Math.max(...months.map((m) => m.new + m.returning), 1);
  const height = (n: number) => `${(n / tallest) * 100}%`;

  return (
    <ol className="grid h-52 w-full flex-1" style={{ gridTemplateColumns: `repeat(${months.length}, minmax(0, 1fr))` }}>
      {months.map((m) => (
        <li key={m.label} className="group flex min-w-0 flex-col items-center gap-1">
          <div className="relative flex w-full flex-1 flex-col items-center justify-end border-b border-[#e4e4e7]">
            <div className={`flex w-3/5 flex-col justify-end gap-0.5 ${m.soFar ? "opacity-45" : ""}`} style={{ maxWidth: 40, height: "100%" }}>
              {m.new > 0 && <div className="w-full rounded-[5px]" style={{ height: height(m.new), background: CHART.secondary }} />}
              {m.returning > 0 && <div className="w-full rounded-[5px]" style={{ height: height(m.returning), background: CHART.primary }} />}
            </div>
            <span className="pointer-events-none absolute bottom-full left-1/2 z-10 flex -translate-x-1/2 flex-col items-center whitespace-nowrap rounded-md bg-[#18181b] px-2 py-1 text-[11px] text-white opacity-0 shadow-sm transition-opacity group-hover:opacity-100">
              <span>{`${m.new} new · ${m.returning} returning`}</span>
              <span className="text-[#d4d4d8]">{m.share === null ? "No Buyers" : `${percent(m.share)} returning`}</span>
            </span>
          </div>
          <span className="text-xs font-medium text-[#18181b]">
            {shortMonth(m.label)}
            {m.soFar && <span className="ml-1 text-[10px] font-normal text-[#a1a1aa]">so far</span>}
          </span>
          <span className="text-[11px] tabular-nums text-[#71717a]" aria-hidden>{m.share === null ? "—" : percent(m.share)}</span>
        </li>
      ))}
    </ol>
  );
}

export function BuyersSkeleton() {
  return <CardSkeleton title="New vs returning Buyers" rows={6} />;
}

/** Every method is listed, even at zero, so the shares are of all counted Orders. */
function section(rows: PaymentAndReceiving["payment"], known: string[]) {
  const total = rows.reduce((sum, r) => sum + r.orders, 0);

  return known.map((method) => {
    const orders = rows.find((r) => r.method === method)?.orders ?? 0;

    return { method, orders, share: total === 0 ? 0 : orders / total };
  });
}

/** A row per method: its colour, share and count over a rounded bar in that colour. */
function Section({ title, rows }: { title: string; rows: ReturnType<typeof section> }) {
  const color = (i: number) => SERIES[i % SERIES.length];
  return (
    <div className="flex w-full flex-col gap-3">
      <h3 className="text-xs font-medium text-[#71717a]">{title}</h3>
      <ul className="flex w-full flex-col gap-3">
        {rows.map((r, i) => (
          <li key={r.method} className="flex flex-col gap-1.5">
            <div className="flex items-center gap-2 text-sm">
              <Dot color={color(i)} />
              <div className="flex min-w-0 flex-1 items-baseline justify-between gap-2">
                <span className="font-medium text-[#18181b]">{METHOD_LABELS[r.method] ?? r.method}</span>
                <span className="text-xs font-medium tabular-nums text-[#52525b]">{percent(r.share)}</span>
              </div>
              <span className="w-16 shrink-0 text-right text-xs tabular-nums text-[#71717a]">{`${r.orders} ${r.orders === 1 ? "Order" : "Orders"}`}</span>
            </div>
            <Bar share={r.share} color={color(i)} />
          </li>
        ))}
      </ul>
    </div>
  );
}

export function PaymentCard({ widget }: { widget: Breakdown<PaymentAndReceiving> }) {
  if (!widget.ok) return <Failed title="How customers pay" />;
  if (widget.payment.length === 0) return <Empty title="How customers pay" />;

  return (
    <section className={CARD}>
      <h2 className="text-[15px] font-semibold leading-snug text-[#18181b]">{paymentHeadline(widget.payment)}</h2>
      <p className="text-xs text-[#71717a]">{PAYMENT_NOTE}</p>
      <Section title="Payment method" rows={section(widget.payment, Object.keys(METHOD_LABELS))} />
    </section>
  );
}

export function PaymentSkeleton() {
  return <CardSkeleton title="How customers pay" rows={4} />;
}
