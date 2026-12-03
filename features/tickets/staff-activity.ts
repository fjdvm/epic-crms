import type postgres from "postgres";

/** At most one write a minute per Staff member, per server. */
const WRITE_EVERY_MS = 60_000;
const lastWrite = new Map<string, number>();

/**
 * Notes that a Staff member is using CREOMS, from their own page loads and actions (#881). The AI auto-reply reads it to
 * tell whether anyone is online. It is never written on a timer, and a failure never affects the request.
 */
export async function noteStaffActivity(sql: () => postgres.Sql, staff: { id: string; name: string }, now = Date.now()): Promise<void> {
  const last = lastWrite.get(staff.id);
  if (last !== undefined && now - last < WRITE_EVERY_MS) return;
  lastWrite.set(staff.id, now);
  try {
    await sql()`insert into crms.staff_activity (staff_id, staff_name, last_seen) values (${staff.id}, ${staff.name}, ${new Date(now)})
      on conflict (staff_id) do update set staff_name = excluded.staff_name, last_seen = greatest(crms.staff_activity.last_seen, excluded.last_seen)`;
  } catch (error) {
    console.error("Staff activity could not be noted", error);
  }
}
