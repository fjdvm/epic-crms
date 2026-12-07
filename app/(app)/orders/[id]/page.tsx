import { notFound } from "next/navigation";

import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { BackgroundRefresh } from "@/features/orders/background-refresh";
import { OrderDetailView } from "@/features/orders/order-detail";
import { loadLossWriteOffs } from "@/features/orders/loss-write-offs";
import { loadCodFlags } from "@/features/orders/cod-actions";
import { flagFor } from "@/features/orders/failed-delivery";
import { loadFailedDeliveryFlags } from "@/features/orders/failed-delivery-flag";
import { loadDispatchRecord } from "@/features/orders/dispatch-record-read";
import { loadOrder } from "@/features/orders/orders";
import { matchingPaymentAccounts } from "@/features/orders/payment-account-options";
import { loadCancellationState } from "@/features/orders/cancellation-state";
import { CANCEL_REQUEST_STATUSES, loadCancelRequest } from "@/features/orders/cancel-request-state";
import { loadLineReservations } from "@/features/orders/stock";
import { loadEmbeddedReturns } from "@/features/returns/returns";
import { loadOrderReturnSummary } from "@/features/returns/outcome";
import { gatewayFileStorage } from "@/lib/gateway";
import { FULFILMENT_MODULE, ORDERS_MODULE, ORDER_DETAIL_MODULES, RETURNS_MODULE } from "@/lib/portal/config";
import { shopRole } from "@/lib/portal/roles";
import { heldModules, requireAnyModule } from "@/lib/portal/staff";
import { ticketsDatabase } from "@/lib/tickets-db";

export default async function OrderPage({ params }: { params: Promise<{ id: string }> }) {
  const staff = await requireAnyModule(ORDER_DETAIL_MODULES);

  const { id } = await params;
  if (!/^\d{1,9}$/.test(id)) notFound();

  const [result, modules] = await Promise.all([
    loadOrder(ticketsDatabase, Number(id)),
    heldModules(ORDER_DETAIL_MODULES),
  ]);

  if (!result.ok) {
    return (
      <div className="p-md sm:p-lg">
        <BackgroundRefresh />
        <Alert variant="destructive">
          <AlertTitle>This Order is temporarily unavailable</AlertTitle>
          <AlertDescription>
            CREOMS could not read the store&apos;s Orders. Reload to try again; if it keeps happening, tell
            whoever maintains CREOMS.
          </AlertDescription>
        </Alert>
      </div>
    );
  }

  if (!result.order) notFound();

  // Only an Order with no Delivery fee yet is about to be confirmed, so only it needs the Payment accounts for the dropdown.
  const order = result.order.deliveryFee === null
    ? { ...result.order, paymentAccounts: await matchingPaymentAccounts(result.order.paymentMethod) }
    : result.order;
  let deliveryPhotoUrl: string | null | undefined;
  if (order.deliveryPhotoFileId) {
    try {
      deliveryPhotoUrl = await gatewayFileStorage.viewUrl(order.deliveryPhotoFileId);
    } catch (error) {
      console.error(`The Delivery photo of Order #${order.id} could not be reached`, error);
      deliveryPhotoUrl = null;
    }
  }

  // The Returns themselves belong to the Returns Module, so nobody else's page loads them.
  // How its Returns ended (and what a Replacement Order replaces) is part of the Order, so every viewer gets that summary.
  const [returns, reservations, returnSummary] = await Promise.all([
    modules.includes(RETURNS_MODULE) ? loadEmbeddedReturns(ticketsDatabase, { orderId: order.id }) : [],
    loadLineReservations(ticketsDatabase, order.id),
    loadOrderReturnSummary(ticketsDatabase, order.id),
  ]);

  const cancellation = order.status === "dispatched" && modules.includes(FULFILMENT_MODULE) ? await loadCancellationState(order.id) : null;
  // A cancelled Order's company loss in IMS, for those who hold Fulfilment (where the settlement and Retry live).
  const lossWriteOffs = order.status === "cancelled" && modules.includes(FULFILMENT_MODULE) ? await loadLossWriteOffs(order.id) : null;
  const cancelRequest = CANCEL_REQUEST_STATUSES.includes(order.status) ? await loadCancelRequest(order.id) : null;
  const role = shopRole(staff.role);
  // Flags are for Staff and Managers who hold Orders; Admin see none, and a Customer never reaches this page.
  const codResult = modules.includes(ORDERS_MODULE) && (role === "staff" || role === "manager") ? await loadCodFlags(order.id) : null;
  // Rider details go only to Staff and Managers; Admin never receive them.
  const dispatch = order.fulfillmentMethod === "delivery" && ["dispatched", "delivered", "received"].includes(order.status)
    ? await loadDispatchRecord(ticketsDatabase(), order.id, role === "staff" || role === "manager").catch(() => null)
    : null;
  const codFlags = codResult?.ok ? codResult.flags[order.id] ?? [] : [];
  // Staff and Managers (Admin act as Managers) see a failed delivery this Customer caused on another Order (2026-12-07).
  const flags = role === "staff" || role === "manager" ? await loadFailedDeliveryFlags(ticketsDatabase, [order.customer.id]) : null;

  return (
    <>
      <BackgroundRefresh />
      <OrderDetailView
        role={role}
        cancellation={cancellation}
        lossWriteOffs={lossWriteOffs}
        cancelRequest={cancelRequest}
        order={order}
        dispatch={dispatch}
        codFlags={codFlags}
        failedDeliveryFlag={flagFor(flags?.get(order.customer.id), order.id)}
        modules={modules}
        deliveryPhotoUrl={deliveryPhotoUrl}
        returns={returns}
        returnSummary={returnSummary}
        reservations={reservations}
      />
    </>
  );
}
