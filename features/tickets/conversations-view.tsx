import Link from "next/link";

import { ArrowRight, MessagesSquare, SearchX } from "lucide-react";

import { EmptyState } from "@/components/shared/empty-state";

import { Conversation } from "./conversation";
import { ConversationInbox } from "./conversations-inbox";
import { NotesProvider } from "./notes";
import type { ChatScope, Conversations } from "./conversations";
import { ClaimedBy, ClaimProvider, useClaim } from "./claim";
import { HoldProvider, HoldSummary } from "./hold";
import { TicketActions } from "./ticket-controls";
import { AutoReplyToggle } from "./auto-reply-toggle";
import { AUTO_OFF, type AutoReplyState } from "./auto-reply-store";
import { ComposerModeProvider } from "./composer-mode";
import { ClaimFromButton } from "./escalate-ui";
import { TicketMoreMenu } from "./ticket-more-menu";

export { ConversationInbox };

interface ChatProps {
  viewerId: string;
  viewerName: string;
  query?: string;
  /** Admin: read the chats, no reply box, notes, AI or claim buttons. */
  readOnly?: boolean;
  /** Tickets a Manager has already been asked about, so the menu does not offer Escalate again. */
  escalatedIds?: number[];
  /** A Manager-level viewer (Admin, CEO and VP included): may Claim and Escalate a chat someone else holds. */
  manager?: boolean;
  /** The open chat's Auto switch (#881). */
  autoReply?: AutoReplyState;
}

/** The chat column: the open chat, or why there is none. */
export function ConversationChat({
  selected,
  viewerId,
  viewerName,
  query = "",
  readOnly = false,
  escalatedIds = [],
  autoReply = AUTO_OFF,
  manager = false,
}: ChatProps & { selected: Conversations["selected"] }) {
  return selected ? (
    <SelectedChat ticket={selected} viewerId={viewerId} viewerName={viewerName} readOnly={readOnly} escalated={escalatedIds.includes(selected.id)} autoReply={autoReply} manager={manager} />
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
  readOnly,
  escalated,
  autoReply,
  manager,
}: {
  manager: boolean;
  ticket: NonNullable<Conversations["selected"]>;
  viewerId: string;
  viewerName: string;
  readOnly: boolean;
  escalated: boolean;
  autoReply: AutoReplyState;
}) {
  const { order, customer } = ticket;

  return (
    <ClaimProvider
      ticketId={ticket.id}
      claimer={ticket.claimerId !== null ? { id: ticket.claimerId, name: ticket.claimerName ?? "" } : null}
      viewer={{ id: viewerId, name: viewerName }}
    >
      <HoldProvider ticketId={ticket.id} status={ticket.status} hold={ticket.hold}>
        <NotesProvider key={ticket.id} ticketId={ticket.id} viewerName={viewerName}>
          <ComposerModeProvider key={ticket.id}>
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
              {/* A Manager takes a chat someone else holds; on an escalated one this takes the escalation. */}
              {!readOnly && manager && ticket.status !== "completed" && <ClaimFromButton ticketId={ticket.id} />}
              {!readOnly && ticket.status !== "completed" && <AutoReplyToggle key={ticket.id} ticketId={ticket.id} initial={autoReply} />}
              <Link
                href={`/tickets/${ticket.id}`}
                className="inline-flex items-center gap-1.5 rounded-lg border border-[#e6e1ee] bg-white px-[14px] py-[9px] text-sm font-medium whitespace-nowrap leading-[normal] text-[#1f1a2e]"
              >
                <ArrowRight aria-hidden className="size-3.5" />
                Open ticket
              </Link>
              {!readOnly && <TicketMoreMenu ticketId={ticket.id} canEscalate={!escalated} manager={manager} />}
            </header>
            <HoldSummary />
            <ChatConversation ticket={ticket} viewerName={viewerName} readOnly={readOnly} />
          </section>
          </ComposerModeProvider>
        </NotesProvider>
      </HoldProvider>
    </ClaimProvider>
  );
}

/** The chat itself; who may reply follows the Claim as shown now, so a Claim lets the new Claimer reply at once. */
function ChatConversation({ ticket, viewerName, readOnly }: { ticket: NonNullable<Conversations["selected"]>; viewerName: string; readOnly: boolean }) {
  const { claimer, isClaimer } = useClaim();

  return (
    <Conversation
      // A different chat starts from its own saved and live Messages.
      key={ticket.id}
      ticketId={ticket.id}
      messages={ticket.messages}
      viewerName={viewerName}
      customerName={ticket.customer.name.split(" ")[0]}
      scrollable
      canNote={!readOnly}
      readOnly={readOnly}
      canReply={ticket.status !== "completed" && isClaimer}
      note={
        ticket.status === "completed"
          ? "This Ticket is resolved, so the chat is read-only. The Customer can reopen it on the storefront."
          : claimer
            ? `${claimer.name} claimed this Ticket, so only they can reply.`
            : "Claim this Ticket to reply."
      }
    />
  );
}
