import type { ShopRole } from "@/lib/portal/roles";
import { formatDate } from "@/features/customer-profiles/format";

/**
 * The Conversations inbox in the browser: the server sends every chat the Role may see once, and the tabs, the
 * search and the order are worked out here, so switching tabs or typing never waits on the server.
 */

/** The inbox tabs: the viewer's own chats, chats nobody has claimed, or every chat. */
export type ChatScope = "mine" | "unclaimed" | "all";

export const CHAT_SCOPES: ChatScope[] = ["mine", "unclaimed", "all"];

/**
 * The tabs a Role may open: Mine for Staff and Managers, Unclaimed for everyone with the Tickets Module, All
 * (everyone's chats, Resolved and Closed too) for Managers (CEO, VP and Admin included). The first is the default.
 */
export function scopesFor(role: ShopRole | null): ChatScope[] {
  switch (role) {
    case "staff":
      return ["mine", "unclaimed"];
    case "manager":
      return ["mine", "unclaimed", "all"];
    default:
      return ["unclaimed"];
  }
}

/** The tab asked for when the Role may open it, otherwise the Role's default; the page never trusts the address. */
export function allowedScope(role: ShopRole | null, asked: string | null | undefined): ChatScope {
  const allowed = scopesFor(role);

  return allowed.find((s) => s === asked) ?? allowed[0];
}

export interface ConversationRow {
  /** The Ticket number is this id, written TKT-<id>. */
  ticketId: number;
  customerName: string;
  customerEmail: string;
  /** The Linked order, searched as #<id>. */
  orderId: number | null;
  /** Who Claimed the Ticket; null when Unclaimed. */
  claimedById: string | null;
  /** Not Resolved and not Closed: only active chats show on Mine and Unclaimed. */
  active: boolean;
  /** The last Message's text, "Sent a photo" for an image alone, or the subject before any Message. */
  preview: string;
  lastActivity: Date;
}

/** A search for a number: "TKT-12" a Ticket, "#12" an Order, a bare "12" either. */
export function searchNumber(term: string): { value: number; ticket: boolean; order: boolean } | null {
  const match = /^(tkt-?|#)?(\d{1,9})$/i.exec(term);
  if (!match) return null;

  const prefix = match[1]?.toLowerCase();

  return { value: Number(match[2]), ticket: prefix !== "#", order: !prefix?.startsWith("t") };
}

/** The Tickets list's search, on one chat: the Ticket number, the Linked order, or part of the name or email. */
export function matchesSearch(row: ConversationRow, raw: string | null | undefined): boolean {
  const term = raw?.trim().toLowerCase();
  if (!term) return true;

  const number = searchNumber(term);

  return (
    row.customerName.toLowerCase().includes(term) ||
    row.customerEmail.toLowerCase().includes(term) ||
    (number?.ticket === true && row.ticketId === number.value) ||
    (number?.order === true && row.orderId === number.value)
  );
}

function onTab(row: ConversationRow, scope: ChatScope, viewerId: string): boolean {
  switch (scope) {
    case "mine":
      return row.active && row.claimedById === viewerId;
    case "unclaimed":
      return row.active && row.claimedById === null;
    case "all":
      return true;
  }
}

/** One tab's chats, narrowed by the search, newest activity first. */
export function inboxChats(rows: ConversationRow[], scope: ChatScope, viewerId: string, query?: string | null): ConversationRow[] {
  return rows
    .filter((row) => onTab(row, scope, viewerId) && matchesSearch(row, query))
    .sort((a, b) => new Date(b.lastActivity).getTime() - new Date(a.lastActivity).getTime() || b.ticketId - a.ticketId);
}

/** "5m", "3h", "Yesterday", then the date, as the inbox shows when a chat last moved. */
export function inboxTime(at: Date, now: Date = new Date()): string {
  const minutes = Math.max(0, Math.floor((now.getTime() - new Date(at).getTime()) / 60_000));

  if (minutes < 1) return "now";
  if (minutes < 60) return `${minutes}m`;
  if (minutes < 24 * 60) return `${Math.floor(minutes / 60)}h`;
  if (minutes < 48 * 60) return "Yesterday";

  return formatDate(at);
}
