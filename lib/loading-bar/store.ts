/**
 * The top loading bar's state: how much real work is pending right now.
 *
 * Anything that starts work the person is waiting for (a navigation, a save, a fetch they asked for)
 * calls `beginLoading()` and calls the returned `end` when the work settles. The bar shows while the
 * count is above zero, so it is on for exactly as long as real work is pending, never on a timer.
 * Background traffic (the live socket, live-update refreshes) does not report here.
 */

/** A token still open after this long is dropped, so a lost `end` can never leave the bar stuck. */
export const MAX_LOADING_MS = 20_000;

export interface LoadingSnapshot {
  /** How many pieces of work are pending. */
  pending: number;
  /** Real progress (0–1) when a piece of work can measure it, such as an upload; otherwise null. */
  progress: number | null;
}

const IDLE: LoadingSnapshot = { pending: 0, progress: null };

let snapshot: LoadingSnapshot = IDLE;
const listeners = new Set<() => void>();

function publish(next: LoadingSnapshot) {
  snapshot = next.pending === 0 ? IDLE : next;
  for (const listener of listeners) listener();
}

/** Starts one piece of pending work. The returned `end` is safe to call more than once. */
export function beginLoading(): () => void {
  let open = true;
  publish({ ...snapshot, pending: snapshot.pending + 1 });

  const end = () => {
    if (!open) return;
    open = false;
    clearTimeout(cap);
    publish({ ...snapshot, pending: snapshot.pending - 1 });
  };
  const cap = setTimeout(end, MAX_LOADING_MS);

  return end;
}

/** Keeps the bar on until the promise settles, either way. Returns the same promise's result. */
export function trackLoading<T>(work: Promise<T>): Promise<T> {
  const end = beginLoading();
  return work.finally(end);
}

/** `fetch` that keeps the bar on until the response arrives. Only for requests the person is waiting on. */
export function trackedFetch(...args: Parameters<typeof fetch>): Promise<Response> {
  return trackLoading(fetch(...args));
}

/** Reports real progress (0–1) for work that can measure it. Ignored while nothing is pending. */
export function reportLoadingProgress(progress: number) {
  if (snapshot.pending === 0 || !Number.isFinite(progress)) return;
  publish({ ...snapshot, progress: Math.min(1, Math.max(0, progress)) });
}

let endNavigation: (() => void) | null = null;

function sameUrl(url: string) {
  if (typeof window === "undefined") return false;
  const target = new URL(url, window.location.href);
  return target.origin === window.location.origin
    && target.pathname === window.location.pathname
    && target.search === window.location.search;
}

/**
 * A navigation started (from `onRouterTransitionStart`). It stays pending until the new URL is on
 * screen (`navigationArrived`); the destination's skeleton keeps the bar on while the page streams in.
 * A link to the page already shown changes nothing, so it does not start the bar. On back/forward the
 * URL has already changed when this runs, so that check is skipped there.
 */
export function navigationStarted(url: string, navigationType: "push" | "replace" | "traverse") {
  if (navigationType !== "traverse" && sameUrl(url)) return;
  endNavigation?.();
  endNavigation = beginLoading();
}

/** The new URL is on screen. */
export function navigationArrived() {
  endNavigation?.();
  endNavigation = null;
}

export function subscribeLoading(listener: () => void) {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}

export function getLoadingSnapshot(): LoadingSnapshot {
  return snapshot;
}

export function getServerLoadingSnapshot(): LoadingSnapshot {
  return IDLE;
}
