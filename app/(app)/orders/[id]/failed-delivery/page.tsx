import { BackButton } from "@/components/shared/back-button";
import { notFound } from "next/navigation";

import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { approvals } from "@/features/approvals/server";
import { toView, WAITING } from "@/features/approvals/view";
import { BackgroundRefresh } from "@/features/orders/background-refresh";
import { openAttempt, toAttempts } from "@/features/orders/failed-delivery";
import { loadCancellationState } from "@/features/orders/cancellation-state";
import { loadFailedDeliveryExtras, loadFailedDeliveryHistory } from "@/features/orders/failed-delivery-actions";
import { FailedDeliveryView } from "@/features/orders/failed-delivery-view";
import { loadOrder } from "@/features/orders/orders";
import { FULFILMENT_MODULE } from "@/lib/portal/config";
import { shopRole } from "@/lib/portal/roles";
import { requireModule } from "@/lib/portal/staff";
import { ticketsDatabase } from "@/lib/tickets-db";

export default async function FailedDeliveryPage({ params }: { params: Promise<{ id: string }> }) {
  const staff = await requireModule(FULFILMENT_MODULE);
  const { id } = await params;
  if (!/^\d{1,9}$/.test(id)) notFound();

  const [result, history] = await Promise.all([loadOrder(ticketsDatabase, Number(id)), loadFailedDeliveryHistory(Number(id))]);
  if (result.ok && !result.order) notFound();

  if (!result.ok || !result.order || !history.ok) {
    return (
      <div className="p-md sm:p-lg">
        <BackgroundRefresh />
        <Alert variant="destructive">
          <AlertTitle>Failed delivery is temporarily unavailable</AlertTitle>
          <AlertDescription>CREOMS could not read this Order. Reload to try again.</AlertDescription>
        </Alert>
      </div>
    );
  }

  const attempts = toAttempts(history.history as unknown as Record<string, unknown>[]);
  const open = openAttempt(attempts, Number(id));
  const [all, extras, cancellation] = await Promise.all([
    approvals().list(staff, FULFILMENT_MODULE).catch(() => []),
    loadFailedDeliveryExtras(Number(id)),
    // Every failure recorded since 2026-12-07 opened the Order's cancellation with refund (owner's decision, 2026-12-07).
    open && open.nextStep !== "rebook" ? loadCancellationState(Number(id)) : null,
  ]);
  const views = all.map((row) => toView(row as unknown as Record<string, unknown>)).filter((r) => r.targetId === id);
  const requests = views.filter((r) => r.action === "write-off");

  return (
    <div className="flex h-[calc(100vh-4rem)] flex-col gap-5 overflow-hidden px-8 py-7">
      <BackgroundRefresh />
      <div className="shrink-0 space-y-1">
        <BackButton href={`/orders/${id}`} label={`Order #${id}`} />
      </div>
      <FailedDeliveryView
        order={{ id: result.order.id, status: result.order.status, customerName: result.order.customer.name, paymentMethod: result.order.paymentMethod, total: result.order.total,
          lines: result.order.lines.map((l) => ({ product: l.product, quantity: l.quantity })) }}
        attempts={attempts}
        role={shopRole(staff.role)}
        writeOff={{ approvalId: requests.find((r) => r.status === "approved")?.id, waiting: requests.some((r) => WAITING.includes(r.status)) }}
        cancellation={cancellation}
        extras={extras}
      />
    </div>
  );
}
