import { Suspense } from "react";

import { readServiceLevels } from "@/features/tickets/service-level-store";
import { crmsDatabase } from "@/lib/crms-db";
import { CustomersByStageCard, CustomersByStageSkeleton } from "@/features/dashboard/customer-cards";
import { BuyersCard, BuyersSkeleton } from "@/features/dashboard/breakdown-cards";
import { PeriodPicker } from "@/features/dashboard/period-navigation";
import {
  PeriodBestSellers, PeriodBuyersTile, PeriodFiguresProvider, PeriodNewCustomers, PeriodOrdersTile, PeriodPayment,
  PeriodRatingTile, PeriodStatTile, type PeriodPromises,
} from "@/features/dashboard/period-figures";
import { hasAttentionQueue, type Attention } from "@/features/dashboard/attention";
import { NeedsAttention, NeedsAttentionFailed, NeedsAttentionSkeleton } from "@/features/dashboard/needs-attention";
import { loadDashboardFigures, PERIOD_WIDGETS, visibleWidgets, type DashboardWidgets } from "@/features/dashboard/figures";
import { DASHBOARD_PRESETS, resolvePeriod } from "@/features/dashboard/period";
import { SalesChart, SalesChartSkeleton } from "@/features/dashboard/sales-chart";
import { DASHBOARD_DATA_MODULES, DASHBOARD_MODULE, TICKETS_MODULE } from "@/lib/portal/config";
import { heldModules, requireModule } from "@/lib/portal/staff";
import { RoleStrip } from "@/features/dashboard/role-strip";
import { approvals } from "@/features/approvals/server";
import { toView } from "@/features/approvals/view";
import { currentUnconfirmedHours } from "@/features/settings/automatic-checks-server";
import { shopRole } from "@/lib/portal/roles";
import { RETURNS_MODULE } from "@/lib/portal/config";
import { ticketsDatabase } from "@/lib/tickets-db";
import { EmptyState } from "@/components/shared/empty-state";
import { returnDueHoldsBeforeRead } from "@/features/tickets/due-holds";
import { formatPesos } from "@/features/customer-profiles/format";

type SearchParams = Promise<Record<string, string | string[] | undefined>>;

type FigureProps = { figures: Promise<DashboardWidgets> };
async function MonthlySalesChart({ figures }: FigureProps) {
  const widget = await (await figures).monthlySales;
  if (!widget) return null;

  return <SalesChart widget={widget} format={formatPesos} />;
}

async function CustomersByStage({ figures }: FigureProps) {
  const widget = await (await figures).customersByStage;
  return widget ? <CustomersByStageCard widget={widget} /> : null;
}

async function BuyersSection({ figures }: FigureProps) {
  const widget = await (await figures).monthlyBuyers;
  return widget ? <BuyersCard widget={widget} /> : null;
}

/** Always live, and on its own boundary so the queue never waits on the analytics. */
async function NeedsAttentionCard({ figures, now }: FigureProps & { now: Date }) {
  let attention: Attention | undefined;
  try {
    attention = await (await figures).attention;
  } catch {
    return <NeedsAttentionFailed />;
  }
  return attention ? <NeedsAttention attention={attention} now={now} /> : null;
}

export default async function DashboardPage({ searchParams }: { searchParams: SearchParams }) {
  const staff = await requireModule(DASHBOARD_MODULE);
  const role = shopRole(staff.role);
  const requests = (await approvals().list(staff, RETURNS_MODULE).catch(() => [])).map((row) => toView(row as unknown as Record<string, unknown>));

  const raw = (await searchParams).period;
  const preset = DASHBOARD_PRESETS.find((p) => p === (Array.isArray(raw) ? raw[0] : raw)) ?? "7-days";
  const now = new Date();
  const period = resolvePeriod(preset, now);
  const modules = await heldModules(DASHBOARD_DATA_MODULES);
  const targets = (await readServiceLevels(crmsDatabase))?.history ?? null;
  const unconfirmedHours = await currentUnconfirmedHours();
  if (modules.includes(TICKETS_MODULE)) await returnDueHoldsBeforeRead();
  const figures = loadDashboardFigures(ticketsDatabase, { period, modules, now, stream: true, targets, unconfirmedHours, manager: role === "manager" });
  const show = visibleWidgets(modules);
  const attention = hasAttentionQueue(modules, role === "manager");
  // The period widgets go to the client as promises: they stream now, and a period click swaps them without a page render.
  const shown: Record<(typeof PERIOD_WIDGETS)[number], boolean> = {
    sales: show.sales, orders: show.orders, averageOrder: show.averageOrder,
    returningBuyers: show.returningBuyers, averageRating: show.averageRating,
    bestSellers: show.breakdowns, paymentAndReceiving: show.breakdowns,
    newCustomers: show.customers, unverifiedLeads: show.customers,
  };
  const periodWidgets: PeriodPromises = Object.fromEntries(PERIOD_WIDGETS.filter((key) => shown[key]).map((key) => [
    key, figures.then(async (widgets): Promise<unknown> => (await widgets[key]) ?? { ok: false }),
  ]));

  return (
    <PeriodFiguresProvider preset={preset} initialWidgets={periodWidgets}>
    <div className="flex min-h-0 flex-1 flex-col gap-5 overflow-y-auto px-4 py-7 sm:px-8">
      <div className="flex flex-wrap items-center gap-2">
        <div className="min-w-0 flex-1 space-y-1 leading-[normal]">
          <h1 className="text-2xl font-semibold text-[#18181b]">Summary</h1>
          <p className="text-sm text-[#71717a]">How the business is doing, at a glance</p>
        </div>
        <PeriodPicker presets={DASHBOARD_PRESETS} />
      </div>
      <RoleStrip role={role} requests={requests} now={now.getTime()} />
      {Object.values(show).some(Boolean) || attention ? (
        <>
          <div className="grid grid-cols-[minmax(0,1fr)] gap-4 sm:grid-cols-2 lg:grid-cols-5">
            <PeriodStatTile name="sales" />
            <PeriodOrdersTile />
            <PeriodStatTile name="averageOrder" />
            <PeriodBuyersTile />
            <PeriodRatingTile />
          </div>
          {(show.monthlySales || attention) && (
            <div className="grid grid-cols-[minmax(0,1fr)] gap-4 lg:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
              {show.monthlySales && (
                <Suspense fallback={<SalesChartSkeleton />}>
                  <MonthlySalesChart figures={figures} />
                </Suspense>
              )}
              {attention && (
                <Suspense fallback={<NeedsAttentionSkeleton />}>
                  <NeedsAttentionCard figures={figures} now={now} />
                </Suspense>
              )}
            </div>
          )}
          {show.breakdowns && (
            <div className="grid grid-cols-[minmax(0,1fr)] gap-4 lg:grid-cols-3">
              <PeriodBestSellers />
              <Suspense fallback={<BuyersSkeleton />}>
                <BuyersSection figures={figures} />
              </Suspense>
              <PeriodPayment />
            </div>
          )}
          {show.customers && (
            <div className="grid grid-cols-[minmax(0,1fr)] gap-4 md:grid-cols-2">
              <Suspense fallback={<CustomersByStageSkeleton />}>
                <CustomersByStage figures={figures} />
              </Suspense>
              <PeriodNewCustomers />
            </div>
          )}
        </>
      ) : (
        <EmptyState title="Nothing to show yet" description="Your Modules do not include any data the Summary shows." />
      )}
    </div>
    </PeriodFiguresProvider>
  );
}
