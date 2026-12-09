"use client";

import { AlertTriangle } from "lucide-react";

import { ABOVE_ROW_LINK } from "@/components/shared/row-link";
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip";
import { cn } from "@/lib/utils";

import { flagText, type FailedDeliveryFlag } from "./failed-delivery";

/**
 * The Orders list row's warnings as one icon beside the Order number: the Customer's earlier failed delivery (2026-12-07)
 * and the Cash on Delivery flags. Hover or focus shows what each one is. Read-only; it never blocks anything.
 */
export function OrderFlagsIcon({
  orderId,
  failedDelivery,
  codFlags = [],
}: {
  orderId: number;
  failedDelivery?: FailedDeliveryFlag | null;
  codFlags?: readonly { rule: string; label: string }[];
}) {
  if (!failedDelivery && codFlags.length === 0) return null;
  return (
    <TooltipProvider delayDuration={100}>
      <Tooltip>
        <TooltipTrigger asChild>
          <span
            tabIndex={0}
            data-testid={`order-flags-${orderId}`}
            className={cn(ABOVE_ROW_LINK, "inline-flex cursor-help rounded-full p-0.5 text-[#b07400] outline-none hover:bg-[#fdf1d8] focus-visible:ring-2 focus-visible:ring-[#e0b450]")}
          >
            <AlertTriangle aria-hidden className="size-3.5" />
            <span className="sr-only">
              {failedDelivery && <span data-testid={`failed-delivery-flag-${orderId}`}>{flagText(failedDelivery)}. </span>}
              {codFlags.length > 0 && (
                <span data-testid={`cod-flags-${orderId}`} aria-label={`Cash on Delivery flags for Order #${orderId}`}>
                  {codFlags.map((f) => f.label).join(", ")}
                </span>
              )}
            </span>
          </span>
        </TooltipTrigger>
        <TooltipContent side="right" align="start" className="max-w-72 border border-[#f3dfb0] bg-[#fffaf0] px-3 py-2 text-xs text-[#5c3d00] shadow-md">
          {failedDelivery && (
            <div className="space-y-0.5">
              <p className="font-semibold">Earlier failed delivery</p>
              <p>
                {failedDelivery.reason} on Order #{failedDelivery.orderId}
              </p>
            </div>
          )}
          {codFlags.length > 0 && (
            <div className={cn("space-y-0.5", failedDelivery && "mt-2 border-t border-[#f3dfb0] pt-2")}>
              <p className="font-semibold">Cash on Delivery flags</p>
              <ul className="list-disc space-y-0.5 pl-4">
                {codFlags.map((f) => (
                  <li key={f.rule}>{f.label}</li>
                ))}
              </ul>
            </div>
          )}
        </TooltipContent>
      </Tooltip>
    </TooltipProvider>
  );
}
