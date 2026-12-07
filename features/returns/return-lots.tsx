"use client";

import { useState } from "react";
import { Loader2 } from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { formatDate } from "@/features/customer-profiles/format";
import type { ShopRole } from "@/lib/portal/roles";
import type { ReturnLotCheck } from "@/lib/storefront";

import { retryReturnWriteOff } from "./lot-actions";
import type { ReturnItem, ReturnStatus } from "./returns";

const IMS_URL = (process.env.NEXT_PUBLIC_IMS_URL ?? "https://br-sims.vercel.app/").replace(/\/?$/, "/");

/** What IMS says about one lot code, in plain words. `undefined` while it is still being checked. */
export function LotCheckBadge({ check }: { check: ReturnLotCheck | undefined | null }) {
  if (check === undefined) return <span className="inline-flex items-center gap-1 text-xs text-[#6e6680]"><Loader2 className="size-3 animate-spin" aria-hidden />Checking IMS…</span>;
  if (check === null || check.result === "unavailable") return <Badge variant="outline">IMS not reachable</Badge>;
  if (check.result === "missing") return <Badge variant="outline">No lot code</Badge>;
  if (check.result === "not-found") return <Badge variant="destructive">Not found in IMS</Badge>;
  if (check.result === "other-product") return <Badge variant="destructive">Different product</Badge>;
  return (
    <Badge variant="secondary" className="bg-[#e8f5ec] text-[#166534]">
      Found in IMS{check.expiryDate ? ` · exp ${formatDate(new Date(`${check.expiryDate}T00:00:00+08:00`))}` : ""}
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
 * already rejected the Return automatically (owner's decision, 2026-12-08). Retrying the write-off is a Manager's and waits for IMS.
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
      <Table>
        <TableHeader>
          <TableRow>
            <TableHead>Product</TableHead>
            <TableHead>Lot code</TableHead>
            <TableHead>In IMS</TableHead>
            <TableHead className="pr-0">Stock write-off</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {items.map((item) => {
            const check = checks === undefined ? undefined : checks?.find((c) => c.orderLineId === item.orderLineId) ?? null;
            return (
              <TableRow key={item.orderLineId}>
                <TableCell>{item.product} · {item.size}</TableCell>
                <TableCell className="font-mono">{item.lotCode ?? "–"}</TableCell>
                <TableCell><LotCheckBadge check={check} /></TableCell>
                <TableCell className="pr-0"><WriteOffStatus item={item} /></TableCell>
              </TableRow>
            );
          })}
        </TableBody>
      </Table>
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
        The Customer read each lot code off the label; only they enter it. A code IMS does not have, or that belongs to another product, rejects the request automatically. If the refund is approved, IMS gets a Stock Write-Off for that lot; if it is rejected, nothing changes in IMS.
      </p>
    </div>
  );
}
