"use client";

import { CharCount } from "@/components/ui/char-count";
import Link from "next/link";
import { useOptimistic, useState } from "react";

import { EmptyState } from "@/components/shared/empty-state";
import { ListToolbar, SearchBox } from "@/components/shared/table-controls/table-toolbar";
import { StatusTabs } from "@/components/shared/status-tabs";
import { ABOVE_ROW_LINK, CLICKABLE_ROW, RowLink } from "@/components/shared/row-link";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { FilterMenu } from "@/components/shared/table-controls/filter-menu";
import { PRIORITY_SORT, SortMenu, useSortState } from "@/components/shared/table-controls/sort-menu";
import { OrderActionDialog } from "@/features/orders/action-dialog";

import { decideApproval } from "./actions";
import {
  actionLabel, ago, APPROVAL_SORT_OPTIONS, matchesApprovalSearch, sortApprovals, inTab, isMoneyDecision, kindOf, KINDS, KIND_LABELS, pesos, stepFor, summarize, targetOf, waitingLabel, WAITING,
  type ApprovalKind, type ApprovalTab, type ApprovalView, type KindFilter,
} from "./view";

const TABS: [ApprovalTab, string][] = [["waiting", "Waiting"], ["approved", "Approved"], ["declined", "Declined"], ["all", "All"]];

function Decide({ request, onOptimistic }: { request: ApprovalView; onOptimistic: (status: string) => void }) {
  const [reason, setReason] = useState("");
  const label = `${actionLabel(request.action)} · ${targetOf(request).label}`;
  const owner = request.module ?? "Returns";
  const money = isMoneyDecision(request.action);
  // Money decisions are never optimistic: they wait for the server behind a spinner.

  return (
    <div className="flex shrink-0 gap-2">
      <OrderActionDialog
        trigger="Decline" tone="destructive" triggerClassName="px-2.5 py-1.5 text-[13px]"
        title={`Decline ${label}?`} description={`${request.requesterName} sees your reason right away.`}
        confirm="Decline request" busy="Declining…" keepLabel="Keep request" disabled={!reason.trim()}
        run={() => decideApproval(owner, request.id, "decline", reason)} successMessage="Request declined."
        onOptimistic={() => onOptimistic("declined")}
      >
        <div className="space-y-1.5">
          <Label required htmlFor={`decline-${request.id}`} className="text-[13px] font-medium">Reason</Label>
          <Textarea maxLength={1000} id={`decline-${request.id}`} aria-required value={reason} onChange={e => setReason(e.target.value)} placeholder="Why this is declined" />
          <CharCount value={reason} max={1000} />
        </div>
      </OrderActionDialog>
      <OrderActionDialog
        trigger="Approve" triggerClassName="px-2.5 py-1.5 text-[13px]"
        title={`Approve ${label}?`}
        description={money ? `${pesos(request.amountInCentavos)} is paid or written off once this is approved. Your name and the time are recorded.` : "Your name and the time are recorded."}
        confirm="Approve request" busy="Approving…"
        run={() => decideApproval(owner, request.id, "approve")} successMessage="Request approved."
        onOptimistic={money ? undefined : () => onOptimistic("approved")}
      />
    </div>
  );
}

/** The Manager's list of requests (CEO, VP and Admin are Manager-level). */
export function ApprovalsList({ requests, role, now, initialKind = "all" }: { requests: ApprovalView[]; role: "manager" | "staff" | null; now: number; initialKind?: KindFilter }) {
  const [tab, setTab] = useState<ApprovalTab>("waiting");
  const [kinds, setKinds] = useState<string[]>(initialKind === "all" ? [] : [initialKind]);
  const [requesters, setRequesters] = useState<string[]>([]);
  const [query, setQuery] = useState("");
  const { sort, setSort, defaultSort } = useSortState(PRIORITY_SORT);
  const [shown, setStatus] = useOptimistic(requests, (current, change: { id: string; status: string }) =>
    current.map(r => (r.id === change.id ? { ...r, status: change.status } : r)));
  const stats = summarize(shown, now);
  const inStatus = shown.filter(r => inTab(r.status, tab) && matchesApprovalSearch(r, query));
  const visible = sortApprovals(inStatus, sort).filter(r =>
    (kinds.length === 0 || kinds.includes(kindOf(r.action))) && (requesters.length === 0 || requesters.includes(r.requesterName)));
  const requesterNames = [...new Set(shown.map(r => r.requesterName).filter(Boolean))].sort((a, b) => a.localeCompare(b));
  const countOf = (k: ApprovalKind) => inStatus.filter(r => kindOf(r.action) === k).length;
  // Only the types with something in this status tab get a heading, in a fixed order.
  const groups = KINDS.map(k => [k, visible.filter(r => kindOf(r.action) === k)] as const).filter(([, rows]) => rows.length > 0);

  return (
    <div className="flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto px-4 py-7 sm:px-8">
      <div className="space-y-1 leading-[normal]">
        <h1 className="text-2xl font-semibold text-[#18181b]">Approvals</h1>
        <p className="text-sm text-[#71717a]">Everything waiting for a person: escalated tickets, refunds, payments, cancellations, write-offs and returns.</p>
      </div>
      <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
        {[["Waiting", String(stats.waiting), stats.oldest ? `Oldest ${stats.oldest.replace(" ago", "")}` : "Nothing waiting"],
          ["Money at stake", pesos(stats.money), "Refunds and write-offs"],
          ["Approved today", String(stats.approvedToday), ""], ["Declined today", String(stats.declinedToday), "With a reason sent back"]].map(([title, value, note]) => (
          <div key={title} className="rounded-xl border border-[#e6e1ee] bg-white px-4 py-4">
            <p className="text-[13px] font-medium text-[#71717a]">{title}</p>
            <p className="text-2xl font-semibold text-[#18181b]">{value}</p>
            <p className="text-xs text-[#71717a]">{note}</p>
          </div>
        ))}
      </div>
      <ListToolbar
        label="Search, filter and sort requests"
        search={<SearchBox label="Search requests" placeholder="Ticket, Order or Return no., requester or reason" value={query} onChange={setQuery} />}
      >
        <FilterMenu
          groups={[
            { key: "kind", label: "Type", options: KINDS.map(k => ({ value: k, label: `${KIND_LABELS[k]} (${countOf(k)})` })), selected: kinds },
            { key: "requester", label: "Requested by", options: requesterNames.map(n => ({ value: n, label: n })), selected: requesters },
          ]}
          onChange={(key, values) => (key === "kind" ? setKinds(values) : setRequesters(values))}
          onClear={() => { setKinds([]); setRequesters([]); }}
        />
        <SortMenu options={APPROVAL_SORT_OPTIONS} value={sort} defaultSort={defaultSort} onChange={setSort} />
      </ListToolbar>
      <StatusTabs label="Request status" active={tab} onSelect={setTab}
        tabs={TABS.map(([key, label]) => ({ key, label, count: key === "waiting" && stats.waiting > 0 ? stats.waiting : undefined }))}
      />
      {groups.length === 0 && <EmptyState title="No requests here." description="Nothing in this view. Try another status, another search or fewer filters." />}
      {groups.map(([group, rows]) => (
        <section key={group} aria-label={KIND_LABELS[group]} className="space-y-2.5">
          <h2 className="text-[13px] font-semibold uppercase tracking-wide text-[#71717a]">{KIND_LABELS[group]} · {rows.length}</h2>
          <ul className="space-y-3">
            {rows.map(request => {
              const step = stepFor(role, request.status);
              const target = targetOf(request);
              const escalation = request.action === "escalation";

              return (
                <li key={request.id} className={`${CLICKABLE_ROW} space-y-2.5 rounded-xl border border-[#e6e1ee] bg-white px-4 py-3.5`}>
                  <div className="flex items-center gap-2.5">
                    <div className="min-w-0 flex-1">
                      <p className="text-sm font-semibold text-[#18181b]">{actionLabel(request.action)} · <RowLink className="text-[#5b2a86]" href={target.href}>{target.label}</RowLink></p>
                      <p className="text-xs text-[#71717a]">From {request.requesterName} · {ago(request.requestedAt, now)} · {KIND_LABELS[kindOf(request.action)].replace(/s$/, "")}</p>
                    </div>
                    {!escalation && <p className="text-base font-semibold text-[#18181b]">{pesos(request.amountInCentavos)}</p>}
                  </div>
                  <div className="flex items-center gap-2">
                    <p className="min-w-0 flex-1 text-xs text-[#71717a]">{`“${request.reason}”`}</p>
                    {/* A Manager takes an escalated Ticket or sends it back on the Ticket, where the conversation is. */}
                    {escalation && (request.status === "waiting-escalation"
                      ? <Link href={target.href} prefetch className="relative z-10 shrink-0 rounded-lg bg-[#5b2a86] px-3.5 py-[7px] text-sm font-medium text-white">Open Ticket</Link>
                      : <Link href={target.href} prefetch className="relative z-10 shrink-0 rounded-lg border border-[#e4e4e7] bg-white px-3.5 py-[7px] text-sm font-medium text-[#18181b]">View</Link>)}
                    {step && request.requesterId && request.action !== "return.decide" && request.action !== "return.reopen" && <span className={ABOVE_ROW_LINK}><Decide request={request} onOptimistic={status => setStatus({ id: request.id, status })} /></span>}
                    {/* The Manager picks a Return's outcome on the Return itself, where the evidence is. */}
                    {step && request.action === "return.decide" && <Link href={target.href} prefetch className="relative z-10 shrink-0 rounded-lg bg-[#5b2a86] px-3.5 py-[7px] text-sm font-medium text-white">Open Return to decide</Link>}
                    {step && request.action === "return.reopen" && <Link href={target.href} prefetch className="relative z-10 shrink-0 rounded-lg bg-[#5b2a86] px-3.5 py-[7px] text-sm font-medium text-white">Open Return to review</Link>}
                    {!step && !escalation && WAITING.includes(request.status) && <span className="text-xs font-medium text-[#b45309]">{waitingLabel(request.status)}</span>}
                    {request.status === "declined" && <span className="text-xs text-[#9a3412]">{escalation ? request.declineReason : `Declined${request.declineReason ? `: ${request.declineReason}` : ""}`}</span>}
                    {!WAITING.includes(request.status) && request.status !== "declined" && <span className="text-xs text-[#1e6b3a]">{escalation ? "Taken" : request.action === "return.decide" ? "Decided" : request.action === "return.reopen" ? "Reopened" : "Approved"}{request.ceoName ? ` by ${request.ceoName}` : request.managerName ? ` by ${request.managerName}` : ""}</span>}
                  </div>
                </li>
              );
            })}
          </ul>
        </section>
      ))}
    </div>
  );
}
