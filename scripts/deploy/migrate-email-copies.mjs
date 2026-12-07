import { readFileSync } from "node:fs";
import postgres from "postgres";

const url = process.env.CREOMS_WRITER_DATABASE_URL;
if (!url) throw new Error("CREOMS_WRITER_DATABASE_URL is required.");
const connection = new URL(url);
if (connection.hostname.endsWith(".neon.tech")) connection.hostname = connection.hostname.replace(/-pooler(?=\.)/, "");
if (connection.hostname.includes("-pooler")) throw new Error("Use a direct connection for migrations.");
const sql = postgres(connection.toString(), { max: 1 });
try {
  await sql.begin(async (tx) => {
    const [before] = await tx`select to_regclass('crms.email_copy_audiences') is not null as installed`;
    await tx.unsafe(readFileSync(new URL("../../docs/db/crms-email-copies.sql", import.meta.url), "utf8"));
    // First install only: every alert raised before Staff emails existed counts as handled, so none of them is emailed.
    if (!before.installed) await tx`insert into crms.email_copy_audiences (notification_id) select id from crms.notifications on conflict do nothing`;
  });
  const [row] = await sql`select to_regclass('crms.email_copies') is not null and to_regclass('crms.email_preferences') is not null as installed`;
  if (!row.installed) throw new Error("Email copies migration did not create the tables.");
  console.log("Email copies migration applied and verified.");
} finally {
  await sql.end();
}
