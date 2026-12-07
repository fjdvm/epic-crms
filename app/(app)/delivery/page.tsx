import { cookies } from "next/headers";
import { after } from "next/server";
import Link from "next/link";

import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { BackgroundRefresh } from "@/features/orders/background-refresh";
import { mayReadFulfilmentReport } from "@/features/reports/fulfilment-report";
import { deliveryBoard, loadFulfilmentBoard } from "@/features/orders/fulfilment";
import { FulfilmentBoardView } from "@/features/orders/fulfilment-board";
import { DeliveryListView } from "@/features/orders/delivery-list";
import { DeliveryViewToggle, parseDeliveryView } from "@/features/orders/delivery-view-toggle";
import { PAGE_FRAME } from "@/features/orders/fulfilment-layout";
import { VIEW_COOKIES } from "@/features/orders/view-preference";
import { FULFILMENT_MODULE } from "@/lib/portal/config";
import { requireModule } from "@/lib/portal/staff";
import { reconcileStorefrontLalamove } from "@/lib/storefront";
import { ticketsDatabase } from "@/lib/tickets-db";

type SearchParams = Promise<Record<string, string | string[] | undefined>>;

export default async function DeliveryPage({ searchParams }: { searchParams: SearchParams }) {
  const staff = await requireModule(FULFILMENT_MODULE);
  // No view in the URL (the sidebar, a back link, a reload of `/delivery`): the one the user last chose.
  const view = parseDeliveryView((await searchParams).view, (await cookies()).get(VIEW_COOKIES.delivery)?.value);

  const result = await loadFulfilmentBoard(ticketsDatabase);
  // A Lalamove delivery completed while its webhook was missed moves to Completed; the page never waits for it.
  after(reconcileStorefrontLalamove);

  return (
    <div className={PAGE_FRAME}>
      <BackgroundRefresh />
      <div className="flex items-start gap-2">
       <div className="flex-1 space-y-1">
        <h1 className="text-2xl font-semibold leading-[normal] text-[#1f1a2e]">Delivery</h1>
        <p className="text-sm leading-[normal] text-[#6e6680]">
          Every delivery and where it is now. Open one for the map, the rider and the courier&apos;s own status. Lalamove deliveries are marked delivered as soon as Lalamove completes them.
        </p>
       </div>
       <DeliveryViewToggle view={view} />
       {mayReadFulfilmentReport(staff.role) && (
        <Link href="/delivery/reports" prefetch className="rounded-lg border border-[#e4e4e7] bg-white px-3.5 py-2 text-sm font-medium text-[#18181b]">
          Reports
        </Link>
       )}
      </div>
      {result.ok ? (
        view === "cards" ? <FulfilmentBoardView board={deliveryBoard(result.board)} /> : <DeliveryListView board={deliveryBoard(result.board)} />
      ) : (
        <Alert variant="destructive">
          <AlertTitle>Delivery is temporarily unavailable</AlertTitle>
          <AlertDescription>
            CREOMS could not read the store&apos;s Orders. Reload to try again; if it keeps happening, tell whoever
            maintains CREOMS.
          </AlertDescription>
        </Alert>
      )}
    </div>
  );
}
