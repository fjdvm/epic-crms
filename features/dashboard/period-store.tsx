
import { useSearchParams } from "next/navigation";
import { useEffect, useState, useSyncExternalStore } from "react";

/** Matches `staleTimes.dynamic`: older figures still show at once, then refresh behind them. */
export const STALE_AFTER_MS = 180_000;

/** One period's data: `value` renders at once, `settled` says whether the read worked (false: retry on the next click). */
export interface PeriodLoad<E> { value: E; settled: Promise<boolean> }

interface Entry<E> extends PeriodLoad<E> { at: number; failed: boolean; refreshing?: boolean }

/** Mark a promise as settled the way React's `use` reads it, so a cached period renders without suspending. */
export function tracked<T>(promise: Promise<T>): Promise<T> {
  const thenable = promise as Promise<T> & { status?: string; value?: T };
  if (thenable.status) return promise;
  thenable.status = "pending";
  void promise.then((value) => { thenable.status = "fulfilled"; thenable.value = value; }, () => {});
  return promise;
}

/** Each period's data, kept for the visit; an external store so a fetch landing re-renders its readers. */
class PeriodStore<E> {
  private entries = new Map<string, Entry<E>>();
  private version = 0;
  private listeners = new Set<() => void>();

  constructor(preset: string, initial: PeriodLoad<E>, private load: (preset: string) => PeriodLoad<E>) {
    this.keep(preset, initial);
  }

  subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => { this.listeners.delete(listener); };
  };

  getVersion = () => this.version;

  value(preset: string): E | undefined {
    return this.entries.get(preset)?.value;
  }

  private changed() {
    this.version += 1;
    for (const listener of this.listeners) listener();
  }

  private keep(preset: string, load: PeriodLoad<E>) {
    const entry: Entry<E> = { ...load, at: Date.now(), failed: false };
    this.entries.set(preset, entry);
    void load.settled.then((ok) => { entry.failed = !ok; }, () => { entry.failed = true; });
    return entry;
  }

  /** Make sure a period has data: read a missing or failed one, refresh a stale one behind the cached data. */
  ensure(preset: string) {
    const entry = this.entries.get(preset);
    if (!entry || entry.failed) {
      this.keep(preset, this.load(preset));
      this.changed();
    } else if (Date.now() - entry.at > STALE_AFTER_MS && !entry.refreshing) {
      entry.refreshing = true;
      const fresh = this.load(preset);
      void fresh.settled.then((ok) => {
        entry.refreshing = false;
        if (!ok) return;
        this.keep(preset, fresh);
        this.changed();
      }, () => { entry.refreshing = false; });
    }
  }

  /** One background prefetch of the other periods once the first data is in. Not polling: it runs once. */
  async prefetchAfter(preset: string, presets: readonly string[], live: () => boolean) {
    await this.entries.get(preset)?.settled.catch(() => false);
    if (!live()) return;
    for (const other of presets) if (!this.entries.has(other)) this.keep(other, this.load(other));
    this.changed();
  }
}

/**
 * Switches a page's period on the client: the chosen period shows at once from the cache, the URL follows with
 * pushState (so back, forward and links still work) and no page render or full-page skeleton runs.
 */
export function usePeriodStore<E>({ preset: initial, presets, initialLoad, load }: {
  preset: string;
  presets: readonly string[];
  /** The page's own data for its period, so the first visit still streams from the server. */
  initialLoad: () => PeriodLoad<E>;
  load: (preset: string) => PeriodLoad<E>;
}) {
  const [store] = useState(() => new PeriodStore<E>(initial, initialLoad(), load));
  useSyncExternalStore(store.subscribe, store.getVersion, store.getVersion);
  const [preset, setPreset] = useState(initial);

  // Back and forward move the URL; follow it without a server render.
  const urlPeriod = useSearchParams()?.get("period");
  const fromUrl = presets.find((p) => p === urlPeriod) ?? initial;
  const [seenUrl, setSeenUrl] = useState(fromUrl);
  if (seenUrl !== fromUrl) {
    setSeenUrl(fromUrl);
    setPreset(fromUrl);
  }
  useEffect(() => store.ensure(fromUrl), [store, fromUrl]);

  useEffect(() => {
    let live = true;
    void store.prefetchAfter(initial, presets, () => live);
    return () => { live = false; };
  }, [store, initial, presets]);

  const select = (next: string) => {
    store.ensure(next);
    setPreset(next);
    const url = new URL(window.location.href);
    url.searchParams.set("period", next);
    window.history.pushState(null, "", `${url.pathname}${url.search}${url.hash}`);
  };

  return { preset, value: store.value(preset), select };
}

/** Read one period's JSON from a route; a refusal or network failure resolves to null so each reader can say so. */
export function fetchPeriodJson<T>(url: string): Promise<T | null> {
  return fetch(url, { cache: "no-store" })
    .then(async (res) => (res.ok ? await res.json() as T : null))
    .catch(() => null);
}
