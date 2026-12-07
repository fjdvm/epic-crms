"use server";

import { crmsDatabase } from "@/lib/crms-db";
import { gatewayAuditTrail } from "@/lib/gateway";
import { MANAGEMENT_MODULE } from "@/lib/portal/config";
import { recordUpload } from "@/features/files/server";
import { directFileStorage } from "@/features/files/storage";
import { requireModule } from "@/lib/portal/staff";

import type { PaymentAccountInput } from "./payment-account-format";
import { addPaymentAccount, deletePaymentAccount, editPaymentAccount, setPaymentAccountActive, setPaymentAccountQr, setPaymentMethodEnabled } from "./payment-accounts";

/** Re-checks the Module on the server; the Role is checked again inside the add itself. */
export async function createPaymentAccount(input: PaymentAccountInput): Promise<{ ok: true } | { ok: false; reason: string }> {
  const staff = await requireModule(MANAGEMENT_MODULE);
  try {
    return await addPaymentAccount(crmsDatabase(), gatewayAuditTrail, staff, input);
  } catch (error) {
    console.error("Payment account could not be saved", error);
    return { ok: false, reason: "CREOMS could not save the Payment account. Try again in a moment." };
  }
}

/** The upload itself went straight to File Storage; this only attaches the confirmed image, or removes it with a null reference. */
export async function changePaymentAccountQr(accountId: string, reference: string | null): Promise<{ ok: true } | { ok: false; reason: string }> {
  const staff = await requireModule(MANAGEMENT_MODULE);
  if (!isAccountId(accountId) || (reference !== null && (typeof reference !== "string" || reference.length > 2000))) return NOT_FOUND;
  try {
    return await setPaymentAccountQr(crmsDatabase(), gatewayAuditTrail, {
      claim: async (ref, staffId) => { const u = await recordUpload(MANAGEMENT_MODULE, ref, staffId); return u ? { fileId: u.fileId, filename: u.filename } : null; },
      remove: (fileId) => directFileStorage.remove(fileId),
    }, staff, accountId, reference);
  } catch (error) {
    console.error("Payment account QR could not be saved", error);
    return { ok: false, reason: "CREOMS could not save the QR image. Try again in a moment." };
  }
}

type Result = { ok: true } | { ok: false; reason: string };
/** An account id from the browser is text of a sane length; anything else names no account. */
const NOT_FOUND = { ok: false as const, reason: "That Payment account no longer exists. Refresh the page." };
const isAccountId = (id: unknown): id is string => typeof id === "string" && id.length > 0 && id.length <= 100;
async function guarded(what: string, run: (staff: Awaited<ReturnType<typeof requireModule>>) => Promise<Result>): Promise<Result> {
  const staff = await requireModule(MANAGEMENT_MODULE);
  try { return await run(staff); } catch (error) {
    console.error(`Payment ${what} failed`, error);
    return { ok: false, reason: `CREOMS could not ${what}. Try again in a moment.` };
  }
}
export async function updatePaymentAccount(id: string, input: PaymentAccountInput): Promise<Result> {
  if (!isAccountId(id)) return guarded("save the Payment account", async () => NOT_FOUND);
  return guarded("save the Payment account", (s) => editPaymentAccount(crmsDatabase(), gatewayAuditTrail, s, id, input));
}
export async function switchPaymentAccount(id: string, active: boolean): Promise<Result> {
  if (!isAccountId(id)) return guarded("change the Payment account", async () => NOT_FOUND);
  if (typeof active !== "boolean") return guarded("change the Payment account", async () => ({ ok: false, reason: "Choose on or off." }));
  return guarded("change the Payment account", (s) => setPaymentAccountActive(crmsDatabase(), gatewayAuditTrail, s, id, active));
}
export async function switchPaymentMethod(method: string, enabled: boolean): Promise<Result> {
  return guarded("change the payment method", (s) => setPaymentMethodEnabled(crmsDatabase(), gatewayAuditTrail, s, method, enabled));
}
export async function removePaymentAccount(id: string): Promise<Result> {
  if (!isAccountId(id)) return guarded("delete the Payment account", async () => NOT_FOUND);
  return guarded("delete the Payment account", (s) => deletePaymentAccount(crmsDatabase(), gatewayAuditTrail, { remove: (f) => directFileStorage.remove(f) }, s, id));
}
