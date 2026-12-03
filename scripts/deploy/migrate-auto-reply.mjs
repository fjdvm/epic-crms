import { readFileSync } from "node:fs";
import postgres from "postgres";

const url = process.env.CREOMS_WRITER_DATABASE_URL;
if (!url) throw new Error("CREOMS_WRITER_DATABASE_URL is required.");
const connection = new URL(url);
if (connection.hostname.endsWith(".neon.tech")) connection.hostname = connection.hostname.replace(/-pooler(?=\.)/, "");
if (connection.hostname.includes("-pooler")) throw new Error("Use a direct connection for migrations.");
const sql = postgres(connection.toString(), { max: 1 });
try {
  await sql.unsafe(readFileSync(new URL("../../docs/db/crms-auto-reply.sql", import.meta.url), "utf8"));
  const [row] = await sql`select (to_regclass('crms.working_hours_changes') is not null and to_regclass('crms.holidays') is not null and to_regclass('crms.ticket_auto_reply') is not null and to_regclass('crms.staff_activity') is not null and to_regclass('crms.auto_reply_requests') is not null) as installed`;
  if (!row.installed) throw new Error("Auto-reply migration did not create its tables.");
  console.log("Auto-reply migration applied and verified.");
} finally {
  await sql.end();
}
