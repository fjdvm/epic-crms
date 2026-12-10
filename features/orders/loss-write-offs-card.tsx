"use client";

import { useState } from "react";
import { Loader2 } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { CARD, CARD_TITLE } from "@/features/tickets/ticket-detail";
import type { ShopRole } from "@/lib/portal/roles";
import type { LossWriteOffItem } from "@/lib/storefront";

import { retryLossWriteOff } from "./loss-write-off-actions";

const IMS_URL = (process.env.NEXT_PUBLIC_IMS_URL ?? "https://ims.brenraphaels.tech/").replace(/\/?$/, "/");

function State({ item }: { item: LossWriteOffItem }) {
  if (item.state === "sent") {
    return (
      <a className="text-[#5b2a86] underline-offset-2 hover:underline" href={`${IMS_URL}inventory`} target="_blank" rel="noreferrer">
        {item.number} · Pending in IMS
      </a>
    );
  }
  if (item.state === "pending") return <span className="text-[#8a5a00]">Sending to IMS…</span>;
  return <span className="text-[#9a3412]">Failed: {item.error ?? "IMS did not answer."}</span>;
}

/**
 * The company loss in IMS for a cancelled Order's written-off goods (owner's decision, 2026-12-07): one Stock Write-Off per
 * line, pending, sent or failed. The refund never depends on it. Retry waits for IMS (a Manager's, never optimistic).
 */
export function LossWriteOffsCard({ orderId, items: initial, role }: { orderId: number; items: readonly LossWriteOffItem[]; role?: ShopRole | null }) {
  const [items, setItems] = useState(initial);
  const [retrying, setRetrying] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const unsent = items.some((item) => item.state !== "sent");

  async function retry() {
    setRetrying(true);
    setMessage(null);
    const result = await retryLossWriteOff(orderId);
    setRetrying(false);
    if (!result.ok) { setMessage(result.reason); return; }
    setItems(result.items);
    const failed = result.items.find((item) => item.state !== "sent");
    if (failed) setMessage(failed.error ?? "IMS refused the write-off.");
  }

  return (
    <section className={CARD} aria-label="Company loss in IMS">
      <h2 className={CARD_TITLE}>Company loss in IMS</h2>
      <Table>
        <TableHeader>
          <TableRow>
            <TableHead>Product</TableHead>
            <TableHead align="right">Qty</TableHead>
            <TableHead className="pl-4 pr-0">Stock write-off</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {items.map((item, i) => (
            <TableRow key={`${item.orderLineId ?? "line"}-${i}`}>
              <TableCell>{item.productName}</TableCell>
              <TableCell align="right">{item.quantity}</TableCell>
              <TableCell className="pl-4 pr-0"><State item={item} /></TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
      {unsent && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg bg-[#fff7ed] px-3 py-2.5 text-sm text-[#9a3412]">
          <span>The refund stands, but IMS has no Stock Write-Off for every line yet.</span>
          {role === "manager"
            ? <Button size="sm" onClick={retry} disabled={retrying}>{retrying && <Loader2 className="size-4 animate-spin" aria-hidden />}Retry write-off</Button>
            : <span className="text-xs">A Manager can retry the write-off.</span>}
        </div>
      )}
      {message && <p role="alert" className="text-sm text-[#9a3412]">{message}</p>}
      <p className="text-xs text-[#6e6680]">These goods were refunded and cannot be sold again, so IMS holds them for a write-off approval.</p>
    </section>
  );
}
