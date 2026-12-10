"use client";

import { useState } from "react";
import { Loader2 } from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { formatDate } from "@/features/customer-profiles/format";
import type { ShopRole } from "@/lib/portal/roles";
import type { ReturnLotCheck } from "@/lib/storefront";

import { retryReturnWriteOff } from "./lot-actions";
import type { ReturnItem, ReturnStatus } from "./returns";

const IMS_URL = (process.env.NEXT_PUBLIC_IMS_URL ?? "https://ims.brenraphaels.tech/").replace(/\/?$/, "/");

const labelDate = (day: string) => formatDate(new Date(`${day.slice(0, 10)}T00:00:00+08:00`));

/** What IMS says about one lot code, in plain words. `undefined` while it is still being checked. */
export function LotCheckBadge({ check }: { check: ReturnLotCheck | undefined | null }) {
  if (check === undefined) return <span className="inline-flex items-center gap-1 text-xs text-[#6e6680]"><Loader2 className="size-3 animate-spin" aria-hidden />Checking IMS…</span>;
  if (check === null || check.result === "unavailable") return <Badge variant="outline">IMS not reachable</Badge>;
  if (check.result === "missing") return <Badge variant="outline">No lot code</Badge>;
  if (check.result === "not-found") return <Badge variant="destructive">Not found in IMS</Badge>;
  if (check.result === "other-product") return <Badge variant="destructive">Different product</Badge>;
  if (check.result === "expiry-mismatch") {
    return (
      <Badge variant="destructive">
        Expiry does not match IMS{check.customerExpiryDate ? ` · Customer ${labelDate(check.customerExpiryDate)}` : ""}{check.expiryDate ? ` · IMS ${labelDate(check.expiryDate)}` : ""}
      </Badge>
    );
  }
  if (check.result !== "found") return <Badge variant="outline">IMS not reachable</Badge>;
  const matches = Boolean(check.expiryDate && check.customerExpiryDate);
  return (
    <Badge variant="secondary" className="bg-[#e8f5ec] text-[#166534]">
      Found in IMS{check.expiryDate ? ` · exp ${labelDate(check.expiryDate)}` : ""}{matches ? " · matches" : ""}
    </Badge>
  );
}

function WriteOffStatus({ item }: { item: ReturnItem }) {
  const writeOff = item.imsWriteOff;
  if (!writeOff) return <span className="text-[#6e6680]">–</span>;
  if (writeOff.state === "sent") {
    return (
      <a className="text-[#5b2a86] underline-offset-2 hover:underline" href={`${IMS_URL}inventory`} target="_blank" rel="noreferrer">
        {writeOff.number} · Pending in IMS
      </a>
    );
  }
  return <span className="text-[#9a3412]">Not sent: {writeOff.error ?? "IMS did not answer."}</span>;
}

/**
 * Each returned item's lot code (owner's decision, 2026-12-06): whether it exists in IMS, and the IMS Stock Write-Off opened
 * after the refund. Only the Customer enters lot codes; nobody in CREOMS changes them, and a code IMS does not know has
 * already rejected the Return automatically (owner's decision, 2026-12-08), as has an expiry date matching none of the
 * Return's lots in IMS (owner's decision, 2026-12-11). Retrying the write-off is a Manager's and waits for IMS.
 */
export function ReturnLots({ id, items, checks, role }: {
  id: number; status: ReturnStatus; items: ReturnItem[]; checks: ReturnLotCheck[] | null | undefined; role?: ShopRole | null;
}) {
  const [retrying, setRetrying] = useState(false);
  const [retryMessage, setRetryMessage] = useState<string | null>(null);
  const failed = items.some((item) => item.imsWriteOff?.state === "failed");

  async function retry() {
    setRetrying(true);
    setRetryMessage(null);
    const result = await retryReturnWriteOff(id);
    setRetrying(false);
    if (!result.ok) setRetryMessage(result.reason);
    else if (result.items.some((item) => item.state === "failed")) setRetryMessage(result.items.find((item) => item.error)?.error ?? "IMS refused the write-off.");
  }

  return (
    <div className="space-y-3">
      <ul className="space-y-2">
        {items.map((item) => {
          const check = checks === undefined ? undefined : checks?.find((c) => c.orderLineId === item.orderLineId) ?? null;
          return (
            <li key={item.orderLineId} data-lot-row className="space-y-2 rounded-lg border border-[#e6e1ee] p-3 text-sm text-[#1f1a2e]">
              <div className="flex items-start justify-between gap-3">
                <p className="min-w-0 font-medium">{item.product} · {item.size}</p>
                <span className="shrink-0"><LotCheckBadge check={check} /></span>
              </div>
              <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
                <span className="inline-flex items-center gap-2 rounded-md bg-[#faf9fc] px-2 py-1">
                  <span className="text-xs text-[#6e6680]">Lot</span>
                  <span className="font-mono">{item.lotCode ?? "–"}</span>
                </span>
                {item.imsWriteOff && (
                  <span className="inline-flex min-w-0 items-center gap-1 text-xs">
                    <span className="text-[#6e6680]">Write-off:</span>
                    <WriteOffStatus item={item} />
                  </span>
                )}
              </div>
            </li>
          );
        })}
      </ul>
      {failed && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg bg-[#fff7ed] px-3 py-2.5 text-sm text-[#9a3412]">
          <span>The refund stands, but IMS has no Stock Write-Off yet. Retry it, or record the loss in IMS by hand.</span>
          {role === "manager"
            ? <Button size="sm" onClick={retry} disabled={retrying}>{retrying && <Loader2 className="size-4 animate-spin" aria-hidden />}Retry write-off</Button>
            : <span className="text-xs">A Manager can retry the write-off.</span>}
        </div>
      )}
      {retryMessage && <p role="alert" className="text-sm text-[#9a3412]">{retryMessage}</p>}
      <p className="text-xs text-[#6e6680]">
        Only the Customer enters lot codes and the expiry date, read off the label. A code IMS does not have, or an expiry date that matches none of the lots in IMS, rejects the request automatically; an approved refund opens a Stock Write-Off in IMS.
      </p>
    </div>
  );
}
