import type postgres from "postgres";
import { customerNameSql } from "@/lib/deleted-customer";

import type { ShopRole } from "@/lib/portal/roles";

import type { FileStorage } from "./attachments";
import { inboxChats, type ChatScope, type ConversationRow } from "./inbox";
import { loadTicket, type TicketDetail } from "./ticket";

export { allowedScope, CHAT_SCOPES, inboxChats, inboxTime, scopesFor, type ChatScope, type ConversationRow } from "./inbox";

/**
 * Every chat this Role may see, unordered: a Manager-level Role every Ticket (the All tab), Staff their own and
 * the Unclaimed active ones, anyone else the Unclaimed active ones. The tabs, the search and the order are the
 * browser's (`inboxChats`). A chat is a Ticket's Conversation; there is none without a Ticket.
 */
export async function visibleConversations(
  sql: postgres.Sql,
  viewerId: string,
  role: ShopRole | null,
): Promise<ConversationRow[]> {
  const active = sql`t.status in ('open', 'on_hold')`;
  const visible =
    role === "manager"
      ? sql`true`
      : role === "staff"
        ? sql`(t.claimed_by_id is null or t.claimed_by_id = ${viewerId}) and ${active}`
        : sql`t.claimed_by_id is null and ${active}`;

  const rows = await sql<Record<string, unknown>[]>`
    select
      t.id,
      t.subject,
      t.order_id,
      t.claimed_by_id,
      ${active} as active,
      ${sql.unsafe(customerNameSql('c'))} as customer_name,
      c.email,
      m.body,
      (m.file_id is not null or m.attachment_pathname is not null) as has_attachment,
      coalesce(m.created_at, t.created_at) as last_activity
    from tickets t
    join customers c on c.id = t.customer_id
    left join lateral (
      select body, file_id, attachment_pathname, created_at from ticket_messages
      where ticket_id = t.id and not internal
      order by created_at desc, id desc
      limit 1
    ) m on true
    where ${visible}`;

  return rows.map((r) => ({
    ticketId: r.id as number,
    customerName: r.customer_name as string,
    customerEmail: (r.email as string | null) ?? "",
    orderId: (r.order_id as number | null) ?? null,
    claimedById: (r.claimed_by_id as string | null) ?? null,
    active: r.active as boolean,
    preview:
      r.body === null
        ? (r.subject as string)
        : (r.body as string).trim() || (r.has_attachment ? "Sent a photo" : (r.subject as string)),
    lastActivity: r.last_activity as Date,
  }));
}

/** One tab of a Manager's inbox, narrowed by `search`, newest first: what the browser shows for that tab. */
export async function listConversations(
  sql: postgres.Sql,
  viewerId: string,
  search?: string,
  scope: ChatScope = "mine",
): Promise<ConversationRow[]> {
  return inboxChats(await visibleConversations(sql, viewerId, "manager"), scope, viewerId, search);
}

export interface Conversations {
  chats: ConversationRow[];
  /** The chat open in the middle column: the one asked for, else the newest; null when there are no chats. */
  selected: TicketDetail | null;
}

export type ConversationsResult = { ok: true; conversations: Conversations } | { ok: false };

/** The chat to open: the one asked for, else the newest. A Manager-level Role may open any Ticket by id, even one outside the list. */
export function openChatId(chats: ConversationRow[], asked: number | undefined, openAny: boolean): number | undefined {
  return chats.find((c) => c.ticketId === asked)?.ticketId ?? (openAny ? asked : undefined) ?? chats[0]?.ticketId;
}

function unreadable(error: unknown): { ok: false } {
  console.error("Conversations could not read the ecommerce database", error);

  return { ok: false };
}

/**
 * The inbox rows. An unreachable database becomes `{ ok: false }` so the page can say so in place instead of
 * crashing into the framework's generic error page.
 */
export async function loadChats(
  connect: () => postgres.Sql,
  viewerId: string,
  role: ShopRole | null,
): Promise<{ ok: true; chats: ConversationRow[] } | { ok: false }> {
  try {
    return { ok: true, chats: await visibleConversations(connect(), viewerId, role) };
  } catch (error) {
    return unreadable(error);
  }
}

/** The open chat, loaded apart from the inbox so each can show on its own. Null when there is none to open. */
export async function loadOpenChat(
  connect: () => postgres.Sql,
  id: number | undefined,
  storage?: FileStorage,
): Promise<{ ok: true; selected: TicketDetail | null } | { ok: false }> {
  if (id === undefined) return { ok: true, selected: null };

  try {
    const result = await loadTicket(connect, id, storage);

    return result.ok ? { ok: true, selected: result.ticket } : { ok: false };
  } catch (error) {
    return unreadable(error);
  }
}

/** The inbox and the open chat together. */
export async function loadConversations(
  connect: () => postgres.Sql,
  viewerId: string,
  selectedId?: number,
  storage?: FileStorage,
  search?: string,
  scope: ChatScope = "mine",
  openAny = false,
): Promise<ConversationsResult> {
  let chats: ConversationRow[];
  try {
    chats = await listConversations(connect(), viewerId, search, scope);
  } catch (error) {
    return unreadable(error);
  }
  const inbox = { chats };

  const chat = await loadOpenChat(connect, openChatId(inbox.chats, selectedId, openAny), storage);
  if (!chat.ok) return chat;

  return { ok: true, conversations: { chats: inbox.chats, selected: chat.selected } };
}
