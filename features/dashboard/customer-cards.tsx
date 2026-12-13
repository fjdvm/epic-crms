"use client";

import Link from "next/link";
import { Suspense, use, useState } from "react";

import { EmptyState } from "@/components/shared/empty-state";
import { useClientPagination } from "@/components/shared/table-pagination";
import { StatusTabs, type StatusTab } from "@/components/shared/status-tabs";
import { Skeleton } from "@/components/ui/skeleton";
import { STAGE_LABELS, type Stage } from "@/features/customer-profiles/rules";
import { PanelPager } from "@/features/ai-insights/panel-pager";

import { DASHBOARD_CARD } from "./chart-colors";
import type { Breakdown } from "./breakdowns";
import { NO_ORDERS_STAGE_LABEL, STAGES_NOTE } from "./count-notes";
import type { CustomersByStage, DashboardCustomer, NewCustomerList } from "./customers";
import type { Widget } from "./figures";
import { ALL_TIME_NOTE, PeriodComparison } from "./stat-tile";

const CARD = `${DASHBOARD_CARD} gap-3`;
const count = (value: number) => value.toLocaleString("en-PH");
const STAGES = Object.keys(STAGE_LABELS) as Stage[];
const SUMMARY_STAGE_LABELS: Record<Stage, string> = { ...STAGE_LABELS, new: NO_ORDERS_STAGE_LABEL };
/** Customers per page: the card keeps one height whatever the tab. */
export const CUSTOMERS_PAGE_SIZE = 5;

/** The Stage tabs, then the period's sign-ups. */
export type CustomersTab = Stage | "joined";
const NEW_CUSTOMERS = "New Customers";

const dateFormat = new Intl.DateTimeFormat("en-PH", { month: "short", day: "numeric", year: "numeric", timeZone: "Asia/Manila" });
const day = (iso: string) => dateFormat.format(new Date(iso));

export interface CustomersPromises {
  /** As of today, whatever the period. */
  stages: Promise<Breakdown<CustomersByStage>>;
  newCustomers: Promise<Widget>;
  newCustomerList: Promise<Breakdown<NewCustomerList>>;
  leads: Promise<Breakdown<{ count: number }>>;
}

function Title({ note }: { note: React.ReactNode }) {
  return (
    <div className="space-y-1">
      <h2 className="text-base font-semibold text-[#18181b]">Customers</h2>
      <p className="text-xs text-[#71717a]">{note}</p>
    </div>
  );
}

function StageCount({ stages, stage }: { stages: Promise<Breakdown<CustomersByStage>>; stage: Stage }) {
  const widget = use(stages);
  return widget.ok ? count(widget.counts[stage]) : "–";
}

function JoinedCount({ widget }: { widget: Promise<Widget> }) {
  const resolved = use(widget);
  return resolved.ok ? count(resolved.current) : "–";
}

const countSkeleton = <Skeleton className="inline-block h-3 w-3 align-middle" />;

function Row({ customer, joined }: { customer: DashboardCustomer; joined: boolean }) {
  const when = joined
    ? `Joined ${day(customer.since)}`
    : customer.lastOrder ? `Last Order ${day(customer.lastOrder)}` : `Joined ${day(customer.since)}`;
  return (
    <li>
      <Link href={`/customer-profiles/${encodeURIComponent(customer.id)}`} prefetch={false}
        className="flex items-center justify-between gap-3 rounded-lg px-2 py-2 text-sm hover:bg-[#f4f4f5]">
        <span className="min-w-0">
          <span className="block truncate font-medium text-[#18181b]">{customer.name}</span>
          {customer.email && customer.email !== customer.name && (
            <span className="block truncate text-xs text-[#71717a]">{customer.email}</span>
          )}
        </span>
        <span className="shrink-0 text-right text-xs text-[#71717a]">
          <span className="block font-semibold tabular-nums text-[#18181b]">
            {customer.orders === 1 ? "1 Order" : `${count(customer.orders)} Orders`}
          </span>
          <span className="block tabular-nums">{when}</span>
        </span>
      </Link>
    </li>
  );
}

function CustomerList({ customers, total, joined, label, empty, viewAll }: {
  customers: DashboardCustomer[];
  /** The exact count, which can pass the listed Customers. */
  total: number;
  joined: boolean;
  label: string;
  /** The helpful line under "No Customers match." */
  empty: string;
  viewAll?: string;
}) {
  const pagination = useClientPagination(customers, CUSTOMERS_PAGE_SIZE);
  return (
    <>
      {customers.length === 0 ? (
        <EmptyState bare title="No Customers match." description={empty} className="min-h-[260px] justify-center" />
      ) : (
        <ul aria-label={label} className="min-h-[260px] divide-y divide-[#f0f0f2]">
          {pagination.pageItems.map((customer) => <Row key={customer.id} customer={customer} joined={joined} />)}
        </ul>
      )}
      {total > customers.length && (
        <p className="text-xs text-[#71717a]">Showing the {count(customers.length)} most recent of {count(total)}.</p>
      )}
      <PanelPager label={`${label} pages`} pagination={pagination} />
      {viewAll && (
        <Link href={viewAll} className="text-sm font-medium text-[#5b2a86] hover:underline">View in Customers →</Link>
      )}
    </>
  );
}

function StageBody({ stages, stage }: { stages: Promise<Breakdown<CustomersByStage>>; stage: Stage }) {
  const widget = use(stages);
  if (!widget.ok) return <p className="text-sm text-[#71717a]">Couldn&apos;t load</p>;
  const label = SUMMARY_STAGE_LABELS[stage];
  return (
    <CustomerList key={stage} customers={widget.customers[stage]} total={widget.counts[stage]} joined={false}
      label={`${label} Customers`} empty="Try another stage."
      viewAll={`/customer-profiles?stage=${stage}`} />
  );
}

function JoinedBody({ promises, allTime }: { promises: CustomersPromises; allTime: boolean }) {
  const widget = use(promises.newCustomers);
  const list = use(promises.newCustomerList);
  return (
    <>
      {widget.ok && (allTime
        ? <p className="text-xs font-medium text-[#71717a]">{ALL_TIME_NOTE}</p>
        : <PeriodComparison current={widget.current} previous={widget.previous} absent="No Customers last period" />)}
      {list.ok
        ? <CustomerList key="joined" customers={list.customers} total={widget.ok ? widget.current : list.customers.length}
            joined label={NEW_CUSTOMERS} empty="Try another period." />
        : <p className="text-sm text-[#71717a]">Couldn&apos;t load</p>}
    </>
  );
}

function Leads({ leads }: { leads: Promise<Breakdown<{ count: number }>> }) {
  const resolved = use(leads);
  return <>Unverified Leads (as of today): {resolved.ok ? count(resolved.count) : "Couldn't load"}</>;
}

function BodySkeleton() {
  return (
    <div role="status" aria-label="Loading Customers list" className="min-h-[260px] space-y-3 py-1">
      {Array.from({ length: CUSTOMERS_PAGE_SIZE }, (_, i) => <Skeleton key={i} className="h-9 w-full" />)}
    </div>
  );
}

/**
 * The Summary's Customers card: one tab per Stage (as of today) and one for the period's sign-ups, each a paged list
 * of Customers. Switching tabs is instant: every tab reads data already on its way, and the tab counts stream in.
 */
export function CustomersCard({ promises, periodLabel, allTime = false, initialTab = "new" }: {
  promises: CustomersPromises;
  periodLabel: string;
  allTime?: boolean;
  initialTab?: CustomersTab;
}) {
  const [tab, setTab] = useState<CustomersTab>(initialTab);
  const tabs: StatusTab<CustomersTab>[] = [
    ...STAGES.map((stage) => ({
      key: stage, label: SUMMARY_STAGE_LABELS[stage],
      count: <Suspense fallback={countSkeleton}><StageCount stages={promises.stages} stage={stage} /></Suspense>,
    })),
    { key: "joined", label: NEW_CUSTOMERS, count: <Suspense fallback={countSkeleton}><JoinedCount widget={promises.newCustomers} /></Suspense> },
  ];
  const joined = tab === "joined";

  return (
    <section className={CARD}>
      <Title note={joined ? `${NEW_CUSTOMERS} · ${periodLabel}` : STAGES_NOTE} />
      <StatusTabs label="Customers" tabs={tabs} active={tab} onSelect={setTab} plain />
      <Suspense key={joined ? "joined" : "stages"} fallback={<BodySkeleton />}>
        {joined ? <JoinedBody promises={promises} allTime={allTime} /> : <StageBody stages={promises.stages} stage={tab} />}
      </Suspense>
      {joined && (
        <p className="mt-auto border-t border-[#e4e4e7] pt-3 text-xs text-[#71717a]">
          <Suspense fallback="Unverified Leads (as of today): …"><Leads leads={promises.leads} /></Suspense>
        </p>
      )}
    </section>
  );
}

export function CustomersSkeleton() {
  return (
    <section role="status" aria-label="Loading Customers" className={CARD}>
      <Title note={STAGES_NOTE} />
      <Skeleton className="h-10 w-full" />
      {Array.from({ length: CUSTOMERS_PAGE_SIZE }, (_, i) => <Skeleton key={i} className="h-9 w-full" />)}
    </section>
  );
}
