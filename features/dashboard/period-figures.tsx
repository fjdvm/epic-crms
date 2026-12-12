"use client";

import { useSearchParams } from "next/navigation";
import { createContext, Suspense, use, useContext, useEffect, useState, useSyncExternalStore } from "react";

import { BestSellersCard, BestSellersSkeleton, PaymentCard, PaymentSkeleton } from "./breakdown-cards";
import { NewCustomersCard, NewCustomersSkeleton } from "./customer-cards";
import type { PeriodWidgetKey, PeriodWidgets } from "./figures";
import { PeriodNavigation } from "./period-navigation";
import { PERIOD_LABELS, PERIOD_PRESETS, type PeriodPreset } from "./period";
import { BuyersTile, RatingTile, StatTile, StatTileSkeleton } from "./stat-tile";

/** Matches `staleTimes.dynamic`: older figures still show at once, then refresh behind them. */
export const STALE_AFTER_MS = 180_000;

type Figure<K extends PeriodWidgetKey> = NonNullable<PeriodWidgets[K]>;
export type PeriodPromises = { [K in PeriodWidgetKey]?: Promise<Figure<K>> };

interface Entry { at: number; widgets: PeriodPromises; failed: boolean; refreshing?: boolean }

const FAILED = { ok: false } as const;

/** Mark a promise as settled the way React's `use` reads it, so a cached period renders without suspending. */
function tracked<T>(promise: Promise<T>): Promise<T> {
  const thenable = promise as Promise<T> & { status?: string; value?: T };
  if (thenable.status) return promise;
  thenable.status = "pending";
  void promise.then((value) => { thenable.status = "fulfilled"; thenable.value = value; }, () => {});
  return promise;
}

function fetchPeriod(preset: PeriodPreset, keys: readonly PeriodWidgetKey[], onFail: () => void): Entry {
  const entry: Entry = { at: Date.now(), widgets: {}, failed: false };
  const response = fetch(`/api/dashboard/figures?period=${preset}`, { cache: "no-store" })
    .then(async (res) => {
      if (!res.ok) throw new Error(`Figures returned ${res.status}`);
      return await res.json() as PeriodWidgets;
    })
    .catch(() => {
      entry.failed = true;
      onFail();
      return {} as PeriodWidgets;
    });
  // Each widget falls back to its own "Couldn't load" state, so one failure never blanks the page.
  for (const key of keys) {
    (entry.widgets as Record<string, Promise<unknown>>)[key] = tracked(response.then((json) => json[key] ?? FAILED));
  }
  return entry;
}

/** Each period's figures, kept for the visit; an external store so a fetch landing re-renders the widgets. */
class PeriodCache {
  private entries = new Map<PeriodPreset, Entry>();
  private version = 0;
  private listeners = new Set<() => void>();

  constructor(preset: PeriodPreset, widgets: PeriodPromises, private keys: readonly PeriodWidgetKey[]) {
    const seeded: PeriodPromises = {};
    for (const key of keys) (seeded as Record<string, Promise<unknown>>)[key] = tracked<unknown>(widgets[key] as Promise<unknown>);
    this.entries.set(preset, { at: Date.now(), widgets: seeded, failed: false });
  }

  subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => { this.listeners.delete(listener); };
  };

  getVersion = () => this.version;

  widgets(preset: PeriodPreset): PeriodPromises {
    return this.entries.get(preset)?.widgets ?? {};
  }

  private changed() {
    this.version += 1;
    for (const listener of this.listeners) listener();
  }

  private load(preset: PeriodPreset) {
    this.entries.set(preset, fetchPeriod(preset, this.keys, () => this.changed()));
    this.changed();
  }

  /** Make sure a period has figures: fetch a missing or failed one, refresh a stale one behind the cached figures. */
  ensure(preset: PeriodPreset) {
    const entry = this.entries.get(preset);
    if (!entry || entry.failed) {
      this.load(preset);
    } else if (Date.now() - entry.at > STALE_AFTER_MS && !entry.refreshing) {
      entry.refreshing = true;
      const fresh = fetchPeriod(preset, this.keys, () => {});
      void Promise.all(Object.values(fresh.widgets)).then(() => {
        entry.refreshing = false;
        if (fresh.failed) return;
        this.entries.set(preset, fresh);
        this.changed();
      });
    }
  }

  /** One background prefetch of the other periods once the first figures are in. Not polling: it runs once. */
  async prefetchAfter(preset: PeriodPreset, live: () => boolean) {
    await Promise.allSettled(Object.values(this.widgets(preset)));
    if (!live()) return;
    for (const other of PERIOD_PRESETS) if (!this.entries.has(other)) this.load(other);
  }
}

const FiguresContext = createContext<{ preset: PeriodPreset; widgets: PeriodPromises } | null>(null);

function useWidget<K extends PeriodWidgetKey>(key: K): Promise<Figure<K>> | undefined {
  const state = useContext(FiguresContext);
  if (!state) throw new Error("Period widgets must sit inside PeriodFiguresProvider");
  return state.widgets[key] as Promise<Figure<K>> | undefined;
}

function usePresetLabel() {
  return PERIOD_LABELS[useContext(FiguresContext)?.preset ?? "7-days"];
}

/**
 * Switches the Dashboard period on the client: the highlight and every cached figure change at once,
 * and the URL follows with pushState, so no page render or full-page skeleton runs.
 */
export function PeriodFiguresProvider({ preset: initial, initialWidgets, children }: {
  preset: PeriodPreset;
  initialWidgets: PeriodPromises;
  children: React.ReactNode;
}) {
  const [cache] = useState(() => new PeriodCache(initial, initialWidgets, Object.keys(initialWidgets) as PeriodWidgetKey[]));
  useSyncExternalStore(cache.subscribe, cache.getVersion, cache.getVersion);
  const [preset, setPreset] = useState(initial);

  // Back and forward move the URL; follow it without a server render.
  const urlPeriod = useSearchParams()?.get("period");
  const fromUrl = PERIOD_PRESETS.find((p) => p === urlPeriod) ?? "7-days";
  const [seenUrl, setSeenUrl] = useState(fromUrl);
  if (seenUrl !== fromUrl) {
    setSeenUrl(fromUrl);
    setPreset(fromUrl);
  }
  useEffect(() => cache.ensure(fromUrl), [cache, fromUrl]);

  useEffect(() => {
    let live = true;
    void cache.prefetchAfter(initial, () => live);
    return () => { live = false; };
  }, [cache, initial]);

  const select = (next: PeriodPreset) => {
    cache.ensure(next);
    setPreset(next);
    const url = new URL(window.location.href);
    url.searchParams.set("period", next);
    window.history.pushState(null, "", `${url.pathname}${url.search}${url.hash}`);
  };

  const widgets = cache.widgets(preset);

  return (
    <PeriodNavigation preset={preset} onSelect={select}>
      <FiguresContext.Provider value={{ preset, widgets }}>{children}</FiguresContext.Provider>
    </PeriodNavigation>
  );
}

const pesos = new Intl.NumberFormat("en-PH", { style: "currency", currency: "PHP", maximumFractionDigits: 0 });
const formatPesos = (centavos: number) => pesos.format(centavos / 100);

type StatKey = "sales" | "orders" | "averageOrder";
const STATS: Record<StatKey, { title: string; format: (n: number) => string }> = {
  sales: { title: "Sales", format: formatPesos },
  orders: { title: "Orders", format: String },
  averageOrder: { title: "Average order", format: formatPesos },
};

function Stat({ promise, name }: { promise: Promise<Figure<StatKey>>; name: StatKey }) {
  const { title, format } = STATS[name];
  return <StatTile title={title} widget={use(promise)} format={format} />;
}

export function PeriodStatTile({ name }: { name: StatKey }) {
  const promise = useWidget(name);
  if (!promise) return null;
  return (
    <Suspense fallback={<StatTileSkeleton title={STATS[name].title} />}>
      <Stat promise={promise} name={name} />
    </Suspense>
  );
}

function Buyers({ promise }: { promise: Promise<Figure<"returningBuyers">> }) {
  return <BuyersTile widget={use(promise)} />;
}

export function PeriodBuyersTile() {
  const promise = useWidget("returningBuyers");
  if (!promise) return null;
  return <Suspense fallback={<StatTileSkeleton title="Returning Buyers" />}><Buyers promise={promise} /></Suspense>;
}

function Rating({ promise }: { promise: Promise<Figure<"averageRating">> }) {
  return <RatingTile widget={use(promise)} />;
}

export function PeriodRatingTile() {
  const promise = useWidget("averageRating");
  if (!promise) return null;
  return <Suspense fallback={<StatTileSkeleton title="Average rating" />}><Rating promise={promise} /></Suspense>;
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

function NewCustomers({ widget, leads, periodLabel }: {
  widget: Promise<Figure<"newCustomers">>;
  leads: Promise<Figure<"unverifiedLeads">>;
  periodLabel: string;
}) {
  return <NewCustomersCard widget={use(widget)} leads={use(leads)} periodLabel={periodLabel} />;
}

export function PeriodNewCustomers() {
  const widget = useWidget("newCustomers");
  const leads = useWidget("unverifiedLeads");
  const periodLabel = usePresetLabel();
  if (!widget || !leads) return null;
  return (
    <Suspense fallback={<NewCustomersSkeleton periodLabel={periodLabel} />}>
      <NewCustomers widget={widget} leads={leads} periodLabel={periodLabel} />
    </Suspense>
  );
}
