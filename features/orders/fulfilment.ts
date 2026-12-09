import type postgres from "postgres";
import { customerNameSql } from "@/lib/deleted-customer";

import { paymentStatusOf } from "@/features/customer-profiles/rules";
import { ORDER_PHASES, RETURN_STATE_SQL, phaseOf, type OrderPhase, type ReturnState } from "./order-phase";
import type { OrderRow } from "./orders";
import { shownOrdersSql } from "./payment-methods";
import { lalamoveLiveSql } from "./lalamove-live";

export interface FulfilmentOrder extends OrderRow {
  fulfillmentMethod: string;
  paymentMethod: string;
  /** When the Order was delivered (`delivered_at`). Kept after the Customer marks it received. */
  deliveredAt: Date | null;
  /** True when a failed delivery is still open: not rebooked. */
  failedOpen: boolean;
  /** Null until the storefront records a pack, and for legacy Orders. */
  packedBy: { name: string } | null;
  /** Who carries it, once dispatched: Lalamove or Grab, with the rider when known. */
  courier: { name: string; trackingUrl: string | null; rider: string | null } | null;
  /** The latest Lalamove booking made in the app; null for a manual link or an Order not yet booked. */
  lalamove: { status: string; updatedAt: Date } | null;
  /** A Cash on Delivery Order delivered (by Lalamove) before Staff recorded the cash. */
  cashToRecord: boolean;
  /** A Delivery Order whose fee is not quoted yet: `total` is only the subtotal so far. */
  feePending?: boolean;
  /** The Order has a Return that was not cancelled: it is also under Returns. */
  returnOpen?: boolean;
}

/** The stages of a Lalamove delivery, in order: they read as Lalamove's own (Assigning, On going, Picked up, Delivered). */
export const LALAMOVE_STEPS = ["ASSIGNING_DRIVER", "ON_GOING", "PICKED_UP", "COMPLETED"] as const;

/** Lalamove's booking statuses in the shop's words, the same on every page. */
export const LALAMOVE_STATUS_LABELS: Record<string, string> = {
  ASSIGNING_DRIVER: "Assigning",
  ON_GOING: "On going",
  PICKED_UP: "Picked up",
  COMPLETED: "Delivered",
  CANCELED: "Booking cancelled",
  REJECTED: "Booking rejected",
  EXPIRED: "Booking expired",
};

export function lalamoveStatusLabel(status: string): string {
  return LALAMOVE_STATUS_LABELS[status] ?? status.toLowerCase().replace(/_/g, " ");
}

/** The Orders page's card view: the phases, then Returns and All (owner's decision, 2026-12-06). All shows the columns. */
export const ORDER_BOARD_TABS = [
  ...ORDER_PHASES,
  { key: "returns", label: "Returns" },
  { key: "all", label: "All" },
] as const;

/** The Delivery page: nothing there is To pay. All active shows the columns. */
export const DELIVERY_TABS = [
  { key: "all-active", label: "All active" },
  { key: "to-ship", label: "To ship" },
  { key: "to-receive", label: "To receive" },
  { key: "failed", label: "Failed" },
  { key: "delivered", label: "Delivered" },
  { key: "completed", label: "Completed" },
  { key: "cancelled", label: "Cancelled" },
  { key: "returns", label: "Returns" },
  { key: "all", label: "All" },
] as const;

export type FulfilmentTab = (typeof ORDER_BOARD_TABS)[number]["key"] | (typeof DELIVERY_TABS)[number]["key"];

export type FulfilmentBoard = { orders: FulfilmentOrder[] };
export type FulfilmentBoardResult = { ok: true; board: FulfilmentBoard } | { ok: false };

const COMPLETED = ["delivered", "received"];

/** How long finished Orders stay on the boards: Completed by when it was delivered; Cancelled by when it was placed and Returns by when the Return was asked. The list view has every Order. */
export const RECENT_DAYS = 7;
export const RECENT_LIST_DAYS = 30;

/** The Order's phase on the boards. */
export const boardPhaseOf = (order: FulfilmentOrder): OrderPhase => phaseOf(order);

const PHASE_ORDER: OrderPhase[] = ["to-pay", "to-ship", "to-receive", "failed", "delivered", "completed", "cancelled"];

/**
 * Orders under a tab or column: open phases oldest first, Completed newest first by completion. Failed Orders are
 * only on Failed (and All) until the failed delivery is rebooked, so they never sit among the deliveries on the way.
 */
export function ordersOnTab(board: FulfilmentBoard, tab: FulfilmentTab): FulfilmentOrder[] {
  const completedFirst = (a: FulfilmentOrder, b: FulfilmentOrder) => (b.deliveredAt?.getTime() ?? 0) - (a.deliveredAt?.getTime() ?? 0);
  const byPhase = (phase: OrderPhase) => {
    const orders = board.orders.filter((o) => boardPhaseOf(o) === phase);
    return phase === "completed" || phase === "delivered" ? orders.sort(completedFirst) : orders;
  };
  if (tab === "all") return PHASE_ORDER.flatMap(byPhase);
  if (tab === "all-active") return (["to-ship", "to-receive"] as const).flatMap(byPhase);
  if (tab === "returns") return board.orders.filter((o) => o.returnOpen);
  return byPhase(tab);
}

/**
 * Orders in a board column. The last column, Completed, also holds Delivered Orders (still inside their Return window),
 * newest delivery first, so a card marked delivered lands there instead of leaving the board for a day or two.
 */
export function ordersInColumn(board: FulfilmentBoard, key: "to-pay" | "to-ship" | "to-receive" | "completed"): FulfilmentOrder[] {
  if (key !== "completed") return ordersOnTab(board, key);
  return [...ordersOnTab(board, "delivered"), ...ordersOnTab(board, "completed")]
    .sort((a, b) => (b.deliveredAt?.getTime() ?? 0) - (a.deliveredAt?.getTime() ?? 0));
}

/** The Delivery page's board: every Order but those still To pay, which are not ready to ship. */
export function deliveryBoard(board: FulfilmentBoard): FulfilmentBoard {
  return { orders: board.orders.filter((o) => boardPhaseOf(o) !== "to-pay") };
}

/** The storefront permits preparation once Cash on Delivery is confirmed, or payment is accepted. */
export function readyToPrepare(order: { status: string; paymentMethod: string }): boolean {
  return order.status === "paid" || (order.status === "confirmed" && order.paymentMethod === "cash-on-delivery");
}

/**
 * Open Orders (To pay through Failed) oldest first; completed Orders within a rolling seven days of delivery;
 * cancelled Orders placed, and Orders with a Return not cancelled asked, within thirty days.
 */
export async function loadFulfilmentBoard(
  connect: () => postgres.Sql,
  options: { now?: Date } = {},
): Promise<FulfilmentBoardResult> {
  const now = options.now ?? new Date();
  const completedSince = new Date(now.getTime() - RECENT_DAYS * 24 * 60 * 60 * 1000);
  const recentSince = new Date(now.getTime() - RECENT_LIST_DAYS * 24 * 60 * 60 * 1000);
  try {
    const sql = connect();
    const rows = await sql<{
      id: number; status: string; fulfillment_method: string; payment_method: string;
      completed_at: Date | null; window_extended: boolean; return_state: ReturnState; packed_by_name: string | null; failed_open: boolean; failed_reason: string | null; created_at: Date; customer_id: string; full_name: string; total: number; fee_pending: boolean;
      courier: string | null; courier_tracking_url: string | null; rider_name: string | null; cod_collected: boolean;
      lalamove_status: string | null; lalamove_updated_at: Date | null; return_open: boolean; lalamove_live: boolean;
    }[]>`
      select o.id, o.status, o.fulfillment_method, o.payment_method,
        o.delivered_at as completed_at, o.refund_window_extended_at is not null as window_extended, ${sql.unsafe(RETURN_STATE_SQL)} as return_state,
        to_jsonb(o)->>'packed_by_name' as packed_by_name,
        exists (select 1 from public.failed_deliveries f where f.order_id = o.id and f.rebooked_at is null) as failed_open,
        (select f.reason from public.failed_deliveries f where f.order_id = o.id and f.rebooked_at is null order by f.created_at desc limit 1) as failed_reason,
        o.created_at, o.customer_id, ${sql.unsafe(customerNameSql('c'))} as full_name,
        coalesce(o.total_in_centavos, o.subtotal_in_centavos + coalesce(o.delivery_fee_in_centavos, 0)) as total,
        (o.fulfillment_method = 'delivery' and o.total_in_centavos is null and o.delivery_fee_in_centavos is null) as fee_pending,
        o.courier, o.courier_tracking_url, o.rider_name, o.cod_collected_at is not null as cod_collected,
        b.status as lalamove_status, b.updated_at as lalamove_updated_at, ${sql.unsafe(lalamoveLiveSql("o"))} as lalamove_live,
        exists (select 1 from public.order_returns r where r.order_id = o.id and r.status <> 'cancelled') as return_open
      from public.orders o join public.customers c on c.id = o.customer_id
      left join lateral (
        select status, updated_at from public.order_lalamove_bookings where order_id = o.id order by created_at desc limit 1
      ) b on true
      -- Cash on Delivery Orders are hidden while COD_ENABLED is off (on since 2026-12-08).
      where ${sql.unsafe(shownOrdersSql("o"))} and (o.status in ('placed', 'confirmed', 'awaiting payment', 'paid', 'preparing', 'dispatched')
        or (o.status in ('delivered', 'received')
          and o.delivered_at >= ${completedSince}
          and o.delivered_at <= ${now})
        or (o.status = 'cancelled' and o.created_at >= ${recentSince})
        or exists (select 1 from public.order_returns r where r.order_id = o.id and r.status <> 'cancelled' and r.requested_at >= ${recentSince}))
      order by o.created_at, o.id`;
    const lines = rows.length === 0 ? [] : await sql<{ order_id: number; product_name: string; quantity: number }[]>`
      select order_id, product_name, quantity from public.order_lines
      where order_id in ${sql(rows.map(row => row.id))} order by id`;
    const orders: FulfilmentOrder[] = rows.map(row => ({
      id: row.id, status: row.status, fulfillmentMethod: row.fulfillment_method,
      paymentMethod: row.payment_method, deliveredAt: row.completed_at, completedAt: row.completed_at, windowExtended: row.window_extended, returnState: row.return_state, failedOpen: row.failed_open, failedReason: row.failed_reason,
      packedBy: row.packed_by_name ? { name: row.packed_by_name } : null, createdAt: row.created_at,
      customerId: row.customer_id, customerName: row.full_name, total: row.total, feePending: row.fee_pending,
      paymentLabel: paymentStatusOf(row.status),
      courier: row.courier ? { name: row.courier, trackingUrl: row.courier_tracking_url, rider: row.rider_name } : null,
      lalamove: row.lalamove_status && row.lalamove_updated_at ? { status: row.lalamove_status, updatedAt: row.lalamove_updated_at } : null,
      lalamoveLive: row.lalamove_live,
      cashToRecord: row.payment_method === "cash-on-delivery" && COMPLETED.includes(row.status) && !row.cod_collected,
      returnOpen: row.return_open,
      lines: lines.filter(line => line.order_id === row.id).map(line => ({ product: line.product_name, quantity: line.quantity })),
    }));
    return { ok: true, board: { orders } };
  } catch {
    return { ok: false };
  }
}

/** Why packing rolls back when the Customer's cancel request is waiting (epic-crms#914). */
export const CUSTOMER_ASKED_TO_CANCEL = "The Customer asked to cancel.";
