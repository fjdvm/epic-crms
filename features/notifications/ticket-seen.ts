import type postgres from "postgres";

import { DEFAULT_SCHEMA, schemaIdent } from "./notifications";

/**
 * Marks that a person opened or replied to a Ticket (#917). The next Customer Message after this emails them again;
 * until then a burst of Messages sends them one email. `userId` is their Portal id, as on the email copies.
 */
export async function markTicketSeen(writer: postgres.Sql, ticketId: number, userId: string, schema = DEFAULT_SCHEMA): Promise<void> {
  const s = schemaIdent(writer, schema);
  await writer`insert into ${s}.ticket_seen (ticket_id, user_id) values (${ticketId}, ${userId})
    on conflict (ticket_id, user_id) do update set seen_at = now()`;
}

/** Never lets the seen mark stop the Ticket from opening or a reply from counting as sent, even without a database. */
export async function markTicketSeenQuietly(writer: () => postgres.Sql, ticketId: number, userId: string): Promise<void> {
  try {
    await markTicketSeen(writer(), ticketId, userId);
  } catch (error) {
    console.error("Ticket seen mark could not be saved", error);
  }
}
