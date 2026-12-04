/**
 * A one-shot wake-up for the AI auto-reply (2026-12-05). During working hours a Customer Message waits 15 minutes for
 * Staff; this runs one sweep when the earliest waiting Message is due, instead of waiting for the backstop schedule.
 * Not polling: it fires once for a known due time and is set again only by a sweep that finds a Message still waiting.
 * One timer per process; the claim table stops two replicas from answering the same Message twice. A restart loses
 * the timer, and the next signal, Auto switch or backstop run picks the Message up.
 */
let timer: ReturnType<typeof setTimeout> | undefined;
let dueAt: number | undefined;

/** A little after the due time, so the Message has surely waited the full 15 minutes. */
const GRACE_MS = 5_000;

export function wakeAt(due: Date | undefined, sweep: () => unknown, now = Date.now()): void {
  if (!due) return;
  const at = due.getTime() + GRACE_MS;
  // An earlier wake-up already covers this one: it sweeps and sets the next.
  if (timer && dueAt !== undefined && dueAt <= at && dueAt > now) return;
  if (timer) clearTimeout(timer);
  dueAt = at;
  timer = setTimeout(() => {
    timer = undefined;
    dueAt = undefined;
    void sweep();
  }, Math.max(1_000, at - now));
  timer.unref?.();
}

/** For tests. */
export function clearWake(): void {
  if (timer) clearTimeout(timer);
  timer = undefined;
  dueAt = undefined;
}
