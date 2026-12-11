"use client";

import { createContext, Suspense, use, useContext, useMemo } from "react";

import { formatPesos } from "@/features/customer-profiles/format";

import { BestSellersCard, BestSellersSkeleton, PaymentCard, PaymentSkeleton } from "./breakdown-cards";
import { NewCustomersCard, NewCustomersSkeleton } from "./customer-cards";
import type { PeriodWidgetKey, PeriodWidgets } from "./figures";
import { PeriodNavigation } from "./period-navigation";
import { DASHBOARD_PRESETS, PERIOD_LABELS, type PeriodPreset } from "./period";
import { fetchPeriodJson, tracked, usePeriodStore, type PeriodLoad } from "./period-store";
import { BuyersTile, OrdersTile, RatingTile, StatTile, StatTileSkeleton } from "./stat-tile";

type Figure<K extends PeriodWidgetKey> = NonNullable<PeriodWidgets[K]>;
export type PeriodPromises = { [K in PeriodWidgetKey]?: Promise<Figure<K>> };

const FAILED = { ok: false } as const;
const NONE: PeriodPromises = {};

/** Each widget falls back to its own "Couldn't load" state, so one failure never blanks the page. */
function loadPeriod(preset: string, keys: readonly PeriodWidgetKey[]): PeriodLoad<PeriodPromises> {
  const response = fetchPeriodJson<PeriodWidgets>(`/api/dashboard/figures?period=${preset}`);
  const value: Record<string, Promise<unknown>> = {};
  for (const key of keys) value[key] = tracked(response.then((json) => json?.[key] ?? FAILED));
  return { value: value as PeriodPromises, settled: response.then((json) => json !== null) };
}

const FiguresContext = createContext<{ preset: PeriodPreset; widgets: PeriodPromises } | null>(null);

function useFigures() {
  const state = useContext(FiguresContext);
  if (!state) throw new Error("Period widgets must sit inside PeriodFiguresProvider");
  return state;
}

function useWidget<K extends PeriodWidgetKey>(key: K): Promise<Figure<K>> | undefined {
  return useFigures().widgets[key] as Promise<Figure<K>> | undefined;
}

/**
 * The Summary's period widgets, switched on the client: the highlight and every cached figure change at once and
 * the other periods are prefetched once, so a period click never re-renders the page or shows its skeleton.
 */
export function PeriodFiguresProvider({ preset: initial, initialWidgets, children }: {
  preset: PeriodPreset;
  initialWidgets: PeriodPromises;
  children: React.ReactNode;
}) {
  // The permitted widgets never change during a visit; the store keeps its own copy, so these only seed it.
  const keys = useMemo(() => Object.keys(initialWidgets) as PeriodWidgetKey[], [initialWidgets]);
  const { preset, value, select } = usePeriodStore<PeriodPromises>({
    preset: initial,
    presets: DASHBOARD_PRESETS,
    initialLoad: () => {
      const seeded: Record<string, Promise<unknown>> = {};
      for (const key of keys) seeded[key] = tracked(initialWidgets[key] as Promise<unknown>);
      return { value: seeded as PeriodPromises, settled: Promise.allSettled(Object.values(seeded)).then(() => true) };
    },
    load: (next) => loadPeriod(next, keys),
  });
  // Without the React Compiler, a fresh object here would re-render every tile on any provider render.
  const figures = useMemo(() => ({ preset: preset as PeriodPreset, widgets: value ?? NONE }), [preset, value]);

  return (
    <PeriodNavigation preset={preset} onSelect={select}>
      <FiguresContext.Provider value={figures}>{children}</FiguresContext.Provider>
    </PeriodNavigation>
  );
}

type StatKey = "sales" | "averageOrder";
const STATS: Record<StatKey, string> = { sales: "Sales", averageOrder: "Average order" };

function Stat({ promise, name, allTime }: { promise: Promise<Figure<StatKey>>; name: StatKey; allTime: boolean }) {
  return <StatTile title={STATS[name]} widget={use(promise)} format={formatPesos} allTime={allTime} />;
}

export function PeriodStatTile({ name }: { name: StatKey }) {
  const { preset } = useFigures();
  const promise = useWidget(name);
  if (!promise) return null;
  return (
    <Suspense fallback={<StatTileSkeleton title={STATS[name]} />}>
      <Stat promise={promise} name={name} allTime={preset === "all-time"} />
    </Suspense>
  );
}

function Orders({ promise, allTime }: { promise: Promise<Figure<"orders">>; allTime: boolean }) {
  return <OrdersTile widget={use(promise)} allTime={allTime} />;
}

export function PeriodOrdersTile() {
  const { preset } = useFigures();
  const promise = useWidget("orders");
  if (!promise) return null;
  return <Suspense fallback={<StatTileSkeleton title="Orders" />}><Orders promise={promise} allTime={preset === "all-time"} /></Suspense>;
}

function Buyers({ promise, allTime }: { promise: Promise<Figure<"returningBuyers">>; allTime: boolean }) {
  return <BuyersTile widget={use(promise)} allTime={allTime} />;
}

export function PeriodBuyersTile() {
  const { preset } = useFigures();
  const promise = useWidget("returningBuyers");
  if (!promise) return null;
  return (
    <Suspense fallback={<StatTileSkeleton title="Returning Buyers" />}>
      <Buyers promise={promise} allTime={preset === "all-time"} />
    </Suspense>
  );
}

function Rating({ promise, allTime }: { promise: Promise<Figure<"averageRating">>; allTime: boolean }) {
  return <RatingTile widget={use(promise)} allTime={allTime} />;
}

export function PeriodRatingTile() {
  const { preset } = useFigures();
  const promise = useWidget("averageRating");
  if (!promise) return null;
  return (
    <Suspense fallback={<StatTileSkeleton title="Average rating" />}>
      <Rating promise={promise} allTime={preset === "all-time"} />
    </Suspense>
  );
}

function BestSellers({ promise }: { promise: Promise<Figure<"bestSellers">> }) {
  return <BestSellersCard widget={use(promise)} format={formatPesos} />;
}

export function PeriodBestSellers() {
  const promise = useWidget("bestSellers");
  if (!promise) return null;
  return <Suspense fallback={<BestSellersSkeleton />}><BestSellers promise={promise} /></Suspense>;
}

function Payment({ promise }: { promise: Promise<Figure<"paymentAndReceiving">> }) {
  return <PaymentCard widget={use(promise)} />;
}

export function PeriodPayment() {
  const promise = useWidget("paymentAndReceiving");
  if (!promise) return null;
  return <Suspense fallback={<PaymentSkeleton />}><Payment promise={promise} /></Suspense>;
}

function NewCustomers({ widget, leads, periodLabel, allTime }: {
  widget: Promise<Figure<"newCustomers">>;
  leads: Promise<Figure<"unverifiedLeads">>;
  periodLabel: string;
  allTime: boolean;
}) {
  return <NewCustomersCard widget={use(widget)} leads={use(leads)} periodLabel={periodLabel} allTime={allTime} />;
}

export function PeriodNewCustomers() {
  const { preset } = useFigures();
  const widget = useWidget("newCustomers");
  const leads = useWidget("unverifiedLeads");
  const periodLabel = PERIOD_LABELS[preset];
  if (!widget || !leads) return null;
  return (
    <Suspense fallback={<NewCustomersSkeleton periodLabel={periodLabel} />}>
      <NewCustomers widget={widget} leads={leads} periodLabel={periodLabel} allTime={preset === "all-time"} />
    </Suspense>
  );
}
