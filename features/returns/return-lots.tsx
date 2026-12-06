"use client";

import { useState } from "react";
import { Loader2 } from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { useTrackedTransition } from "@/hooks/use-loading-bar";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { formatDate } from "@/features/customer-profiles/format";
import type { ShopRole } from "@/lib/portal/roles";
import type { ReturnLotCheck } from "@/lib/storefront";

import { changeLotCode, retryReturnWriteOff } from "./lot-actions";
import type { ReturnItem, ReturnStatus } from "./returns";

/** Statuses whose lot codes Staff may still correct: before a decision, and on a refunded Return until its write-off is sent. */
const EDITABLE: ReturnStatus[] = ["requested", "approved", "goods received", "refunded"];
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
 * after the refund. Correcting a code is easy to undo, so it shows at once and rolls back with the reason if refused.
 * Retrying the write-off is a Manager's and waits for IMS.
 */
export function ReturnLots({ id, status, items, checks, role }: {
  id: number; status: ReturnStatus; items: ReturnItem[]; checks: ReturnLotCheck[] | null | undefined; role?: ShopRole | null;
}) {
  const [codes, setCodes] = useState<Record<number, string | null>>(() => Object.fromEntries(items.map((item) => [item.orderLineId, item.lotCode ?? null])));
  const [editing, setEditing] = useState<number | null>(null);
  const [draft, setDraft] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [changed, setChanged] = useState<Set<number>>(new Set());
  const [, startTransition] = useTrackedTransition();
  const [retrying, setRetrying] = useState(false);
  const [retryMessage, setRetryMessage] = useState<string | null>(null);
  const canWork = role === "staff" || role === "manager";
  const failed = items.some((item) => item.imsWriteOff?.state === "failed");

  function save(orderLineId: number) {
    const before = codes[orderLineId] ?? null;
    const next = draft.trim().toUpperCase();
    setEditing(null);
    if (!next || next === before) return;
    setError(null);
    setCodes((current) => ({ ...current, [orderLineId]: next }));
    setChanged((current) => new Set(current).add(orderLineId));
    startTransition(async () => {
      const result = await changeLotCode(id, orderLineId, next);
      if (!result.ok) {
        setCodes((current) => ({ ...current, [orderLineId]: before }));
        setChanged((current) => { const copy = new Set(current); copy.delete(orderLineId); return copy; });
        setError(`The lot code was not changed: ${result.reason}`);
      }
    });
  }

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
            const code = codes[item.orderLineId];
            const locked = item.imsWriteOff?.state === "sent" || Boolean(item.writtenOffAt) || !EDITABLE.includes(status);
            const check = changed.has(item.orderLineId) ? undefined : checks === undefined ? undefined : checks?.find((c) => c.orderLineId === item.orderLineId) ?? null;
            return (
              <TableRow key={item.orderLineId}>
                <TableCell>{item.product} · {item.size}</TableCell>
                <TableCell>
                  {editing === item.orderLineId ? (
                    <form className="flex items-center gap-2" onSubmit={(event) => { event.preventDefault(); save(item.orderLineId); }}>
                      <Input aria-label={`Lot code for ${item.product}`} autoFocus className="h-8 w-40 font-mono uppercase" maxLength={60}
                        value={draft} onChange={(event) => setDraft(event.target.value)} />
                      <Button size="sm" type="submit">Save</Button>
                      <Button size="sm" type="button" variant="ghost" onClick={() => setEditing(null)}>Cancel</Button>
                    </form>
                  ) : (
                    <span className="flex items-center gap-2">
                      <span className="font-mono">{code ?? "–"}</span>
                      {canWork && !locked && (
                        <Button size="sm" variant="ghost" className="h-7 px-2 text-[#5b2a86]" onClick={() => { setDraft(code ?? ""); setEditing(item.orderLineId); }}>
                          Edit
                        </Button>
                      )}
                    </span>
                  )}
                </TableCell>
                <TableCell>
                  {changed.has(item.orderLineId)
                    ? <span className="text-xs text-[#6e6680]">Changed · checked again on reload</span>
                    : <LotCheckBadge check={check} />}
                </TableCell>
                <TableCell className="pr-0"><WriteOffStatus item={item} /></TableCell>
              </TableRow>
            );
          })}
        </TableBody>
      </Table>
      {error && <p role="alert" className="text-sm text-[#9a3412]">{error}</p>}
      {failed && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg bg-[#fff7ed] px-3 py-2.5 text-sm text-[#9a3412]">
          <span>The refund stands, but IMS has no Stock Write-Off yet. Fix the lot code if it is wrong, then retry.</span>
          {role === "manager"
            ? <Button size="sm" onClick={retry} disabled={retrying}>{retrying && <Loader2 className="size-4 animate-spin" aria-hidden />}Retry write-off</Button>
            : <span className="text-xs">A Manager can retry the write-off.</span>}
        </div>
      )}
      {retryMessage && <p role="alert" className="text-sm text-[#9a3412]">{retryMessage}</p>}
      <p className="text-xs text-[#6e6680]">
        The Customer read each lot code off the label. If the refund is approved, IMS gets a Stock Write-Off for that lot; if it is rejected, nothing changes in IMS.
      </p>
    </div>
  );
}
