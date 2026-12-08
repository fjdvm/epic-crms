import { formatPesos } from "@/features/customer-profiles/format";

import type { FulfilmentOrder } from "./fulfilment";

/** A board card's Customer name with the Order's total beside it; "+ delivery fee" while the fee is still to be quoted. */
export function CustomerAndTotal({ order }: { order: Pick<FulfilmentOrder, "customerName" | "total" | "feePending"> }) {
  return (
    <div className="flex items-baseline justify-between gap-2">
      <p className="truncate text-[13px] font-medium text-[#1f1a2e]">{order.customerName}</p>
      <p data-order-total className="shrink-0 text-[13px] font-semibold tabular-nums text-[#1f1a2e]">
        {formatPesos(order.total)}
        {order.feePending && <span className="font-normal text-[#6e6680]"> + delivery fee</span>}
      </p>
    </div>
  );
}
