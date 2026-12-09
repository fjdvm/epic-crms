"use server";

import { saveAutomaticChecks as save } from "@/features/settings/automatic-checks-server";
import { setServiceTargets } from "@/features/tickets/service-level-store";
import { crmsDatabase } from "@/lib/crms-db";
import { gatewayAuditTrail } from "@/lib/gateway";
import { requireManagement } from "@/lib/portal/staff";

import { changeCartLimit } from "./cart-limit";
import { changePaymentWindow } from "./payment-window";
import { changeHoliday, refreshHolidaysAsManager, setWorkingHours, type HolidayChange } from "./working-hours";

type Saved = { ok: true } | { ok: false; reason: string };

/** Each action re-checks the Module and the Manager-level Role on the server; the store checks the Role again. Never optimistic. */
export async function changeServiceLevels(firstReplyHours: number, resolveHours: number): Promise<Saved> {
  const staff = await requireManagement();
  try {
    const result = await setServiceTargets(crmsDatabase(), gatewayAuditTrail, staff, { firstReplyHours, resolveHours });
    return result.ok ? { ok: true } : result;
  } catch (error) {
    console.error("Service levels could not be saved", error);
    return { ok: false, reason: "CREOMS could not save the Service levels. Nothing was saved." };
  }
}

export async function changeAutomaticChecks(checks: unknown): Promise<Saved> {
  const staff = await requireManagement();
  try {
    const result = await save(crmsDatabase(), gatewayAuditTrail, staff, checks);
    return result.ok ? { ok: true } : result;
  } catch (error) {
    console.error("Automatic checks could not be saved", error);
    return { ok: false, reason: "CREOMS could not save the Automatic checks. Nothing was saved." };
  }
}

/** Never optimistic: the window decides how long Customers have to pay. */
export async function changePaymentWindowHours(input: string): Promise<Saved> {
  const staff = await requireManagement();
  try {
    const result = await changePaymentWindow(crmsDatabase(), gatewayAuditTrail, staff, input);
    return result.ok ? { ok: true } : result;
  } catch (error) {
    console.error("Payment window could not be saved", error);
    return { ok: false, reason: "CREOMS could not save the payment window. Nothing was saved." };
  }
}

/** Never optimistic: the limit decides how much of one item every Customer can order. */
export async function changeCartLimitAction(input: string): Promise<Saved> {
  const staff = await requireManagement();
  try {
    const result = await changeCartLimit(crmsDatabase(), gatewayAuditTrail, staff, input);
    return result.ok ? { ok: true } : result;
  } catch (error) {
    console.error("Cart limit could not be saved", error);
    return { ok: false, reason: "CREOMS could not save the cart limit. Nothing was saved." };
  }
}

/** Working hours (#881): when the team is away, the AI answers Conversations. Never optimistic. */
export async function changeWorkingHours(week: unknown): Promise<Saved> {
  const staff = await requireManagement();
  try {
    return await setWorkingHours(crmsDatabase(), gatewayAuditTrail, staff, week);
  } catch (error) {
    console.error("Working hours could not be saved", error);
    return { ok: false, reason: "CREOMS could not save the Working hours. Nothing was saved." };
  }
}

/** Add, observe or remove a holiday. Never optimistic. */
export async function changeHolidays(change: HolidayChange): Promise<Saved> {
  const staff = await requireManagement();
  try {
    return await changeHoliday(crmsDatabase(), gatewayAuditTrail, staff, change);
  } catch (error) {
    console.error("Holidays could not be saved", error);
    return { ok: false, reason: "CREOMS could not save the holiday. Nothing was saved." };
  }
}

/** Fetch the Philippines' holidays again from the online list. Never optimistic. */
export async function refreshHolidayList(): Promise<Saved & { added?: number }> {
  const staff = await requireManagement();
  try {
    return await refreshHolidaysAsManager(crmsDatabase(), gatewayAuditTrail, staff);
  } catch (error) {
    console.error("Holidays could not be refreshed", error);
    return { ok: false, reason: "CREOMS could not save the holidays. The saved list still applies." };
  }
}
