import type postgres from "postgres";

import type { XenditBalance, XenditLedger, XenditLedgerFailure, XenditTransaction } from "@/lib/storefront";

/**
 * The shop's own copy of Xendit's transaction list and balance (owner's decision, 2026-12-08). The Transactions page
 * reads only this, so opening it never calls Xendit and is never rate-limited; a Manager's "Sync with Xendit" fills it.
 * Online payments and refunds come from the storefront's own records as before; this adds what only Xendit knows
 * (top-ups, payouts made outside CREOMS, and the balance).
 */

/** The most saved lines the ledger lists at once, like Xendit's own cap. */
export const MAX_SAVED_LINES = 500;

/** The last sync: the balance then, and who ran it. */
export interface XenditSync {
  balanceInCentavos: number;
  testMode: boolean;
  /** Xendit had more lines than one sync reads (500). */
  truncated: boolean;
  /** When the balance was last synced. */
  syncedAt: Date;
  syncedByName: string;
  /** When Xendit's transaction lines were last listed; null when only the balance has ever been synced. */
  linesSyncedAt: Date | null;
}

type LineRow = {
  id: string; type: string; status: string; amount: string; channel_code: string | null; channel_category: string | null;
  reference_id: string | null; created_at: Date;
};
const toLine = (r: LineRow): XenditTransaction => ({
  id: r.id, type: r.type, status: r.status, amountInCentavos: Number(r.amount), channelCode: r.channel_code,
  channelCategory: r.channel_category, referenceId: r.reference_id, createdAt: new Date(r.created_at),
});

/** The saved lines created in [from, to), newest first. */
export async function loadSavedXendit(sql: postgres.Sql, range: { from?: Date; to?: Date } = {}): Promise<XenditTransaction[]> {
  const rows = await sql<LineRow[]>`
    select id, type, status, amount_in_centavos::text as amount, channel_code, channel_category, reference_id, created_at
    from crms.xendit_transactions
    where true
      ${range.from ? sql`and created_at >= ${range.from}` : sql``}
      ${range.to ? sql`and created_at < ${range.to}` : sql``}
    order by created_at desc, id desc
    limit ${MAX_SAVED_LINES}`;
  return rows.map(toLine);
}

/** One saved line, for the transaction page when Xendit cannot be reached. */
export async function loadSavedLine(sql: postgres.Sql, id: string): Promise<XenditTransaction | null> {
  const [row] = await sql<LineRow[]>`
    select id, type, status, amount_in_centavos::text as amount, channel_code, channel_category, reference_id, created_at
    from crms.xendit_transactions where id = ${id}`;
  return row ? toLine(row) : null;
}

/** The id of the saved Xendit payment line for an Order (reference `order-<id>`), newest first; null when none is saved. */
export async function savedPaymentLineId(sql: postgres.Sql, orderId: number): Promise<string | null> {
  const [row] = await sql<{ id: string }[]>`
    select id from crms.xendit_transactions
    where upper(type) = 'PAYMENT' and reference_id = ${`order-${orderId}`}
    order by created_at desc limit 1`;
  return row?.id ?? null;
}

/** The last sync, or null before the first one. */
export async function loadLastSync(sql: postgres.Sql): Promise<XenditSync | null> {
  const [row] = await sql<{ balance: string; test_mode: boolean; truncated: boolean; synced_at: Date; synced_by_name: string; lines_synced_at: Date | null }[]>`
    select balance_in_centavos::text as balance, test_mode, truncated, synced_at, synced_by_name, lines_synced_at
    from crms.xendit_sync where singleton`;
  return row ? {
    balanceInCentavos: Number(row.balance), testMode: row.test_mode, truncated: row.truncated,
    syncedAt: new Date(row.synced_at), syncedByName: row.synced_by_name,
    linesSyncedAt: row.lines_synced_at ? new Date(row.lines_synced_at) : null,
  } : null;
}

/**
 * Saves what Xendit answered, in one transaction: new lines are added, and a line Xendit already listed takes its new
 * status (a pending refund that has since succeeded). Lines are never deleted. The balance replaces the last one.
 */
export async function saveXenditSync(sql: postgres.Sql, ledger: XenditLedger, staff: { id: string; name: string }, now = new Date()): Promise<void> {
  await sql.begin(async (tx) => {
    for (const t of ledger.transactions) {
      await tx`
        insert into crms.xendit_transactions
          (id, type, status, amount_in_centavos, channel_code, channel_category, reference_id, created_at, synced_at, synced_by_name)
        values (${t.id}, ${t.type}, ${t.status}, ${t.amountInCentavos}, ${t.channelCode}, ${t.channelCategory}, ${t.referenceId},
          ${t.createdAt}, ${now}, ${staff.name})
        on conflict (id) do update set
          type = excluded.type, status = excluded.status, amount_in_centavos = excluded.amount_in_centavos,
          channel_code = excluded.channel_code, channel_category = excluded.channel_category, reference_id = excluded.reference_id,
          synced_at = excluded.synced_at, synced_by_name = excluded.synced_by_name`;
    }
    await tx`
      insert into crms.xendit_sync (singleton, balance_in_centavos, test_mode, truncated, synced_at, synced_by_id, synced_by_name, lines_synced_at)
      values (true, ${ledger.balanceInCentavos}, ${ledger.testMode}, ${ledger.truncated}, ${now}, ${staff.id}, ${staff.name}, ${now})
      on conflict (singleton) do update set
        balance_in_centavos = excluded.balance_in_centavos, test_mode = excluded.test_mode, truncated = excluded.truncated,
        synced_at = excluded.synced_at, synced_by_id = excluded.synced_by_id, synced_by_name = excluded.synced_by_name,
        lines_synced_at = excluded.lines_synced_at`;
  });
}

/**
 * Saves Xendit's balance alone, when the balance answered but the transaction list did not. The saved lines and when
 * they were listed are kept, so the page still says the lines need a sync.
 */
export async function saveXenditBalance(sql: postgres.Sql, balance: XenditBalance, staff: { id: string; name: string }, now = new Date()): Promise<void> {
  await sql`
    insert into crms.xendit_sync (singleton, balance_in_centavos, test_mode, truncated, synced_at, synced_by_id, synced_by_name, lines_synced_at)
    values (true, ${balance.balanceInCentavos}, ${balance.testMode}, false, ${now}, ${staff.id}, ${staff.name}, null)
    on conflict (singleton) do update set
      balance_in_centavos = excluded.balance_in_centavos, test_mode = excluded.test_mode,
      synced_at = excluded.synced_at, synced_by_id = excluded.synced_by_id, synced_by_name = excluded.synced_by_name`;
}

/** A day without a sync: the page reminds that top-ups and outside payouts may be missing. */
export const SYNC_STALE_MS = 24 * 60 * 60 * 1000;
export const syncIsStale = (sync: Pick<XenditSync, "linesSyncedAt"> | null, now: Date) =>
  !sync?.linesSyncedAt || now.getTime() - sync.linesSyncedAt.getTime() > SYNC_STALE_MS;

/** What a refused sync says. (Kept here: a "use server" file may export only functions.) */
export const XENDIT_SYNC_MANAGER_ONLY = "Only a Manager can sync with Xendit.";
export const XENDIT_SYNC_FAILED: Record<XenditLedgerFailure, string> = {
  "rate-limited": "Xendit is limiting requests right now. Nothing was changed; try again in a few minutes.",
  "key-refused": "Xendit refused the storefront's key. Nothing was changed; check the Xendit key on the storefront.",
  "xendit-error": "Xendit had an error on its side and could not list the transactions. Nothing was changed; try again later.",
  unreachable: "Xendit could not be reached. Nothing was changed; try again in a minute.",
};
/** The balance was saved, but the list failed: what the toast adds after "Synced Xendit's balance.". */
export const XENDIT_SYNC_BALANCE_ONLY = "Synced Xendit's balance, but Xendit could not list the transactions yet; top-ups and payouts made outside CREOMS show after a sync that lists them.";
/** Xendit listed every type but its payments: what the toast says after the count. */
export const XENDIT_SYNC_PAYMENTS_UNLISTED = "Xendit could not list its payment lines just now; online payments show from the shop's own records.";
export const XENDIT_SYNC_NOT_SAVED = "Xendit answered, but CREOMS could not save it. Nothing was changed; try again.";
