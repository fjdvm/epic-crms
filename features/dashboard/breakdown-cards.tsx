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

function Bar({ share, color = CHART.primary }: { share: number; color?: string }) {
  return (
    <div className="h-2 w-full overflow-hidden rounded-full" style={{ background: CHART.track }}>
      <div className="h-full rounded-full" style={{ width: `${Math.round(share * 100)}%`, background: color }} />
    </div>
  );
}

function Dot({ color }: { color: string }) {
  return <span className="inline-block size-2 shrink-0 rounded-full" style={{ background: color }} aria-hidden />;
}

/** New and returning Buyers side by side in one bar, a 2px gap between them. */
function SplitBar({ first, second, soft }: { first: number; second: number; soft?: boolean }) {
  const total = first + second;
  return (
    <div className={`flex h-2 w-full gap-0.5 overflow-hidden rounded-full ${soft ? "opacity-50" : ""}`} style={{ background: total === 0 ? CHART.track : undefined }}>
      {first > 0 && <div className="h-full" style={{ flexGrow: first, background: CHART.primary }} />}
      {second > 0 && <div className="h-full" style={{ flexGrow: second, background: CHART.secondary }} />}
    </div>
  );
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
      <ol className="flex w-full flex-col gap-3">
        {widget.months.map((m) => {
          return (
            <li key={m.label} className="flex flex-col gap-1">
              <div className="flex items-baseline justify-between gap-2 text-sm">
                <span className="font-medium text-[#18181b]">
                  {shortMonth(m.label)}
                  {m.soFar && <span className="ml-1 text-[11px] font-normal text-[#71717a]">so far</span>}
                </span>
                <span className="text-xs text-[#71717a]">{m.share === null ? "No Buyers" : `${percent(m.share)} returning`}</span>
              </div>
              <SplitBar first={m.returning} second={m.new} soft={m.soFar} />
              <span className="text-xs text-[#71717a]">{`${m.new} new · ${m.returning} returning`}</span>
            </li>
          );
        })}
      </ol>
    </section>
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

/** One bar split by method, then a row per method with its colour, share and count. */
function Section({ title, rows }: { title: string; rows: ReturnType<typeof section> }) {
  const color = (i: number) => SERIES[i % SERIES.length];
  return (
    <div className="flex w-full flex-col gap-3">
      <h3 className="text-xs font-medium text-[#71717a]">{title}</h3>
      <div className="flex h-3 w-full gap-0.5 overflow-hidden rounded-full" style={{ background: CHART.track }} aria-hidden>
        {rows.map((r, i) => r.orders > 0 && (
          <div key={r.method} className="h-full" style={{ flexGrow: r.orders, background: color(i) }} />
        ))}
      </div>
      <ul className="flex w-full flex-col gap-2">
        {rows.map((r, i) => (
          <li key={r.method} className="flex items-center gap-2 text-sm">
            <Dot color={color(i)} />
            <div className="flex min-w-0 flex-1 items-baseline justify-between gap-2">
              <span className="font-medium text-[#18181b]">{METHOD_LABELS[r.method] ?? r.method}</span>
              <span className="text-xs font-medium tabular-nums text-[#52525b]">{percent(r.share)}</span>
            </div>
            <span className="w-16 shrink-0 text-right text-xs tabular-nums text-[#71717a]">{`${r.orders} ${r.orders === 1 ? "Order" : "Orders"}`}</span>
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
