import { cache } from "react";
import { cookies, headers } from "next/headers";
import { redirect } from "next/navigation";
import { accessFor } from "./access";
import { DEV_ROLE_COOKIE, isDevRole } from "./dev-bypass";
import type { Staff } from "./client";
import { LOGIN_PATH, MANAGEMENT_MODULE, NO_ACCESS_PATH, ORDER_DETAIL_MODULES, SESSION_COOKIE, UNAVAILABLE_PATH } from "./config";
import { AI_INSIGHTS_PAGE } from "./pages";
import { safeReturnTo } from "./return-to";
import { isAssignable, shopRole } from "./roles";
import * as crmsDb from "@/lib/crms-db";
import { noteStaffActivity } from "@/features/tickets/staff-activity";

/**
 * Someone who can answer Tickets is using CREOMS, so the AI does not answer for the team (#881). Written from this
 * request, at most once a minute, never awaited and never on a timer.
 */
function noteActive(staff: Staff) {
  // Its own connection, never the request's. (A test that replaces the database module has none, and skips this.)
  if (!isAssignable(staff.role)) return;
  try {
    const connect = crmsDb.activityDatabase;
    if (typeof connect === "function") void noteStaffActivity(connect, staff);
  } catch {
    // Never let noting activity affect the request.
  }
}

/** One access checker per page load, so the Portal is asked once however many callers there are. */
const requestAccess = cache(async () => {
  const jar = await cookies();
  const devRole = jar.get(DEV_ROLE_COOKIE)?.value;

  return accessFor(jar.get(SESSION_COOKIE)?.value, { devRole: isDevRole(devRole) ? devRole : undefined });
});

/** Stops the request when the Portal can't answer or the session is gone; otherwise hands the answer back. */
async function proceed<T extends { decision: string }>(
  result: T,
): Promise<Exclude<T, { decision: "invalid" | "unavailable" }>> {
  if (result.decision === "unavailable") {
    const returnTo = safeReturnTo((await headers()).get("x-return-to"));
    redirect(`${UNAVAILABLE_PATH}?returnTo=${encodeURIComponent(returnTo)}`);
  }

  if (result.decision === "invalid") {
    const returnTo = safeReturnTo((await headers()).get("x-return-to"));
    redirect(`${LOGIN_PATH}?returnTo=${encodeURIComponent(returnTo)}`);
  }

  return result as Exclude<T, { decision: "invalid" | "unavailable" }>;
}

/**
 * Call at the top of every page and data-loading action. Layouts do not re-run on client
 * navigation, so the page itself must prove the Staff member holds its Module.
 */
export async function requireModule(module: string): Promise<Staff> {
  const access = await requestAccess();
  const result = await proceed(await access.check(module));

  if (result.decision === "denied") {
    await access.recordDenial(module);
    redirect(NO_ACCESS_PATH);
  }

  noteActive(result.staff);
  return result.staff;
}

/** The Management pages (Approvals and Commerce Settings): the Module and a Manager-level Role. The access check refuses anyone else. */
export async function requireManagement(): Promise<Staff> {
  return requireModule(MANAGEMENT_MODULE);
}

/** Like requireModule, for a page that opens with any one of several Modules. */
export async function requireAnyModule(modules: readonly string[]): Promise<Staff> {
  const access = await requestAccess();
  const result = await proceed(await access.checkAny(modules));

  if (result.decision === "denied") {
    await Promise.all(modules.map(module => access.recordDenial(module)));
    redirect(NO_ACCESS_PATH);
  }

  noteActive(result.staff);
  return result.staff;
}

/** Which of these Modules the Staff member holds, so a page shows only the actions they allow. */
export async function heldModules(modules: readonly string[]): Promise<string[]> {
  const access = await requestAccess();
  const results = await Promise.all(modules.map((module) => access.check(module)));

  // A Module the Portal could not answer is not held: hiding a button is safe, and the action checks again.
  return modules.filter((_, i) => results[i].decision === "allowed");
}

/** Whether the Staff member may open the Order detail page, for pages that link to it but don't need it. */
export async function canOpenOrders(): Promise<boolean> {
  const result = await proceed(await (await requestAccess()).checkAny(ORDER_DETAIL_MODULES));

  return result.decision === "allowed";
}

/** The Staff member and the pages they may open, for the shell. No Module at all means no access. */
export async function getShell(): Promise<{ staff: Staff; permittedPages: string[] }> {
  const result = await proceed(await (await requestAccess()).overview());

  if (result.decision === "denied") {
    redirect(NO_ACCESS_PATH);
  }

  return { staff: result.staff, permittedPages: shellPages(result.pages, result.staff.role) };
}

/** The Module pages plus AI insights, which is part of Overview rather than a Module of its own. */
export function shellPages(modulePages: readonly string[], role: string): string[] {
  // Refund requests are for Manager-level Roles only (owner's decision, 2026-12-13), whatever the Portal grants Staff.
  const pages = modulePages.filter((page) => page !== REFUND_REQUESTS_PAGE || shopRole(role) === "manager");
  // AI Insights is part of the Overview (Dashboard) Module, for every shop Role holding it (owner's decision, 2026-11-30).
  if (modulePages.includes("/dashboard") && canSeeAiInsights(role)) pages.push(AI_INSIGHTS_PAGE);
  return pages;
}

/** The Refund requests page, shown only to Manager-level Roles (owner's decision, 2026-12-13). */
export const REFUND_REQUESTS_PAGE = "/refund-requests";

/** Staff and Manager-level Roles (Admin included) open AI insights alike (owner's decision, 2026-11-30); unknown Roles never. */
export function canSeeAiInsights(role: string): boolean {
  return shopRole(role) !== null;
}

/** Where `/` goes: the first page the Staff member may open, or the "no access" page. */
export async function homePage(): Promise<string> {
  const result = await proceed(await (await requestAccess()).overview());

  if (result.decision !== "allowed") return NO_ACCESS_PATH;
  // The same pages the sidebar offers, so a page refused to this Role (Refund requests for Staff) is never home.
  return shellPages(result.pages, result.staff.role)[0] ?? NO_ACCESS_PATH;
}
