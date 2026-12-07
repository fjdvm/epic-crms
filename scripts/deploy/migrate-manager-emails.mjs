import { readFileSync } from "node:fs";
import postgres from "postgres";

const url = process.env.CREOMS_WRITER_DATABASE_URL;
if (!url) throw new Error("CREOMS_WRITER_DATABASE_URL is required.");
const connection = new URL(url);
if (connection.hostname.endsWith(".neon.tech")) connection.hostname = connection.hostname.replace(/-pooler(?=\.)/, "");
if (connection.hostname.includes("-pooler")) throw new Error("Use a direct connection for migrations.");
const sql = postgres(connection.toString(), { max: 1 });
try {
  const [before] = await sql`select exists(select 1 from information_schema.columns
    where table_schema = 'crms' and table_name = 'approval_requests' and column_name = 'reminded_at') as installed`;
  await sql.unsafe(readFileSync(new URL("../../docs/db/crms-manager-emails.sql", import.meta.url), "utf8"));
  // First install only: requests already waiting count as reminded, so the first run does not email a backlog.
  if (!before.installed) await sql`update crms.approval_requests set reminded_at = now()
    where status in ('waiting-manager', 'waiting-ceo') and reminded_at is null`;
  const [row] = await sql`select
    exists(select 1 from information_schema.columns where table_schema = 'crms' and table_name = 'approval_requests' and column_name = 'reminded_at')
    and to_regclass('crms.ticket_sla_sync_state') is not null
    and pg_get_constraintdef((select oid from pg_constraint where conname = 'notifications_kind_check' and conrelid = 'crms.notifications'::regclass)) like '%ticket-sla-missed%'
    as installed`;
  if (!row.installed) throw new Error("Manager emails migration did not apply.");
  console.log("Manager emails migration applied and verified.");
} finally {
  await sql.end();
}
