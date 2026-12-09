import { after } from "next/server";

export type StaffList = "tickets" | "customers" | "orders";

/** Posts the list's name to the gateway, which every open Staff socket hears. Throws on refusal; callers schedule it. */
export async function postStaffListChanged(topic: StaffList, fetcher: typeof fetch = fetch): Promise<void> {
  const base = process.env.CREOMS_GATEWAY_URL?.replace(/\/$/, "");
  const key = process.env.CREOMS_GATEWAY_CALLER_KEY;
  if (!base || !key) throw new Error("Staff live gateway is not configured");
  // Orders, Returns and Approvals share the payload-free Orders signal the storefront also sends.
  const orders = topic === "orders";
  const response = await fetcher(`${base}/notifications/${orders ? "orders/changed" : "staff/changed"}`, {
    method: "POST",
    headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
    body: JSON.stringify(orders ? {} : { topic }),
    cache: "no-store", redirect: "error", signal: AbortSignal.timeout(5_000),
  });
  if (!response.ok) throw new Error(`Staff ${topic} signal refused: ${response.status}`);
}

/**
 * Tells other open Tickets or Clients pages, of every Staff member, that the list changed, so they refetch it through
 * their own permission checks. Carries no record. Runs after the response; a failure is logged and never undoes the change.
 */
export function signalStaff(topic: StaffList): void {
  try {
    after(async () => {
      try {
        await postStaffListChanged(topic);
      } catch (error) {
        console.error(`Staff ${topic} signal could not be sent`, error);
      }
    });
  } catch (error) {
    console.error(`Staff ${topic} signal could not be scheduled`, error);
  }
}
