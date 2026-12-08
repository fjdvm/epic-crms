import { readFileSync } from "node:fs";
import { getDocument } from "pdfjs-dist/legacy/build/pdf.mjs";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

import { startTestDatabase, type TestDatabase } from "./ticket-database";

let db: TestDatabase;
vi.mock("@/lib/db", () => ({ database: () => db.sql }));
vi.mock("@/lib/tickets-db", () => ({ ticketsDatabase: () => db.sql }));
vi.mock("@/lib/crms-db", () => ({ crmsDatabase: () => db.sql }));

import { buildReport } from "@/features/reports/build";
import { reportById, type ReportId } from "@/features/reports/catalog";
import { parseReportRange } from "@/features/reports/range";

const now = new Date("2026-12-08T04:00:00Z");
const staff = { id: "p2", username: "bea", name: "Bea Cruz", email: "bea@example.com", role: "CREOMS Manager" };
const range = (() => { const r = parseReportRange("2026-12-01", "2026-12-07", now); if (!r.ok) throw new Error(r.reason); return r.range; })();
const inside = new Date("2026-12-03T02:00:00Z"), before = new Date("2026-11-20T02:00:00Z");

async function text(pdf: Buffer) {
  const task = getDocument({ data: new Uint8Array(pdf), useSystemFonts: true });
  const doc = await task.promise;
  try {
    const pages = await Promise.all(Array.from({ length: doc.numPages }, async (_, i) =>
      (await (await doc.getPage(i + 1)).getTextContent()).items.map((item) => ("str" in item ? item.str : "")).join(" ")));
    return pages.join(" ");
  } finally { await task.destroy(); }
}
const report = async (id: ReportId) => text(await buildReport(reportById(id)!, range, staff, now));

beforeAll(async () => {
  db = await startTestDatabase();
  const sql = db.sql;
  await sql.unsafe(`
    alter table customers add column if not exists created_at timestamptz not null default now();
    alter table orders add column if not exists collected_at timestamptz;
    alter table orders add column if not exists courier text;
    alter table orders add column if not exists rider_name text;
    create table if not exists products (slug text primary key, name text not null);
    create table if not exists sizes (id integer primary key generated always as identity, product_slug text not null, label text not null,
      price_in_centavos integer not null, available boolean not null default true, discontinued boolean not null default false);
    create schema if not exists crms;`);
  await sql.unsafe(readFileSync("docs/db/crms-approvals.sql", "utf8"));
  await sql`insert into customers (id, full_name, email, created_at) values ('c1', 'Maria Santos', 'maria@example.com', ${inside}), ('c2', 'Jose Rizal', 'jose@example.com', ${before})`;
  await sql`insert into orders (customer_id, status, total_in_centavos, payment_method, fulfillment_method, created_at, delivered_at)
    values ('c1', 'delivered', 219000, 'gcash', 'delivery', ${inside}, ${inside}), ('c2', 'cancelled', 5000, 'maya', 'pickup', ${inside}, null),
           ('c2', 'delivered', 10000, 'gcash', 'delivery', ${before}, ${before})`;
  await sql`insert into order_lines (order_id, product_name, size_label, price_in_centavos, quantity) values (1, '120 Mesh Ube Powder', '100 Grams Pouch', 21900, 10)`;
  await sql`insert into products values ('ube-jam', 'Ube Jam')`;
  await sql`insert into sizes (product_slug, label, price_in_centavos, available) values ('ube-jam', '1 kg Tub', 45000, false)`;
  await sql`insert into order_returns (order_id, reason, amount_in_centavos, status, requested_at, decline_reason) values (1, 'damaged', 21900, 'declined', ${inside}, 'Lot code not found')`;
  await sql`insert into failed_deliveries (id, order_id, reason, next_step, customer_message, staff_id, staff_name, created_at) values ('f1', 1, 'customer-not-home', 'cancel', 'Sorry', 'ana', 'Ana', ${inside})`;
  await sql`insert into tickets (customer_id, subject, status, created_at) values ('c1', 'Where is my order?', 'open', ${inside})`;
  await sql`insert into ticket_messages (ticket_id, sender, body, created_at) values (1, 'customer', 'Hello', ${inside}), (1, 'staff', 'On its way', ${inside})`;
  await sql`insert into crms.approval_requests (id, module, action, target_id, payload, amount_in_centavos, limit_in_centavos, reason, requester_id, requester_name, status, manager_name, requested_at)
    values (gen_random_uuid(), 'Returns', 'return.decide', '1', '{}', 21900, 500000, 'Photos match', 'ana', 'Ana', 'completed', 'Bea Cruz', ${inside})`;
}, 60_000);
afterAll(async () => { await db.close(); });

describe("Settings › Reports PDFs", () => {
  it("every page says it is a system generated report, under the dates and who prepared it", async () => {
    const orders = await report("orders");
    expect(orders).toContain("***This is a system generated report***");
    expect(orders).toContain("Orders report");
    expect(orders).toContain("Bea Cruz");
  });

  it("Orders lists only the chosen dates, with cancelled Orders out of the sales", async () => {
    const orders = await report("orders");
    expect(orders).toContain("#1");
    expect(orders).toContain("#2");
    expect(orders).not.toContain("#3 ");
    expect(orders).toContain("₱2,190.00");
  });

  it("Customers, Products, Delivery, Refund requests, Tickets & Conversations and Approvals each read their own records", async () => {
    expect(await report("customers")).toContain("Maria Santos");
    const products = await report("products");
    expect(products).toContain("120 Mesh Ube Powder");
    expect(products).toContain("Unavailable");
    expect(await report("delivery")).toContain("Customer not home");
    expect(await report("refund-requests")).toContain("RMA-1");
    const support = await report("support");
    expect(support).toContain("TKT-1");
    expect(support).toContain("Where is my order?");
    const approvals = await report("approvals");
    expect(approvals).toContain("Decide return");
    expect(approvals).toContain("Bea Cruz");
  });
});
