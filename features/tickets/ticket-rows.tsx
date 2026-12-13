"use client";

import { TABLE_HEAD_ROW, TABLE_ROW, TABLE_CLICKABLE_ROW } from "@/components/ui/table";
import Link from "next/link";
import { useCallback, useEffect, useState } from "react";

import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Button } from "@/components/ui/button";
import { Sheet, SheetClose, SheetContent, SheetDescription, SheetFooter, SheetTitle } from "@/components/ui/sheet";
import { cn } from "@/lib/utils";

import { CELL, COLUMNS, HEAD, ROW } from "./ticket-layout";
import { StateSortHeader, stateAriaSort, TableSortMenu, useTableState } from "@/components/shared/table-controls/use-table-state";
import { PRIORITY_SORT } from "@/components/shared/table-controls/sort-menu";
import type { ColumnDef } from "@/lib/table/sort-filter";
import { ClaimProvider, useClaim } from "./claim";
import { listTicketNotes, type TicketNote } from "./actions";
import { ClaimFromButton, EscalateDialog, EscalationManagerButtons } from "./escalate-ui";
import { ReassignTicketDialog } from "./reassign-dialog";
import { NoteBox, NotesProvider } from "./notes";
import { PILL, Pill, PRIORITY_LABELS, PRIORITY_PILLS } from "./pill";
import { describeClock, type Clock } from "./service-level";
import type { AssignableStaff } from "./staffs";
import type { TicketRow } from "./tickets";
import { StickyNote, UserRound } from "lucide-react";
import { AssignSuggestion } from "./assign-suggestion";
import { suggestedReason, type AssigneeSuggestion } from "./assign-suggest-view";
import { initials } from "./initials";

export interface RowsViewer {
  id: string;
  name: string;
  /** Staff only claim themselves; a Manager (Admin included) assigns anyone. */
  role: "staff" | "manager" | null;
}

function ServiceCell({ clock }: { clock: Clock }) {
  const tone =
    clock.state === "missed" ? "text-[#b91c1c]"
    : clock.state === "breaching" ? "text-[#b45309]"
    : clock.state === "met" ? "text-[#15803d]"
    : "text-[#6e6680]";

  return <span className={cn("font-medium", tone)}>{describeClock(clock)}</span>;
}

/** The word the Status pill shows. */
function statusText(row: TicketRow): string {
  if (row.status === "resolved") return "Resolved";
  if (row.status === "completed") return "Completed";
  if (row.overdue) return "Overdue";
  if (row.waiting) return "Waiting";
  return "Open";
}

function StatusPill({ row }: { row: TicketRow }) {
  if (row.status === "resolved") return <Pill className={PILL.green}>Resolved</Pill>;
  if (row.status === "completed") return <Pill className={PILL.green}>Completed</Pill>;
  if (row.overdue) return <Pill className={PILL.red}>Overdue</Pill>;
  if (row.waiting) return <Pill className={PILL.amber}>Waiting</Pill>;

  return <Pill className={PILL.red}>Open</Pill>;
}

function activityLabel(row: TicketRow): { dot: string; text: string } {
  if (row.status === "completed" || row.status === "resolved") return { dot: "bg-[#6e6680]", text: "Closed" };
  if (row.status === "on_hold") return { dot: "bg-[#b45309]", text: "On hold" };
  if (row.waiting) return { dot: "bg-[#15803d]", text: "Awaiting customer response" };

  return { dot: "bg-[#b91c1c]", text: row.claimedById === null ? "Unread" : "Customer replied" };
}

function ago(at: Date, now: number): string {
  const minutes = Math.max(0, Math.floor((now - new Date(at).getTime()) / 60000));
  if (minutes < 1) return "just now";
  if (minutes < 60) return `${minutes} mins ago`;
  if (minutes < 24 * 60) return `${Math.floor(minutes / 60)} hours ago`;

  return `${Math.floor(minutes / (24 * 60))} days ago`;
}

/** Whether the viewer may open this Ticket's Conversation: Staff only their own or unclaimed ones, everyone else any. */
export function canOpenConversation(row: TicketRow, viewer: RowsViewer): boolean {
  if (viewer.role === null) return false;
  if (viewer.role !== "staff") return true;
  if (row.status !== "open" && row.status !== "on_hold") return false;

  return row.claimedById === null || row.claimedById === viewer.id;
}

/** Internal notes on the open Ticket, read when the drawer opens and after each note is saved; never on a timer. */
function DrawerNotes({ ticketId, canNote, refreshKey }: { ticketId: number; canNote: boolean; refreshKey: number }) {
  const [notes, setNotes] = useState<TicketNote[] | null>(null);
  const [failed, setFailed] = useState<string | null>(null);

  useEffect(() => {
    let live = true;
    listTicketNotes(ticketId).then((r) => {
      if (!live) return;
      setFailed(r.ok ? null : r.reason === "forbidden" ? "These notes belong to a Ticket another teammate holds." : "Notes could not be loaded.");
      if (r.ok) setNotes(r.notes);
    }).catch(() => { if (live) setFailed("Notes could not be loaded."); });

    return () => { live = false; };
  }, [ticketId, refreshKey]);

  return (
    <section aria-label="Internal notes" className="flex flex-col gap-2">
      <h3 className={SECTION_HEADING}>
        Internal notes{notes && notes.length > 0 && <span className="ml-1.5 rounded-full bg-[#f0edf4] px-1.5 text-[11px] text-[#6e6680]">{notes.length}</span>}
      </h3>
      {notes === null && failed === null && <p className="text-sm text-[#6e6680]">Loading notes…</p>}
      {failed && <p className="text-sm text-[#9a3412]">{failed}</p>}
      {notes?.length === 0 && <p className="flex items-center gap-1.5 text-sm text-[#6e6680]"><StickyNote aria-hidden className="size-3.5" />No notes yet. Only the team sees them.</p>}
      {notes && notes.length > 0 && (
        <ul className="flex flex-col gap-2">
          {notes.map((n) => (
            <li key={n.id} className="rounded-lg border border-dashed border-[#e0c97a] bg-[#fff8e1] p-2 text-sm">
              <p className="text-xs text-[#7a5b00]">{n.authorName} · {new Date(n.at).toLocaleString()}</p>
              <p className="whitespace-pre-wrap">{n.body}</p>
            </li>
          ))}
        </ul>
      )}
      {canNote && <div><NoteBox /></div>}
    </section>
  );
}

const SECTION_HEADING = "flex items-center text-xs font-semibold uppercase tracking-wide text-[#6e6680]";
const OUTLINE_BUTTON = "rounded-lg border border-[#e6e1ee] bg-white px-3 py-1.5 text-sm font-medium text-[#1f1a2e] disabled:opacity-50";
const PRIMARY_BUTTON = "rounded-lg bg-[#5b2a86] px-3 py-1.5 text-sm font-medium text-white disabled:opacity-50";

/**
 * The list knows only that a Ticket is escalated, not why: enough for the drawer to offer Take ticket and Send back and
 * hide Escalate. The reason and note are on the Ticket page.
 */
const LISTED_ESCALATION = { reason: "service_level" as const, note: "", byName: "", at: "" };

function TicketDrawerBody({ row, viewer, staffs, now }: { row: TicketRow; viewer: RowsViewer; staffs: AssignableStaff[]; now: number }) {
  const server = row.claimedById === null ? null : { id: row.claimedById, name: row.claimedByName ?? row.claimedById };
  const [saved, setSaved] = useState(0);
  const bump = useCallback(() => setSaved((n) => n + 1), []);

  return (
    <ClaimProvider ticketId={row.id} claimer={server} viewer={{ id: viewer.id, name: viewer.name }} escalation={row.escalated ? LISTED_ESCALATION : null}>
      <NotesProvider ticketId={row.id} viewerName={viewer.name} onSaved={bump}>
        <TicketDrawerContent row={row} viewer={viewer} staffs={staffs} now={now} savedNotes={saved} />
      </NotesProvider>
    </ClaimProvider>
  );
}

/** Who holds the Ticket, the buttons to take or hand it on, and (for a Manager) Assign with an optional suggestion. */
function AssignmentCard({ row, viewer, staffs: everyone }: { row: TicketRow; viewer: RowsViewer; staffs: AssignableStaff[] }) {
  // Assign goes down to Staff only; a Manager reaches other Managers by Escalate (owner's decision, 2026-12-13).
  const staffs = everyone.filter((s) => s.role === "staff");
  const claim = useClaim();
  const manager = viewer.role === "manager";
  const open = row.status !== "completed";
  const [target, setTarget] = useState<{ staff: AssignableStaff; suggestion: AssigneeSuggestion | null } | null>(null);
  const name = claim.claimer?.name ?? null;

  const assignSuggested = (s: AssigneeSuggestion) => {
    const person = staffs.find((p) => p.id === s.suggestedId) ?? { id: s.suggestedId, name: s.suggestedName, role: s.suggestedRole, open: s.suggestedOpen };
    setTarget({ staff: person, suggestion: s });
  };

  return (
    <section aria-label="Assignment" className="flex flex-col gap-3 rounded-xl border border-[#e6e1ee] p-4">
      <div className="flex items-center justify-between gap-3">
        <div className="flex min-w-0 items-center gap-3">
          <span aria-hidden className={cn("flex size-9 shrink-0 items-center justify-center rounded-full text-xs font-semibold", name ? "bg-[#5b2a86] text-white" : "border border-dashed border-[#cfc6dc] text-[#8a8299]")}>
            {name ? initials(name) : <UserRound className="size-4" />}
          </span>
          <div className="min-w-0">
            <p className="text-xs text-[#6e6680]">Assigned to</p>
            <p className="truncate font-medium text-[#1f1a2e]">{name ?? "Unassigned"}</p>
          </div>
        </div>
      </div>

      {open && (
        <div className="flex flex-wrap gap-2">
          {claim.claimer === null && viewer.role !== null && (
            <button type="button" disabled={claim.pending} onClick={claim.claim} className={PRIMARY_BUTTON}>Claim</button>
          )}
          {manager && !claim.escalation && <ClaimFromButton ticketId={row.id} className={PRIMARY_BUTTON} />}
          {/* An escalated Ticket: a Manager takes it or sends it back, as on the Ticket page. */}
          {manager && <EscalationManagerButtons ticketId={row.id} />}
          {/* Reassign goes down to a Staff member, any held Ticket, a Manager's own included. */}
          {manager && claim.claimer !== null && <ReassignTicketDialog ticketId={row.id} />}
          {(claim.isClaimer || (manager && claim.claimer !== null)) && !claim.escalation && <EscalateDialog ticketId={row.id} />}
          {claim.isClaimer && !claim.escalation && (
            <button type="button" disabled={claim.pending} onClick={claim.release} className={OUTLINE_BUTTON}>Release</button>
          )}
        </div>
      )}

      {open && manager && (
        <div className="flex flex-col gap-2 border-t border-[#f0edf4] pt-3">
          {staffs.length === 0 && <p className="text-sm text-[#6e6680]">No one is available to assign.</p>}
          {/* An Unclaimed Ticket is assigned here; a held one is moved with Reassign above, which asks for a reason. */}
          {staffs.length > 0 && claim.claimer === null && (
            <Select
              value=""
              disabled={claim.pending}
              onValueChange={(id) => {
                const person = staffs.find((s) => s.id === id);
                setTarget(person ? { staff: person, suggestion: null } : null);
              }}
            >
              <SelectTrigger aria-label="Assign to" className="bg-white text-[#1f1a2e]">
                <SelectValue placeholder="Assign to a teammate" />
              </SelectTrigger>
              <SelectContent>
                {staffs.map((s) => (
                  <SelectItem key={s.id} value={s.id} disabled={claim.claimer?.id === s.id}>
                    {s.name} · {s.role === "manager" ? "Manager" : "Staff"} · {s.open} open
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          )}
          {target ? (
            <div role="alertdialog" aria-label="Confirm assign" className="flex flex-col gap-2 rounded-lg border border-[#e6e1ee] bg-[#fcfbfd] p-3 text-sm">
              <p>Assign TKT-{row.id} to {target.staff.name}?</p>
              <div className="flex gap-2">
                <button
                  type="button"
                  disabled={claim.pending}
                  onClick={() => {
                    const suggestion = target.suggestion;
                    claim.reassign(
                      { id: target.staff.id, name: target.staff.name },
                      suggestion && suggestion.suggestedId === target.staff.id ? suggestedReason(suggestion) : "",
                      undefined,
                      suggestion?.id ?? null,
                    );
                    setTarget(null);
                  }}
                  className={PRIMARY_BUTTON}
                >
                  Confirm
                </button>
                <button type="button" onClick={() => setTarget(null)} className={OUTLINE_BUTTON}>Cancel</button>
              </div>
            </div>
          ) : (
            staffs.length > 0 && <AssignSuggestion key={claim.claimer?.id ?? "none"} ticketId={row.id} assigneeId={claim.claimer?.id ?? null} disabled={claim.pending} onAssign={assignSuggested} />
          )}
        </div>
      )}

      {open && viewer.role === "staff" && claim.claimer !== null && !claim.isClaimer && (
        <p className="border-t border-[#f0edf4] pt-3 text-sm text-[#6e6680]">Request approval from a Manager to assign this Ticket to someone else.</p>
      )}
    </section>
  );
}

function TicketDrawerContent({ row, viewer, staffs, now, savedNotes }: { row: TicketRow; viewer: RowsViewer; staffs: AssignableStaff[]; now: number; savedNotes: number }) {
  const canWork = viewer.role === "staff" || viewer.role === "manager";

  return (
    <>
      <header className="flex shrink-0 flex-col gap-2 border-b border-[#f0edf4] pb-4">
        <SheetTitle className="text-lg font-semibold leading-snug text-[#1f1a2e]">
          (#{row.id}) {row.subject}
        </SheetTitle>
        <SheetDescription className="text-sm text-[#6e6680]">
          <span className="text-[#5b2a86]">{row.customerName}</span>
          {" · "}
          {row.orderId === null ? "No linked order" : <Link href={`/orders/${row.orderId}`} prefetch className="text-[#5b2a86] hover:underline">Order #{row.orderId}</Link>}
          {" · "}
          {row.category}
        </SheetDescription>
        <div className="flex flex-wrap items-center gap-1.5">
          <StatusPill row={row} />
          {row.escalated && row.status !== "completed" && <Pill className={PILL.red}>Escalated</Pill>}
          <Pill className={PRIORITY_PILLS[row.priority]}>{PRIORITY_LABELS[row.priority]} priority</Pill>
        </div>
      </header>

      <div className="flex min-h-0 flex-1 flex-col gap-5 overflow-y-auto py-1">
        <dl className="grid grid-cols-3 divide-x divide-[#f0edf4] rounded-xl bg-[#faf9fc] py-3 text-sm">
          <div className="px-3"><dt className="text-xs text-[#6e6680]">Service level</dt><dd className="mt-1"><ServiceCell clock={row.serviceLevel.current} /></dd></div>
          <div className="px-3"><dt className="text-xs text-[#6e6680]">Created</dt><dd className="mt-1 text-[#1f1a2e]">{ago(row.createdAt, now)}</dd></div>
          <div className="px-3"><dt className="text-xs text-[#6e6680]">Last activity</dt><dd className="mt-1 text-[#1f1a2e]">{ago(row.lastActivity, now)}</dd></div>
        </dl>

        <AssignmentCard row={row} viewer={viewer} staffs={staffs} />

        <DrawerNotes ticketId={row.id} canNote={canWork} refreshKey={savedNotes} />
      </div>

      <SheetFooter className="border-t border-[#f0edf4] pt-4">
        <SheetClose asChild>
          <Button type="button" variant="outline" className="h-auto rounded-lg px-4 py-[9px] leading-[normal] shadow-none">Close</Button>
        </SheetClose>
        <Link href={`/tickets/${row.id}`} prefetch className="flex-1 rounded-lg border border-[#e4e4e7] bg-white px-3 py-[9px] text-center text-sm font-medium text-[#18181b]">
          Open full page
        </Link>
        {canOpenConversation(row, viewer) && (
          <Link href={`/conversations?ticket=${row.id}${row.claimedById === null ? "&tab=unclaimed" : ""}`} prefetch className="flex-1 rounded-lg bg-[#5b2a86] px-3 py-[9px] text-center text-sm font-medium text-white">
            Open conversation
          </Link>
        )}
      </SheetFooter>
    </>
  );
}

/** The rows of the Tickets list. A click opens that Ticket in a drawer, with no page change. */
export function TicketRows({ rows, viewer, staffs, now, openId = null }: { rows: TicketRow[]; viewer: RowsViewer; staffs: AssignableStaff[]; now: number; openId?: number | null }) {
  const [selected, setSelected] = useState<number | null>(openId);
  const row = rows.find((r) => r.id === selected) ?? null;

  const choose = (id: number | null) => {
    setSelected(id);
    try {
      const url = new URL(window.location.href);
      if (id === null) url.searchParams.delete("ticket");
      else url.searchParams.set("ticket", String(id));
      window.history.replaceState(null, "", url);
    } catch {
      // The address is only a convenience.
    }
  };

  return (
    <>
      {rows.map((r) => {
        const activity = activityLabel(r);

        return (
          <div
            key={r.id}
            role="button"
            tabIndex={0}
            aria-label={`Open TKT-${r.id}`}
            onClick={() => choose(r.id)}
            onKeyDown={(e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); choose(r.id); } }}
            className={cn(ROW, TABLE_CLICKABLE_ROW, TABLE_ROW)}
          >
            <div className={cn(CELL, COLUMNS[0].className, "flex-col items-start gap-1 pr-3")}>
              <span className="max-w-full truncate font-medium">(#{r.id}) {r.subject}</span>
              <span className="max-w-full truncate text-xs text-[#6e6680]"><span className="text-[#5b2a86]">{r.customerName}</span> · {r.orderId === null ? "No order" : `Order #${r.orderId}`} · {r.category}</span>
              <span className="text-xs text-[#6e6680]">Created {ago(r.createdAt, now)} · Modified {ago(r.lastActivity, now)}</span>
            </div>
            <div className={cn(CELL, COLUMNS[1].className)}><ServiceCell clock={r.serviceLevel.current} /></div>
            <div className={cn(CELL, COLUMNS[2].className)}>
              {r.claimedById === null ? <span className="font-medium text-[#b45309]">Assign</span> : <span className="truncate pr-3">{r.claimedByName ?? r.claimedById}</span>}
            </div>
            <div className={cn(CELL, COLUMNS[3].className)}><Pill className={PRIORITY_PILLS[r.priority]}>{PRIORITY_LABELS[r.priority]}</Pill></div>
            <div className={cn(CELL, COLUMNS[4].className)}>
              <span className="flex items-center gap-1.5"><span aria-hidden className={cn("size-1.5 rounded-full", activity.dot)} />{activity.text}</span>
            </div>
            <div className={cn(CELL, COLUMNS[5].className)}>
              <span className="flex flex-wrap items-center gap-1">
                <StatusPill row={r} />
                {r.escalated && r.status !== "completed" && <Pill className={PILL.red}>Escalated</Pill>}
              </span>
            </div>
          </div>
        );
      })}

      <Sheet open={row !== null} onOpenChange={(o) => { if (!o) choose(null); }}>
        <SheetContent side="right" className="flex w-[460px] flex-col gap-4 bg-white">
          {row && <TicketDrawerBody key={row.id} row={row} viewer={viewer} staffs={staffs} now={now} />}
        </SheetContent>
      </Sheet>
    </>
  );
}

const PRIORITY_RANK: Record<string, number> = { low: 0, normal: 1, high: 2, urgent: 3 };

/** Time left on the countdown; a stopped or finished clock sorts after every running one. */
function serviceSortValue(row: TicketRow): number | null {
  const clock = row.serviceLevel.current;
  if (clock.state === "done" || clock.state === "met" || clock.remainingSeconds === null) return null;
  return clock.remainingSeconds;
}

/** Urgent first, then the least service-level time left; a stopped clock goes last within its priority. */
function ticketPriority(row: TicketRow): number {
  const rank = 3 - (PRIORITY_RANK[row.priority] ?? 1);
  return rank * 1e13 + (serviceSortValue(row) ?? 1e12);
}

/** Sort-only: when the Ticket was opened, for the Sort dropdown's Newest and Oldest. */
const TICKET_SORTS: ColumnDef<TicketRow>[] = [{ key: "created", label: "Created", sortValue: (r) => new Date(r.createdAt) }];

const TICKET_COLUMNS: ColumnDef<TicketRow>[] = [
  { key: "details", label: "Details", sortValue: (r) => new Date(r.lastActivity) },
  { key: "service", label: "Service level", sortValue: serviceSortValue },
  { key: "assigned", label: "Assigned", sortValue: (r) => r.claimedByName },
  { key: "priority", label: "Priority", sortValue: ticketPriority },
  { key: "activity", label: "Activity status", sortValue: (r) => activityLabel(r).text },
  { key: "status", label: "Status", sortValue: statusText },
];

/**
 * The Tickets on this page with headings that sort in the browser, at once. The search and filters above the
 * list (TicketToolbar) still ask the server, since they reach every page. Opens by Priority, with a Sort menu above.
 */
export function TicketTable(props: { rows: TicketRow[]; viewer: RowsViewer; staffs: AssignableStaff[]; now: number; openId?: number | null }) {
  const table = useTableState(props.rows, TICKET_COLUMNS, { sorts: TICKET_SORTS, initialSort: PRIORITY_SORT, dateKey: "created" });

  return (
    <>
      <div className="flex shrink-0 justify-end">
        <TableSortMenu state={table} />
      </div>
      <div className="min-h-0 flex-1 overflow-auto">
        <div className="min-w-[1130px]">
          <div
            role="row"
            className={cn(ROW, TABLE_HEAD_ROW)}
          >
            {COLUMNS.map((col) => (
              <div key={col.key} role="columnheader" aria-sort={stateAriaSort(table, col.key)} className={cn(HEAD, col.className)}>
                <StateSortHeader state={table} columnKey={col.key} align={col.align} />
              </div>
            ))}
          </div>
          <TicketRows {...props} rows={table.rows} />
        </div>
      </div>
    </>
  );
}
