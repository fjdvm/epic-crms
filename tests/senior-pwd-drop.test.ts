import { readFileSync } from "node:fs";
import { afterAll, beforeAll, expect, it } from "vitest";
import { startTestDatabase, type TestDatabase } from "./ticket-database";

// The crms Senior/PWD objects as they stand in production before the drop (#883).
let db: TestDatabase;
beforeAll(async () => {
  db = await startTestDatabase();
  await db.sql.unsafe(`
    create schema crms;
    create table crms.senior_pwd_discount_settings (singleton boolean primary key default true);
    create table crms.senior_pwd_id_reads (verification_id integer primary key);
    create table crms.seen_senior_pwd (verification_id integer primary key);
    create table crms.senior_pwd_sync_state (singleton boolean primary key default true);
    create table crms.notifications (id bigint generated always as identity primary key, kind text not null,
      verification_id integer, order_id integer,
      constraint notifications_kind_check check (kind in ('order-placed', 'payment-review', 'senior-pwd-waiting')));
    insert into crms.notifications (kind, verification_id) values ('senior-pwd-waiting', 7);
    insert into crms.notifications (kind, order_id) values ('order-placed', 1046);
  `);
}, 60_000);
afterAll(async () => { await db?.close(); });

it("drops the Senior/PWD tables, alerts and column, keeps other alerts, and is safe to rerun", async () => {
  const drop = readFileSync("docs/db/crms-senior-pwd-drop.sql", "utf8");
  await db.sql.unsafe(drop);
  await db.sql.unsafe(drop);
  const tables = await db.sql`select table_name from information_schema.tables where table_schema = 'crms'`;
  expect(tables.map(t => t.table_name)).toEqual(["notifications"]);
  expect(await db.sql`select kind, order_id from crms.notifications`).toEqual([{ kind: "order-placed", order_id: 1046 }]);
  expect(await db.sql`select 1 from information_schema.columns where table_schema = 'crms' and column_name = 'verification_id'`).toHaveLength(0);
  await expect(db.sql`insert into crms.notifications (kind) values ('senior-pwd-waiting')`).rejects.toThrow(/notifications_kind_check/);
});
