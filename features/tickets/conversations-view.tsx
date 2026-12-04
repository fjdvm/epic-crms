import Link from "next/link";

import { ArrowRight, MessagesSquare, SearchX } from "lucide-react";

import { EmptyState } from "@/components/shared/empty-state";

import { Conversation } from "./conversation";
import { ConversationInbox } from "./conversations-inbox";
import { draftDisabledReason } from "./draft";
import { NotesProvider } from "./notes";
import type { ChatScope, Conversations } from "./conversations";
import { ClaimedBy, ClaimProvider } from "./claim";
import { HoldProvider, HoldSummary } from "./hold";
import { TicketActions } from "./ticket-controls";
import { AutoReplyToggle } from "./auto-reply-toggle";
import { AUTO_OFF, type AutoReplyState } from "./auto-reply-store";
import { TicketMoreMenu } from "./ticket-more-menu";

export { ConversationInbox };

interface ChatProps {
  viewerId: string;
  viewerName: string;
  query?: string;
  /** Staff and Managers only; Admin see no draft button. */
  canDraft?: boolean;
  /** Admin: read the chats, no reply box, notes, AI or claim buttons. */
  readOnly?: boolean;
  /** Tickets a Manager has already been asked about, so the menu does not offer Escalate again. */
  escalatedIds?: number[];
  /** The open chat's Auto switch (#881). */
  autoReply?: AutoReplyState;
}

/** The chat column: the open chat, or why there is none. */
export function ConversationChat({
  selected,
  viewerId,
  viewerName,
  query = "",
  canDraft = false,
  readOnly = false,
  escalatedIds = [],
  autoReply = AUTO_OFF,
}: ChatProps & { selected: Conversations["selected"] }) {
  return selected ? (
    <SelectedChat ticket={selected} viewerId={viewerId} viewerName={viewerName} canDraft={canDraft} readOnly={readOnly} escalated={escalatedIds.includes(selected.id)} autoReply={autoReply} />
  ) : (
    <section className="flex h-[30vh] w-full min-w-0 items-center justify-center p-3 lg:col-start-2 lg:row-span-2 lg:row-start-1 lg:h-auto">
      {query !== ""
        ? <EmptyState bare icon={SearchX} title="No chat matches this search." description="Try other words." />
        : <EmptyState bare icon={MessagesSquare} title="No chat open." description="When a Customer opens a Ticket, its chat appears here." />}
    </section>
  );
}

/** The inbox on the left and the open chat on the right. The page loads the two apart; this holds them together. */
export function ConversationsView({
  conversations,
  now,
  scopes,
  ...chat
}: ChatProps & { conversations: Conversations; now?: Date; scopes?: ChatScope[] }) {
  return (
    <>
      <ConversationInbox chats={conversations.chats} viewerId={chat.viewerId} selectedId={conversations.selected?.id} now={now} scopes={scopes} />
      <ConversationChat selected={conversations.selected} {...chat} />
    </>
  );
}

function SelectedChat({
  ticket,
  viewerId,
  viewerName,
  canDraft,
  readOnly,
  escalated,
  autoReply,
}: {
  ticket: NonNullable<Conversations["selected"]>;
  viewerId: string;
  viewerName: string;
  canDraft: boolean;
  readOnly: boolean;
  escalated: boolean;
  autoReply: AutoReplyState;
}) {
  const { order, customer } = ticket;
  const isClaimer = ticket.claimerId !== null && ticket.claimerId === viewerId;

  return (
    <ClaimProvider
      ticketId={ticket.id}
      claimer={ticket.claimerId !== null ? { id: ticket.claimerId, name: ticket.claimerName ?? "" } : null}
      viewer={{ id: viewerId, name: viewerName }}
    >
      <HoldProvider ticketId={ticket.id} status={ticket.status} hold={ticket.hold}>
        <NotesProvider key={ticket.id} ticketId={ticket.id} viewerName={viewerName}>
          <section aria-label="Chat" className="flex h-[70vh] min-h-0 w-full min-w-0 flex-col lg:col-start-2 lg:row-span-2 lg:row-start-1 lg:h-auto">
            <header className="flex h-[60px] shrink-0 items-center gap-2 border-b border-[#e6e1ee] px-3">
              <div className="min-w-0 flex-1">
                <h2 className="truncate text-xl font-semibold leading-[normal] text-[#1f1a2e]">
                  {customer.name} · TKT-{ticket.id}
                </h2>
                <p className="truncate text-sm leading-[normal] text-[#6e6680]">
                  <ClaimedBy />
                  {order && ` · BR-${order.id}`}
                </p>
              </div>
              {!readOnly && <TicketActions ticketId={ticket.id} withReply={false} withRelease={false} />}
              {!readOnly && ticket.status !== "completed" && <AutoReplyToggle key={ticket.id} ticketId={ticket.id} initial={autoReply} />}
              <Link
                href={`/tickets/${ticket.id}`}
                className="inline-flex items-center gap-1.5 rounded-lg border border-[#e6e1ee] bg-white px-[14px] py-[9px] text-sm font-medium whitespace-nowrap leading-[normal] text-[#1f1a2e]"
              >
                <ArrowRight aria-hidden className="size-3.5" />
                Open ticket
              </Link>
              {!readOnly && <TicketMoreMenu ticketId={ticket.id} canEscalate={!escalated} />}
            </header>
            <HoldSummary />
            <Conversation
              // A different chat starts from its own saved and live Messages.
              key={ticket.id}
              ticketId={ticket.id}
              messages={ticket.messages}
              viewerName={viewerName}
              customerName={customer.name.split(" ")[0]}
              scrollable
              canNote={!readOnly}
              readOnly={readOnly}
              draftDisabledReason={canDraft ? draftDisabledReason(ticket.status, isClaimer) : undefined}
              canReply={ticket.status !== "completed" && isClaimer}
              note={
                ticket.status === "completed"
                  ? "This Ticket is resolved, so the chat is read-only. The Customer can reopen it on the storefront."
                  : ticket.claimerName
                    ? `${ticket.claimerName} claimed this Ticket, so only they can reply.`
                    : "Claim this Ticket to reply."
              }
            />
          </section>
        </NotesProvider>
      </HoldProvider>
    </ClaimProvider>
  );
}
