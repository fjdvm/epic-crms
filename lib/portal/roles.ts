import type { Staff } from "./client";

export type ShopRole = "staff" | "manager";
/** The owner-level Roles and Admin. They act as a Manager in every way but are never assigned Tickets. */
export const OWNER_ROLES: readonly string[] = ["CEO", "VP", "Vice President", "Admin", "Super Admin"];
/**
 * Portal's existing names remain valid; an unknown Role never acquires shop authority.
 * CEO, VP, CREOMS Manager, General Manager and Admin have the same access and permissions (Admin since 2026-11-29).
 */
export function shopRole(role: string): ShopRole | null {
  switch (role) {
    case "Staff": case "Staff/Employee": case "Staff / Employee": return "staff";
    case "Manager": case "CRMS Manager": case "CREOMS Manager": case "General Manager":
    case "CEO": case "VP": case "Vice President":
    case "Admin": case "Super Admin": return "manager";
    default: return null;
  }
}
export function canWork(staff: Pick<Staff, "role">): boolean {
  return ["staff", "manager"].includes(shopRole(staff.role) ?? "");
}
/** Management is for Manager-level Roles (CEO, VP and Admin included); Staff cannot open it even if a Module reached them. */
export function canManage(staff: Pick<Staff, "role">): boolean {
  return shopRole(staff.role) === "manager";
}
/** Who a Ticket can be assigned to: Staff / Employee, CREOMS Manager and General Manager. Never Admin, CEO, VP or an unknown Role. */
export function isAssignable(role: string): boolean {
  return !OWNER_ROLES.includes(role) && ["staff", "manager"].includes(shopRole(role) ?? "");
}
/**
 * A Role as a person reads it: the product is CREOMS on screen. The Portal still stores "CRMS Manager",
 * and `shopRole` matches that stored value, so only the displayed text changes.
 */
export function roleLabel(role: string): string {
  return role.replace(/\bCRMS\b/g, "CREOMS");
}
export const READ_ONLY_REASON = "Your Role can only view shop work.";
export const READ_ONLY_REFUSAL = { ok: false, reason: "read-only" } as const;
