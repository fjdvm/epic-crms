import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";

import { BackButton } from "@/components/shared/back-button";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { BackgroundRefresh } from "@/features/orders/background-refresh";
import { loadDelivery, type DeliveryDetail } from "@/features/orders/delivery-detail";
import { DeliveryDetailView } from "@/features/orders/delivery-detail-view";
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

const isDone = (delivery: DeliveryDetail) => ["delivered", "received"].includes(delivery.status);

/**
 * Asks Lalamove (through the storefront) while the rest of the page is already on screen. When Lalamove gives no road route
 * (a manual booking, or Lalamove not answering) and the Order is still on its way, asks the storefront for the shop-to-pin
 * road route instead, so the map follows the roads (#842).
 */
async function LiveDelivery({ delivery, photoUrl }: { delivery: DeliveryDetail; photoUrl: string | null | undefined }) {
  const read = delivery.booking ? await readLalamoveDetails(delivery.id) : null;
  const details = read?.ok ? read.details : null;
  const route = !isDone(delivery) && delivery.dropOff && !details?.route ? await readDeliveryRoute(delivery.id) : null;
  return (
    <DeliveryDetailView delivery={delivery} photoUrl={photoUrl} now={new Date()} route={route}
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
        <BackgroundRefresh />
        <BackButton href="/delivery" label="Delivery" />
        <Alert variant="destructive">
          <AlertTitle>This delivery is temporarily unavailable</AlertTitle>
          <AlertDescription>CREOMS could not read the store&apos;s Orders. Reload to try again; if it keeps happening, tell whoever maintains CREOMS.</AlertDescription>
        </Alert>
      </div>
    );
  }
  if (!delivery) notFound();
  const photoUrl = await photoUrlOf(delivery);
  const shell = <DeliveryDetailView delivery={delivery} photoUrl={photoUrl} now={new Date()} live={undefined} />;

  return (
    <div className={FRAME}>
      <BackgroundRefresh />
      <div className="shrink-0 space-y-2">
        <BackButton href="/delivery" label="Delivery" />
        <div className="flex flex-wrap items-center gap-3">
          <h1 className="text-2xl font-semibold leading-[normal] text-[#1f1a2e]">Delivery of Order #{delivery.id}</h1>
          <StatusPill status={delivery.status} />
          <Link href={`/orders/${delivery.id}`} prefetch className="text-sm font-medium text-[#5b2a86] underline">Open Order</Link>
        </div>
        <p className="text-sm text-[#6e6680]">{delivery.customerName}</p>
      </div>
      {delivery.booking || (!isDone(delivery) && delivery.dropOff)
        ? <Suspense fallback={shell}><LiveDelivery delivery={delivery} photoUrl={photoUrl} /></Suspense> : shell}
    </div>
  );
}
