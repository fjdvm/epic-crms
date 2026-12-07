import { Suspense } from "react";
import { AssistantChat } from "@/features/order-assistant/ticket-chat";
import { Skeleton } from "@/components/ui/skeleton";
import { notFound } from "next/navigation";

import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { TicketDetailView } from "@/features/tickets/ticket-detail";
import { loadTicket, type TicketResult } from "@/features/tickets/ticket";
import { readServiceLevels } from "@/features/tickets/service-level-store";
import { crmsDatabase } from "@/lib/crms-db";
import { AUTO_OFF, loadAutoReply } from "@/features/tickets/auto-reply-store";
import { ticketFileStorage } from "@/features/files/server";
import { listEscalations } from "@/features/tickets/escalate";
import { latestSuggestion } from "@/features/tickets/suggest";
import { serializeSuggestion } from "@/features/tickets/suggest-view";
import { listReassignments } from "@/features/tickets/reassign";
import { canWork, shopRole } from "@/lib/portal/roles";
import { TICKETS_MODULE } from "@/lib/portal/config";
import { canOpenOrders, requireModule } from "@/lib/portal/staff";
import { ticketsDatabase } from "@/lib/tickets-db";
import { returnDueHoldsBeforeRead } from "@/features/tickets/due-holds";
import { markTicketSeenQuietly } from "@/features/notifications/ticket-seen";

export default async function TicketPage({ params }: { params: Promise<{ id: string }> }) {
  const staff = await requireModule(TICKETS_MODULE);

  const { id } = await params;
  if (!/^\d{1,9}$/.test(id)) notFound();
  // A hold whose time has come shows as Open even when the storefront's scheduled job is late.
  await returnDueHoldsBeforeRead(Number(id));

  const levels = await readServiceLevels(crmsDatabase);
  const result: TicketResult = levels
    ? await loadTicket(ticketsDatabase, Number(id), ticketFileStorage, levels)
    : { ok: false };

  if (!result.ok) {
    return (
      <div className="p-md sm:p-lg">
        <Alert variant="destructive">
          <AlertTitle>This Ticket is temporarily unavailable</AlertTitle>
          <AlertDescription>
            CREOMS could not read the store&apos;s Tickets. Reload to try again; if it keeps happening, tell
            whoever maintains CREOMS.
          </AlertDescription>
        </Alert>
      </div>
    );
  }

  if (!result.ticket) notFound();

  // Opening the Ticket ends this person's unread burst: the next Customer Message emails them again (#917).
  await markTicketSeenQuietly(crmsDatabase, result.ticket.id, staff.id);

  // The history is CREOMS's own; if it cannot be read the Ticket still opens without it.
  const reassignments = await listReassignments(crmsDatabase(), result.ticket.id).catch((error) => {
    console.error("Reassign history could not be read", error);

    return [];
  });

  const escalations = await listEscalations(crmsDatabase(), result.ticket.id).catch((error) => {
    console.error("Escalations could not be read", error);

    return [];
  });

  // A suggestion is optional: if its record cannot be read the Ticket still opens, with manual fields.
  const suggestion = await latestSuggestion(crmsDatabase(), result.ticket.id).catch((error) => {
    console.error("AI suggestion could not be read", error);

    return null;
  });

  const autoReply = canWork(staff) ? await loadAutoReply(crmsDatabase(), result.ticket.id).catch(() => AUTO_OFF) : undefined;

  return (
    <TicketDetailView
      autoReply={autoReply}
      assistantChat={<Suspense fallback={<Skeleton className="h-40" />}><AssistantChat ticketId={Number(id)} canFlag={canWork(staff)} /></Suspense>}
      ticket={result.ticket}
      viewerId={staff.username}
      viewerName={staff.name}
      canOpenOrder={await canOpenOrders()}
      canNote={canWork(staff)}
      canReassign={shopRole(staff.role) === "manager"}
      reassignments={reassignments}
      escalations={escalations}
      suggestion={suggestion ? serializeSuggestion(suggestion) : null}
    />

  );
}
