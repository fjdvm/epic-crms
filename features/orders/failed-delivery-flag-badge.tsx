import { AlertTriangle } from "lucide-react";

import { cn } from "@/lib/utils";

import { flagText, type FailedDeliveryFlag } from "./failed-delivery";

/**
 * The Customer's earlier Customer-caused failed delivery (owner's decision, 2026-12-07): a badge for Staff and Managers on
 * the Customer Profile header, the Order page and the Orders list row. Read-only; it never blocks anything.
 */
export function FailedDeliveryFlagBadge({ flag, className }: { flag: FailedDeliveryFlag | null; className?: string }) {
  if (!flag) return null;
  return (
    <span
      data-testid="failed-delivery-flag"
      className={cn("inline-flex items-center gap-1 rounded-full bg-[#fdf1d8] px-2.5 py-[3px] text-xs font-medium text-[#8a5a00]", className)}
    >
      <AlertTriangle aria-hidden className="size-3 shrink-0" />
      {flagText(flag)}
    </span>
  );
}
