import { readFileSync } from "node:fs";
import postgres from "postgres";

const url = process.env.CREOMS_WRITER_DATABASE_URL;
if (!url) throw new Error("CREOMS_WRITER_DATABASE_URL is required.");
const connection = new URL(url);
if (connection.hostname.endsWith(".neon.tech")) connection.hostname = connection.hostname.replace(/-pooler(?=\.)/, "");
if (connection.hostname.includes("-pooler")) throw new Error("Use a direct connection for migrations.");
const sql = postgres(connection.toString(), { max: 1 });
try {
  await sql.unsafe(readFileSync(new URL("../../docs/db/crms-conflict-notifications.sql", import.meta.url), "utf8"));
  const [row] = await sql`select
    to_regclass('crms.seen_conflict_events') is not null
    and to_regclass('crms.conflict_sync_state') is not null
    and pg_get_constraintdef((select oid from pg_constraint where conname = 'notifications_kind_check' and conrelid = 'crms.notifications'::regclass)) like '%courier-conflict%'
    and pg_get_constraintdef((select oid from pg_constraint where conname = 'notifications_kind_check' and conrelid = 'crms.notifications'::regclass)) like '%delivery-late%'
    as installed`;
  if (!row.installed) throw new Error("Conflict notifications migration did not apply.");
  console.log("Conflict notifications migration applied and verified.");
} finally {
  await sql.end();
}
