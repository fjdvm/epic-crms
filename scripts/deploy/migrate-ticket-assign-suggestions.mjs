import { readFileSync } from "node:fs";
import postgres from "postgres";

const url = process.env.CREOMS_WRITER_DATABASE_URL;
if (!url) throw new Error("CREOMS_WRITER_DATABASE_URL is required.");
const connection = new URL(url);
// Neon exposes the same branch directly by removing -pooler from its endpoint hostname.
if (connection.hostname.endsWith(".neon.tech")) connection.hostname = connection.hostname.replace(/-pooler(?=\.)/, "");
if (connection.hostname.includes("-pooler")) throw new Error("Use a direct connection for migrations.");
const sql = postgres(connection.toString(), { max: 1 });
try {
  await sql.begin(async tx => {
    await tx`set local role creoms_writer`;
    await tx.unsafe(readFileSync(new URL("../../docs/db/crms-ticket-assign-suggestions.sql", import.meta.url), "utf8"));
  });
  const [{ columns }] = await sql`
    select count(*)::int as columns from information_schema.columns
    where table_schema = 'crms' and table_name = 'ticket_assign_suggestions'`;
  if (columns !== 19) throw new Error(`crms.ticket_assign_suggestions has ${columns} columns; expected 19.`);
  console.log(`Ticket assignee suggestions migration applied (${columns} columns).`);
} finally {
  await sql.end();
}
