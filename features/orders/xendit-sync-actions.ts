"use server";

import { revalidatePath } from "next/cache";

import { crmsDatabase } from "@/lib/crms-db";
import { PAYMENTS_MODULE } from "@/lib/portal/config";
import { shopRole } from "@/lib/portal/roles";
import { requireModule } from "@/lib/portal/staff";
import { readXenditLedger } from "@/lib/storefront";

import { parseTransactionPeriod, transactionRange } from "./transactions-ledger";
import {
  MAX_SAVED_LINES, saveXenditBalance, saveXenditSync, XENDIT_SYNC_BALANCE_ONLY, XENDIT_SYNC_MANAGER_ONLY, XENDIT_SYNC_FAILED,
  XENDIT_SYNC_NOT_SAVED, XENDIT_SYNC_PAYMENTS_UNLISTED,
} from "./xendit-log";

/** `partial`: only the balance was saved, or Xendit's payment lines could not be listed. */
export type XenditSyncResult = { ok: true; message: string; partial?: boolean } | { ok: false; reason: string };

/**
 * A Manager copies Xendit's lines for the chosen period, and its balance, into the shop's own log
 * (`crms.xendit_transactions`). This is the only place the Transactions page reaches Xendit's list, so it is never read
 * on page open, prefetch or a timer. Read-only towards Xendit: no money moves. Not optimistic: it waits for Xendit.
 */
export async function syncWithXendit(rawPeriod: string): Promise<XenditSyncResult> {
  const staff = await requireModule(PAYMENTS_MODULE);
  if (shopRole(staff.role) !== "manager") return { ok: false, reason: XENDIT_SYNC_MANAGER_ONLY };
  const read = await readXenditLedger(transactionRange(parseTransactionPeriod(rawPeriod), new Date()));
  if (!read.ok && read.balance) {
    // The balance answered while the list failed (as on 2026-12-08, Xendit's list answering 500): keep the balance.
    try {
      await saveXenditBalance(crmsDatabase(), read.balance, staff);
    } catch (error) {
      console.error("The Xendit balance could not be saved", error);
      return { ok: false, reason: XENDIT_SYNC_NOT_SAVED };
    }
    revalidatePath("/transactions");
    return { ok: true, partial: true, message: XENDIT_SYNC_BALANCE_ONLY };
  }
  if (!read.ok) return { ok: false, reason: XENDIT_SYNC_FAILED[read.failure] };
  const { ledger } = read;
  try {
    await saveXenditSync(crmsDatabase(), ledger, staff);
  } catch (error) {
    console.error("The Xendit sync could not be saved", error);
    return { ok: false, reason: XENDIT_SYNC_NOT_SAVED };
  }
  revalidatePath("/transactions");
  const count = ledger.transactions.length;
  const synced = ledger.truncated
    ? `Synced the newest ${MAX_SAVED_LINES} Xendit lines; choose a shorter period and sync again for the rest.`
    : `Synced ${count} Xendit line${count === 1 ? "" : "s"} and the balance.`;
  // Xendit listed every type but its payments (a fault on its side): the rest is saved, and the Manager is told.
  if (ledger.paymentsUnlisted) return { ok: true, partial: true, message: `${synced} ${XENDIT_SYNC_PAYMENTS_UNLISTED}` };
  return { ok: true, message: synced };
}
