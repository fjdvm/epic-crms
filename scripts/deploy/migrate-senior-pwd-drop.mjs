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
    await tx.unsafe(readFileSync(new URL("../../docs/db/crms-senior-pwd-drop.sql", import.meta.url), "utf8"));
  });
  const [row] = await sql`select to_regclass('crms.senior_pwd_discount_settings') is null and to_regclass('crms.senior_pwd_id_reads') is null
    and to_regclass('crms.seen_senior_pwd') is null and to_regclass('crms.senior_pwd_sync_state') is null as dropped`;
  if (!row.dropped) throw new Error("Senior/PWD drop did not remove every table.");
  console.log("Senior/PWD tables drop applied and verified.");
} finally {
  await sql.end();
}
