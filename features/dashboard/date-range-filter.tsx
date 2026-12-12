"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";

import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { useTrackedTransition } from "@/hooks/use-loading-bar";

import { rangeProblem } from "./period";

/**
 * A From–To filter kept in the page address as `?from=&to=` (owner's request, 2026-12-12). Both empty means every
 * date; a complete, valid pick opens it at once, and a bad one says why.
 */
export function DateRangeFilter({ path, from: initialFrom = "", to: initialTo = "" }: { path: string; from?: string; to?: string }) {
  const router = useRouter();
  const [, startTransition] = useTrackedTransition();
  const [from, setFrom] = useState(initialFrom);
  const [to, setTo] = useState(initialTo);
  const now = new Date();
  const today = new Date(now.getTime() + 8 * 3_600_000).toISOString().slice(0, 10);
  const empty = !from && !to;
  const problem = empty ? null : rangeProblem(from, to, now);

  const change = (nextFrom: string, nextTo: string) => {
    setFrom(nextFrom);
    setTo(nextTo);
    const all = !nextFrom && !nextTo;
    if (!all && rangeProblem(nextFrom, nextTo, new Date())) return;
    if (nextFrom === initialFrom && nextTo === initialTo) return;
    startTransition(async () => {
      await router.push(all ? path : `${path}?from=${nextFrom}&to=${nextTo}`);
    });
  };

  return (
    <div role="group" aria-label="Period" className="flex shrink-0 flex-col gap-1">
      <div className="flex items-center gap-2">
        <Label htmlFor="range-from" className="text-[13px] font-medium text-[#6e6680]">From</Label>
        <Input id="range-from" type="date" value={from} max={to || today} aria-invalid={problem ? true : undefined}
          onChange={(event) => change(event.target.value, to)} className="h-9 w-40" />
        <Label htmlFor="range-to" className="text-[13px] font-medium text-[#6e6680]">To</Label>
        <Input id="range-to" type="date" value={to} min={from || undefined} max={today} aria-invalid={problem ? true : undefined}
          onChange={(event) => change(from, event.target.value)} className="h-9 w-40" />
      </div>
      <p role={problem ? "alert" : undefined} className={problem ? "text-xs text-destructive" : "text-xs text-[#6e6680]"}>
        {problem ?? (empty ? "Every date. Pick From and To to narrow it." : "Both dates are included, in Philippine time.")}
      </p>
    </div>
  );
}
