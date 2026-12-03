"use client";

import { useSearchParams } from "next/navigation";

import { MessageCircle, MessagesSquare, SearchX } from "lucide-react";

import { EmptyState } from "@/components/shared/empty-state";
import { StatusTabs } from "@/components/shared/status-tabs";

import { ChatLink } from "./conversations-navigation";
import { CHAT_SCOPES, inboxChats, inboxTime, type ChatScope, type ConversationRow } from "./inbox";

const TAB_LABELS: Record<ChatScope, string> = { mine: "Mine", unclaimed: "Unclaimed", all: "All" };

/**
 * The inbox column: the tabs and the chats. It gets every chat the Role may see once; the tab and the search
 * come from the address and are applied here, so switching tabs or typing answers at once with no server trip.
 */
export function ConversationInbox({
  chats,
  viewerId,
  selectedId,
  now = new Date(),
  scopes = CHAT_SCOPES,
}: {
  /** Every chat the Role may see, in any order. */
  chats: ConversationRow[];
  /** Mine is the chats this person Claimed. */
  viewerId: string;
  /** The chat the page has open, highlighted until another is clicked. */
  selectedId?: number;
  now?: Date;
  /** The tabs this Role may open, in order; the server sent only the chats they hold. */
  scopes?: ChatScope[];
}) {
  const params = useSearchParams();
  const asked = params?.get("tab");
  const scope = scopes.find((s) => s === asked) ?? scopes[0];
  const query = (params?.get("q") ?? "").trim();
  const searching = query !== "";
  const shown = inboxChats(chats, scope, viewerId, query);

  const href = (tab: ChatScope, ticket?: number) => {
    const next = new URLSearchParams();
    if (ticket !== undefined) next.set("ticket", String(ticket));
    else if (params?.get("ticket")) next.set("ticket", params.get("ticket") as string);
    if (tab !== scopes[0]) next.set("tab", tab);
    if (searching) next.set("q", query);
    const text = next.toString();

    return text ? `/conversations?${text}` : "/conversations";
  };

  return (
    <div className="flex h-[40vh] w-full min-h-0 flex-col border-b border-[#e6e1ee] lg:col-start-1 lg:row-start-2 lg:h-auto lg:border-r lg:border-b-0">
      <StatusTabs
        plain
        fit
        label="Inbox"
        active={scope}
        className="px-3"
        tabs={scopes.map((tab) => ({ key: tab, label: TAB_LABELS[tab], href: href(tab) }))}
        onLinkClick={(tab, event) => {
          // A new tab or window is the browser's business.
          if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey || event.button !== 0) return;
          event.preventDefault();
          window.history.replaceState(null, "", tab.href);
        }}
      />
      <nav aria-label="Chats" className="flex min-h-0 flex-1 flex-col overflow-y-auto">
        {shown.length === 0 && (
          searching
            ? <EmptyState bare compact icon={SearchX} title="No chats match this search." description="Try other words." />
            : <EmptyState bare compact icon={MessagesSquare} title="No chats yet." description="Chats appear when a Customer opens a Ticket." />
        )}
        {shown.map((chat) => (
          <ChatLink
            key={chat.ticketId}
            ticketId={chat.ticketId}
            href={href(scope, chat.ticketId)}
            current={chat.ticketId === selectedId}
            className="flex items-start gap-3 border-b border-[#f0ecf5] px-3 py-2.5 aria-[current=true]:bg-[#efe6f8]"
          >
            <span
              aria-hidden
              className="flex size-8 shrink-0 items-center justify-center rounded-full bg-[#e6e1ee] text-[#3e3650]"
            >
              <MessageCircle className="size-4" />
            </span>
            <span className="flex min-w-0 flex-1 flex-col gap-[3px]">
              <span className="flex items-start gap-1.5">
                <span className="min-w-0 flex-1 truncate text-[15px] font-semibold leading-[normal] text-[#1f1a2e]">
                  {chat.customerName}{" "}
                  <span className="text-[13px] font-medium text-[#5b2a86]">TKT-{chat.ticketId}</span>
                </span>
                <span className="shrink-0 text-[13px] leading-[normal] whitespace-nowrap text-[#6e6680]">
                  {inboxTime(chat.lastActivity, now)}
                </span>
              </span>
              <span className="truncate text-sm leading-[normal] text-[#6e6680]">{chat.preview}</span>
            </span>
          </ChatLink>
        ))}
      </nav>
    </div>
  );
}
