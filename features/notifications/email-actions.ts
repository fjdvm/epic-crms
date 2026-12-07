"use server";

import { crmsDatabase } from "@/lib/crms-db";
import { getShell } from "@/lib/portal/staff";

import { isEmailCategory } from "./email-categories";
import { emailHolder, saveEmailPreference, shownCategories } from "./email-preferences";

export type EmailPreferenceOutcome = { ok: true } | { ok: false; reason: "not-held" | "unavailable" };

/** Turns one category's emails on or off for the person asking, and only for a category shown to them. */
export async function setEmailCategory(category: string, on: boolean): Promise<EmailPreferenceOutcome> {
  const { staff, permittedPages } = await getShell();
  if (!isEmailCategory(category) || typeof on !== "boolean" || !shownCategories(emailHolder(staff.role, permittedPages)).includes(category)) {
    return { ok: false, reason: "not-held" };
  }
  try {
    await saveEmailPreference(crmsDatabase(), staff.id, category, !on);
    return { ok: true };
  } catch (error) {
    console.error("The email preference could not be saved", error);
    return { ok: false, reason: "unavailable" };
  }
}
