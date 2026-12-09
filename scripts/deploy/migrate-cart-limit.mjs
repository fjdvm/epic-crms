import { readFileSync } from "node:fs";
import postgres from "postgres";

const url = process.env.CREOMS_WRITER_DATABASE_URL;
if (!url) throw new Error("CREOMS_WRITER_DATABASE_URL is required.");
const connection = new URL(url);
if (connection.hostname.endsWith(".neon.tech")) connection.hostname = connection.hostname.replace(/-pooler(?=\.)/, "");
if (connection.hostname.includes("-pooler")) throw new Error("Use a direct connection for migrations.");
const sql = postgres(connection.toString(), { max: 1 });
try {
  await sql.unsafe(readFileSync(new URL("../../docs/db/crms-cart-limit.sql", import.meta.url), "utf8"));
  const [row] = await sql`select count(*)::int as found from information_schema.columns where table_schema = 'crms' and table_name = 'delivery_settings' and column_name = 'cart_line_quantity_limit'`;
  if (row.found !== 1) throw new Error("Cart limit migration did not add the column.");
  console.log("Cart limit migration applied and verified.");
} finally {
  await sql.end();
}
