/**
 * Same-browser tab sync for Staff. When an action succeeds in one CREOMS tab (marking paid, approving, claiming a Ticket),
 * the other tabs of the same browser are told at once and reread their page, so none keeps offering what is already done.
 * It is an event, never a timer (ADR-0005): other browsers and teammates hear the same change through the Staff socket.
 */
const channelName = "creoms-live";

function channel(): BroadcastChannel | null {
  if (typeof BroadcastChannel === "undefined") return null;
  try {
    return new BroadcastChannel(channelName);
  } catch {
    return null;
  }
}

/** Tells the other tabs that something changed; this tab refreshes through its own action. */
export function announceStaffChange(): void {
  const line = channel();
  if (!line) return;
  try {
    line.postMessage({ type: "changed" });
  } finally {
    line.close();
  }
}

/** Calls `onChange` whenever another tab announces a change; returns the unsubscribe. */
export function onStaffTabChange(onChange: () => void): () => void {
  const line = channel();
  if (!line) return () => {};
  line.onmessage = () => onChange();
  return () => line.close();
}
