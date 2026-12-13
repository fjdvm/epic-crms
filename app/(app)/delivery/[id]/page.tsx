import { notFound } from "next/navigation";
import { Suspense } from "react";

import Link from "next/link";

import { BackButton } from "@/components/shared/back-button";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { CancelDispatched, CancellationNote } from "@/features/orders/cancel-dispatched";
import { loadCancellationState } from "@/features/orders/cancellation-state";
import { loadDelivery, type DeliveryDetail } from "@/features/orders/delivery-detail";
import { DeliveryDetailView } from "@/features/orders/delivery-detail-view";
import { transactionOrder, type TransactionOrder } from "@/features/orders/transaction-detail";
import { StatusPill } from "@/features/orders/status-pill";
import { gatewayFileStorage } from "@/lib/gateway";
import { FULFILMENT_MODULE } from "@/lib/portal/config";
import { shopRole } from "@/lib/portal/roles";
import { requireModule } from "@/lib/portal/staff";
import { readDeliveryRoute, readLalamoveDetails } from "@/lib/storefront";
import { ticketsDatabase } from "@/lib/tickets-db";

const FRAME = "flex h-[calc(100vh-4rem)] flex-col gap-5 overflow-hidden px-8 py-7";

async function photoUrlOf(delivery: DeliveryDetail): Promise<string | null | undefined> {
  if (!delivery.deliveryPhotoFileId) return undefined;
  try {
    return await gatewayFileStorage.viewUrl(delivery.deliveryPhotoFileId);
  } catch (error) {
    console.error(`The Delivery photo of Order #${delivery.id} could not be reached`, error);
    return null;
  }
}

/**
 * Asks Lalamove (through the storefront) while the rest of the page is already on screen. When Lalamove gives no road route
 * (a manual booking, or Lalamove not answering), asks the storefront for the shop-to-pin road route instead, so the map
 * follows the roads, also once delivered (#842).
 */
async function LiveDelivery({ delivery, order, photoUrl }: { delivery: DeliveryDetail; order: TransactionOrder | null; photoUrl: string | null | undefined }) {
  const read = delivery.booking ? await readLalamoveDetails(delivery.id) : null;
  const details = read?.ok ? read.details : null;
  const route = delivery.dropOff && !details?.route ? await readDeliveryRoute(delivery.id) : null;
  return (
    <DeliveryDetailView delivery={delivery} order={order} photoUrl={photoUrl} now={new Date()} route={route}
      live={read ? details : null} liveProblem={read && !read.ok ? read.reason : null} />
  );
}

/**
 * One delivery's details: the map, the rider, Lalamove's own status, the proof and the cash. Lalamove bookings are read live
 * from Lalamove on open and on Refresh; manual bookings show what Staff entered. Re-renders live when the Order changes.
 */
export default async function DeliveryPage({ params }: PageProps<"/delivery/[id]">) {
  const staff = await requireModule(FULFILMENT_MODULE);
  const { id } = await params;
  if (!/^\d{1,9}$/.test(id)) notFound();

  const role = shopRole(staff.role);
  let delivery: DeliveryDetail | null;
  try {
    // Rider details go only to Staff and Managers.
    delivery = await loadDelivery(ticketsDatabase(), Number(id), role === "staff" || role === "manager");
  } catch (error) {
    console.error(`The Delivery of Order #${id} could not be read`, error);
    return (
      <div className={FRAME}>
        <BackButton href="/delivery" label="Delivery" />
        <Alert variant="destructive">
          <AlertTitle>This delivery is temporarily unavailable</AlertTitle>
          <AlertDescription>CREOMS could not read the store&apos;s Orders. Reload to try again; if it keeps happening, tell whoever maintains CREOMS.</AlertDescription>
        </Alert>
      </div>
    );
  }
  if (!delivery) notFound();
  // A dispatched delivery can be cancelled here too (owner's request, 2026-12-13): the same request, approval and settlement
  // as on the Order page, so Staff see "Request approval…" and a Manager decides and settles.
  const dispatched = delivery.status === "dispatched";
  // The Order's items and totals, with its link, replace the old "Open Order" link; the page still opens if they cannot be read.
  const [photoUrl, order, cancellation] = await Promise.all([
    photoUrlOf(delivery),
    transactionOrder(ticketsDatabase(), delivery.id).catch((error) => {
      console.error(`The Order details of Delivery #${delivery.id} could not be read`, error);
      return null;
    }),
    dispatched ? loadCancellationState(delivery.id) : Promise.resolve(null),
  ]);
  const shell = <DeliveryDetailView delivery={delivery} order={order} photoUrl={photoUrl} now={new Date()} live={undefined} />;

  return (
    <div className={FRAME}>
      <div className="shrink-0 space-y-2">
        <BackButton href="/delivery" label="Delivery" />
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="space-y-2">
            <div className="flex flex-wrap items-center gap-3">
              <h1 className="text-2xl font-semibold leading-[normal] text-[#1f1a2e]">Delivery of Order #{delivery.id}</h1>
              <StatusPill order={delivery} />
            </div>
            <p className="text-sm text-[#6e6680]">{delivery.customerName}</p>
          </div>
          {dispatched && (role === "staff" || role === "manager") && (
            <div className="flex flex-wrap items-center justify-end gap-2 [&_a]:inline-flex [&_a]:h-10 [&_a]:items-center [&_button]:h-10 [&_button]:rounded-lg">
              {delivery.fulfillmentMethod === "delivery" && (
                <Link href={`/orders/${delivery.id}/failed-delivery`} className="rounded-lg border border-[#e4e4e7] bg-white px-4 text-sm font-medium text-[#18181b] hover:bg-[#f4f4f5]">
                  Failed delivery
                </Link>
              )}
              <CancelDispatched id={delivery.id} total={delivery.total} paymentMethod={delivery.paymentMethod} role={role} state={cancellation} fulfillmentMethod={delivery.fulfillmentMethod} />
            </div>
          )}
        </div>
        <CancellationNote state={cancellation} />
      </div>
      {delivery.booking || delivery.dropOff
        ? <Suspense fallback={shell}><LiveDelivery delivery={delivery} order={order} photoUrl={photoUrl} /></Suspense> : shell}
    </div>
  );
}
