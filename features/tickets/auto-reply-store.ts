import type postgres from "postgres";

/** The Auto switch of a Ticket (#881). On, the AI answers every new Customer Message there, even during working hours. */
export interface AutoReplyState {
  enabled: boolean;
  /** Who last switched it, so the header can say "Auto on · by Ana". */
  changedByName: string | null;
}

export const AUTO_OFF: AutoReplyState = { enabled: false, changedByName: null };

export async function loadAutoReply(crms: postgres.Sql, ticketId: number): Promise<AutoReplyState> {
  const [row] = await crms<{ enabled: boolean; changed_by_name: string }[]>`
    select enabled, changed_by_name from crms.ticket_auto_reply where ticket_id = ${ticketId}`;
  return row ? { enabled: row.enabled, changedByName: row.changed_by_name } : AUTO_OFF;
}

/** Saves who switched it and when; the caller records the Audit Event. Returns whether anything changed. */
export async function saveAutoReply(
  crms: postgres.Sql,
  ticketId: number,
  enabled: boolean,
  staff: { id: string; name: string },
): Promise<boolean> {
  const rows = await crms`insert into crms.ticket_auto_reply (ticket_id, enabled, changed_by_id, changed_by_name)
    values (${ticketId}, ${enabled}, ${staff.id}, ${staff.name})
    on conflict (ticket_id) do update set enabled = excluded.enabled, changed_by_id = excluded.changed_by_id,
      changed_by_name = excluded.changed_by_name, changed_at = now()
    where crms.ticket_auto_reply.enabled is distinct from excluded.enabled
    returning ticket_id`;
  return rows.length > 0;
}
