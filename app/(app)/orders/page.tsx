import { cookies } from "next/headers";
import { after } from "next/server";
import { Suspense } from "react";

import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { BackgroundRefresh } from "@/features/orders/background-refresh";
import { loadFulfilmentBoard } from "@/features/orders/fulfilment";
import { OrderBoardView } from "@/features/orders/order-board";
import { OrderListView, type OrderListParams } from "@/features/orders/order-list";
import { OrdersSkeleton } from "@/features/orders/orders-skeleton";
import { LIST_FILTERS, loadOrders } from "@/features/orders/orders";
import { reconcileStorefrontLalamove } from "@/lib/storefront";
import { ticketsDatabase } from "@/lib/tickets-db";
import { FULFILMENT_MODULE, ORDERS_MODULE, PRODUCTS_STOCKS_MODULE } from "@/lib/portal/config";
import { loadCodFlagsForOrders } from "@/features/orders/cod-actions";
import { flagFor } from "@/features/orders/failed-delivery";
import { loadFailedDeliveryFlags } from "@/features/orders/failed-delivery-flag";
import type { ListFailedDeliveryFlags } from "@/features/orders/order-list";
import { shopRole } from "@/lib/portal/roles";
import { heldModules, requireModule } from "@/lib/portal/staff";
import { resolveView, VIEW_COOKIES } from "@/features/orders/view-preference";
import { PageHeader } from "./page-header";

type SearchParams = Promise<Record<string, string | string[] | undefined>>;

function first(value: string | string[] | undefined): string {
  return (Array.isArray(value) ? value[0] : value) ?? "";
}

// Nothing here waits on the Portal or the database, so the header and skeleton reach the browser at once.
export default async function OrdersPage({ searchParams }: { searchParams: SearchParams }) {
  const raw = await searchParams;
  const tab = LIST_FILTERS.find((t) => t === first(raw.tab)) ?? "all";
  const page = Math.max(1, Number.parseInt(first(raw.page), 10) || 1);

  // Bare `/orders` (the sidebar, a back link, a reload) opens the view the user last chose. A link to a tab or page
  // means the table, and a `view` in the URL always wins.
  const bare = !first(raw.tab) && !first(raw.page);
  const view = resolveView(raw.view, bare ? (await cookies()).get(VIEW_COOKIES.orders)?.value : undefined);

  const params: OrderListParams = { tab, page, view };
  // A Lalamove delivery completed while its webhook was missed moves to Completed; the page never waits for it.
  after(reconcileStorefrontLalamove);

  return (
    <div className="flex h-[calc(100vh-4rem)] flex-col gap-5 overflow-hidden px-8 py-7">
      <BackgroundRefresh />
      {/* Keyed so switching tab or page shows the skeleton at once instead of holding the old tab until the data lands. */}
      <Suspense
        key={`${view}:${tab}:${page}`}
        fallback={
          <>
            <PageHeader />
            <OrdersSkeleton params={params} />
          </>
        }
      >
        <OrdersData params={params} />
      </Suspense>
    </div>
  );
}

async function OrdersData({ params }: { params: OrderListParams }) {
  const staff = await requireModule(ORDERS_MODULE);
  if (params.view === "cards") return <OrdersBoard params={params} />;

  const [held, result] = await Promise.all([
    heldModules([PRODUCTS_STOCKS_MODULE, FULFILMENT_MODULE]),
    loadOrders(ticketsDatabase, params),
  ]);
  const links = { stock: held.includes(PRODUCTS_STOCKS_MODULE) };

  if (!result.ok) return <Unavailable links={links} />;

  const { list } = result;
  // Flags are for Staff and Managers; Admin see none. A failure to work them out leaves the list as it was.
  const role = shopRole(staff.role);
  const flagged = role === "staff" || role === "manager" ? await loadCodFlagsForOrders(list.rows.map((r) => r.id)) : null;
  // A failed delivery the Customer caused on another Order (owner's decision, 2026-12-07), keyed by Order for each row.
  const customerFlags = role === "staff" || role === "manager" ? await loadFailedDeliveryFlags(ticketsDatabase, list.rows.map((r) => r.customerId)) : null;
  const failedDeliveryFlags: ListFailedDeliveryFlags = Object.fromEntries(list.rows.flatMap((r) => {
    const flag = flagFor(customerFlags?.get(r.customerId), r.id);
    return flag ? [[r.id, flag]] : [];
  }));

  return (
    <>
      <PageHeader count={list.counts.all} links={links} />
      <OrderListView
        list={list}
        params={{ tab: params.tab, page: list.page }}
        codFlags={flagged?.ok ? flagged.flags : {}}
        failedDeliveryFlags={failedDeliveryFlags}
        canMove={held.includes(FULFILMENT_MODULE)}
      />
    </>
  );
}

/**
 * The card view: the Orders board, on the Orders page. Moving an Order on (pack, dispatch, deliver) needs the
 * Fulfilment Module, so without it the board is read-only.
 */
async function OrdersBoard({ params }: { params: OrderListParams }) {
  const [held, result] = await Promise.all([
    heldModules([PRODUCTS_STOCKS_MODULE, FULFILMENT_MODULE]),
    loadFulfilmentBoard(ticketsDatabase),
  ]);
  const links = { stock: held.includes(PRODUCTS_STOCKS_MODULE) };

  if (!result.ok) return <Unavailable links={links} />;

  return (
    <>
      <PageHeader count={null} links={links} />
      <OrderBoardView board={result.board} params={params} canMove={held.includes(FULFILMENT_MODULE)} />
    </>
  );
}

function Unavailable({ links }: { links: { stock: boolean } }) {
  return (
    <>
      <PageHeader links={links} />
      <Alert variant="destructive">
        <AlertTitle>Orders are temporarily unavailable</AlertTitle>
        <AlertDescription>
          CREOMS could not read the store&apos;s Orders. Reload to try again; if it keeps happening,
          tell whoever maintains CREOMS.
        </AlertDescription>
      </Alert>
    </>
  );
}
