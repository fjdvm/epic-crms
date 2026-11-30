"use client";

import dynamic from "next/dynamic";
import { useRouter } from "next/navigation";
import { Loader2, RefreshCw } from "lucide-react";
import { useState } from "react";

import { useTrackedTransition } from "@/hooks/use-loading-bar";

import { Button } from "@/components/ui/button";
import type { DeliveryMapPins } from "@/components/map/delivery-map";
import { formatPesos } from "@/features/customer-profiles/format";

import { recordCodCash } from "./actions";

const DeliveryMap = dynamic(() => import("@/components/map/delivery-map").then((m) => m.DeliveryMap), {
  ssr: false,
  loading: () => <div className="h-full min-h-[320px] w-full animate-pulse rounded-xl border border-[#e6e1ee] bg-[#efebf4]" />,
});

export function DeliveryMapPanel({ pins, label }: { pins: DeliveryMapPins; label: string }) {
  return <DeliveryMap pins={pins} label={label} />;
}

/**
 * Asks Lalamove again for the rider's position. Lalamove sends no location events and CREOMS never polls, so a person
 * clicks this; the page re-reads on the server and the button spins until it has.
 */
export function RefreshLocation() {
  const router = useRouter();
  const [pending, start] = useTrackedTransition();
  return (
    <Button type="button" variant="outline" size="sm" disabled={pending} onClick={() => start(() => router.refresh())}>
      {pending ? <Loader2 aria-hidden className="size-4 animate-spin" /> : <RefreshCw aria-hidden className="size-4" />}
      {pending ? "Refreshing…" : "Refresh location"}
    </Button>
  );
}

/**
 * Records the cash a rider handed over for a Cash on Delivery Order that Lalamove delivered. It moves money, so it is never
 * optimistic: the button spins at once and the page changes only when the store has saved it.
 */
export function RecordCash({ orderId, total }: { orderId: number; total: number }) {
  const router = useRouter();
  const [pending, start] = useTrackedTransition();
  const [confirming, setConfirming] = useState(false);
  const [refusal, setRefusal] = useState<string | null>(null);

  if (!confirming) {
    return (
      <Button type="button" size="sm" onClick={() => { setRefusal(null); setConfirming(true); }}>
        Record cash collected
      </Button>
    );
  }
  return (
    <div className="space-y-2 rounded-lg border border-[#e6e1ee] bg-[#faf8fc] p-3">
      <p className="text-sm text-[#1f1a2e]">Record {formatPesos(total)} collected from the rider for Order #{orderId}?</p>
      {refusal && <p role="alert" className="text-sm text-[#9a3412]">{refusal}</p>}
      <div className="flex gap-2">
        <Button type="button" size="sm" disabled={pending} onClick={() => start(async () => {
          const result = await recordCodCash(orderId, total);
          if (!result.ok) { setRefusal(result.reason); return; }
          setConfirming(false);
          router.refresh();
        })}>
          {pending && <Loader2 aria-hidden className="size-4 animate-spin" />}
          {pending ? "Recording…" : `Record ${formatPesos(total)}`}
        </Button>
        <Button type="button" size="sm" variant="ghost" disabled={pending} onClick={() => setConfirming(false)}>Cancel</Button>
      </div>
    </div>
  );
}
