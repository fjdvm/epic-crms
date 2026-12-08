"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Loader2, RefreshCw } from "lucide-react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";

import { syncWithXendit, type XenditSyncResult } from "./xendit-sync-actions";
import type { TransactionPeriod } from "./transactions-ledger";

/**
 * A Manager's "Sync with Xendit": copies Xendit's lines for the period and its balance into the shop's own log. It
 * reaches an outside service, so it is not optimistic: the button spins at once and the page refreshes after Xendit
 * answers; a refusal keeps the saved data and says why. No money moves, so there is no confirm step.
 */
export function XenditSyncButton({ period }: { period: TransactionPeriod }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);

  async function sync() {
    setBusy(true);
    let result: XenditSyncResult;
    try {
      result = await syncWithXendit(period);
    } catch {
      result = { ok: false, reason: "CREOMS could not reach Xendit just now. Try again in a minute." };
    }
    setBusy(false);
    if (result.ok) {
      if (result.partial) toast.warning(result.message);
      else toast.success(result.message);
      router.refresh();
    } else toast.error(result.reason);
  }

  return (
    <Button type="button" variant="outline" onClick={sync} disabled={busy} aria-busy={busy || undefined}
      className="h-auto gap-1.5 rounded-lg px-3 py-[7px] text-sm leading-[normal] shadow-none">
      {busy ? <Loader2 aria-hidden className="size-4 animate-spin" /> : <RefreshCw aria-hidden className="size-4" />}
      {busy ? "Syncing…" : "Sync with Xendit"}
    </Button>
  );
}
