"use client";

import { useClaim } from "./claim";
import { Conversation } from "./conversation";
import type { Conversations } from "./conversations";

/** The chat itself; who may reply follows the Claim as shown now, so a Claim lets the new Claimer reply at once. */
export function ChatConversation({ ticket, viewerName, readOnly }: { ticket: NonNullable<Conversations["selected"]>; viewerName: string; readOnly: boolean }) {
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
