"use client";

import { Check } from "lucide-react";
import { createContext, useContext, useOptimistic } from "react";

import { orderLabel } from "@/features/customer-profiles/rules";
import { FULFILMENT_MODULE, ORDERS_MODULE } from "@/lib/portal/config";
import type { ShopRole } from "@/lib/portal/roles";
import { cn } from "@/lib/utils";

import { FulfilmentMove } from "./fulfilment-moves";
import { PHASE_LABELS, phaseOf, shipStep, type OrderPhase } from "./order-phase";
import type { OrderDetail } from "./orders";
import { OrdersActions } from "./orders-actions";
import { StatusPill } from "./status-pill";

const LiveStatusContext = createContext<{ status: string; move: (status: string) => void } | null>(null);

function useLiveStatus() {
  const live = useContext(LiveStatusContext);
  if (!live) throw new Error("Live Order parts must sit inside OrderLiveProvider");

  return live;
}

/** Holds the Order's status so a move shows in the pill, progress and actions at once, before the server confirms. */
export function OrderLiveProvider({ status, children }: { status: string; children: React.ReactNode }) {
  const [live, move] = useOptimistic(status, (_current, next: string) => next);

  return <LiveStatusContext.Provider value={{ status: live, move }}>{children}</LiveStatusContext.Provider>;
}

/** Shows its children only while the live status is `status`, so they leave the moment a move is confirmed and return on a rollback. */
export function LiveWhen({ status, children }: { status: string; children: React.ReactNode }) {
  return useLiveStatus().status === status ? children : null;
}

type LiveInput = Pick<OrderDetail, "status" | "paymentMethod" | "failedOpen" | "completedAt" | "windowExtended" | "returnState">;

/**
 * The Order under its live status. A Mark as delivered not yet confirmed starts the Return window now, so the Order reads
 * Delivered at once rather than Completed.
 */
export function withLiveStatus<T extends LiveInput>(order: T, status: string): T {
  const justDelivered = status === "delivered" && order.status !== "delivered";
  return { ...order, status, ...(justDelivered && { completedAt: new Date() }) };
}

/** The phase pill beside the Order's title, following the live status. */
export function LiveStatus({ order }: { order: LiveInput }) {
  const { status } = useLiveStatus();
  return <StatusPill order={withLiveStatus(order, status)} />;
}

/** The stored status in words, for Staff, at the end of the Order's details line. */
export function LiveStatusText() {
  const { status } = useLiveStatus();
  return <span>Status: {orderLabel(status)}</span>;
}

/** Every Order goes through the same four phases; Cash on Delivery waits in To pay until Staff confirm it. */
const STEPS: OrderPhase[] = ["to-pay", "to-ship", "to-receive", "completed"];

function Banner({ tone, children }: { tone: "red" | "grey" | "purple"; children: React.ReactNode }) {
  const colours = { red: "bg-[#fbe6e0] text-[#9a3412]", grey: "bg-[#f4f2f7] text-[#5a5368]", purple: "bg-[#f3eefa] text-[#5b2a86]" }[tone];
  return <p role="note" className={cn("rounded-lg px-3 py-2 text-sm font-medium", colours)}>{children}</p>;
}

function Progress({ order, hasReturn }: { order: OrderDetail; hasReturn: boolean }) {
  const phase = phaseOf(order);
  const returnNote = hasReturn ? <Banner tone="purple">This Order has a Return. It is also under Returns.</Banner> : null;
  if (phase === "cancelled") {
    return (
      <div className="space-y-2">
        <Banner tone="grey">This Order was cancelled.</Banner>
        {returnNote}
      </div>
    );
  }

  // A failed delivery stays on To receive until it is rebooked or the Order cancelled.
  const current = STEPS.indexOf(phase === "failed" ? "to-receive" : phase === "delivered" ? "completed" : phase);
  const done = phase === "completed" || phase === "delivered";
  const step = shipStep(order);

  return (
    <div className="space-y-3">
      {phase === "failed" && <Banner tone="red">Failed: a delivery attempt failed and has not been rebooked.</Banner>}
      {returnNote}
      <Steps current={current} done={done} delivered={phase === "delivered"} subStep={step} />
    </div>
  );
}

/** `delivered`: the last step reads Delivered, not Completed, while the Return window is open and the Customer has not marked it received. */
function Steps({ current: at, done, delivered, subStep }: { current: number; done: boolean; delivered: boolean; subStep: string | null }) {
  const steps = STEPS;
  // Once completed, every step is done.
  const current = done ? steps.length : at;

  return (
    <ol aria-label="Order progress" className="flex min-w-max items-start">
      {steps.map((step, i) => (
        <li
          key={step}
          data-done={i <= current}
          aria-current={i === current ? "step" : undefined}
          className={cn("flex items-start", i < steps.length - 1 && "flex-1")}
        >
          <div className="flex w-[84px] shrink-0 flex-col items-center gap-2 text-center">
            <span
              aria-hidden
              className={cn(
                "flex size-8 items-center justify-center rounded-full border-2",
                i < current && "border-[#5b2a86] bg-[#5b2a86] text-white",
                i === current && "border-[#5b2a86] bg-white",
                i > current && "border-[#d9d3e3] bg-white",
              )}
            >
              {i < current && <Check className="size-4" />}
              {i === current && (
                <span className="size-2.5 rounded-full bg-[#5b2a86]" />
              )}
            </span>
            <span
              className={cn(
                "text-xs leading-[normal]",
                i <= current ? "font-medium text-[#1f1a2e]" : "text-[#9a93a8]",
              )}
            >
              {PHASE_LABELS[delivered && step === "completed" ? "delivered" : step]}
              {i === current && step === "to-ship" && subStep && <span className="block text-[11px] font-normal text-[#6e6680]">{subStep}</span>}
            </span>
          </div>
          {i < steps.length - 1 && (
            <span
              aria-hidden
              className={cn(
                "mt-4 h-0.5 flex-1",
                i < current ? "bg-[#5b2a86]" : "bg-[#e6e1ee]",
              )}
            />
          )}
        </li>
      ))}
    </ol>
  );
}

export function LiveProgress({ order, hasReturn = false }: { order: OrderDetail; hasReturn?: boolean }) {
  return <Progress order={withLiveStatus(order, useLiveStatus().status)} hasReturn={hasReturn} />;
}

/** The actions the viewer's Modules allow, shown against the live status. */
export function LiveActions({ order, modules, role, codFlags }: { codFlags?: readonly { rule: string; label: string; reason: string }[]; order: OrderDetail; modules: readonly string[]; role?: ShopRole | null }) {
  const { status, move } = useLiveStatus();
  // The Order page shows Lalamove's stage from its latest booking while Lalamove carries it.
  // Mark as delivered starts with the booking's share link as its proof (owner's decision, 2026-12-08).
  const live = { ...order, status, lalamove: order.lalamoveBooking, trackingUrl: order.lalamoveBooking?.shareLink ?? order.dispatchLink };

  if (!modules.includes(ORDERS_MODULE) && !modules.includes(FULFILMENT_MODULE)) {
    return null;
  }

  return (
    <div className="flex flex-wrap items-center gap-2">
      {modules.includes(ORDERS_MODULE) && <OrdersActions order={live} codFlags={codFlags} role={role} cancelOffered={modules.includes(FULFILMENT_MODULE)} />}
      {/* Lalamove's stage is shown in the Dispatch card, so Mark as delivered sits level with the other buttons. */}
      {modules.includes(FULFILMENT_MODULE) && <FulfilmentMove order={live} onMove={move} steps={false} />}
    </div>
  );
}
