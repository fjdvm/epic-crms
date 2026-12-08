"use client";

import { Loader2 } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";

import { ABOVE_ROW_LINK } from "@/components/shared/row-link";
import { cn } from "@/lib/utils";

import { loadOrderToConfirm, type OrderToConfirm } from "./confirm-order-actions";
import { QuoteFee } from "./orders-actions";

/**
 * The Orders board card's Confirm order: opens the same confirm dialog as the Order page, right on the board, so Staff
 * confirm a Cash on Delivery Order without leaving it. The dialog needs the Order's details and flags, read on click
 * (the button spins at once). Confirming quotes a Delivery fee, so it is never optimistic: the board refreshes once the
 * storefront answers.
 */
export function BoardConfirmOrder({ orderId }: { orderId: number }) {
  const [loading, setLoading] = useState(false);
  const [loaded, setLoaded] = useState<Extract<OrderToConfirm, { ok: true }> | null>(null);

  async function open() {
    if (loading) return;
    setLoading(true);
    let result: OrderToConfirm;
    try {
      result = await loadOrderToConfirm(orderId);
    } catch {
      result = { ok: false, reason: "CREOMS could not open this Order. Try again in a moment." };
    }
    setLoading(false);
    if (result.ok) setLoaded(result);
    else toast.error(result.reason);
  }

  return (
    <>
      <button
        type="button"
        onClick={open}
        aria-busy={loading || undefined}
        aria-haspopup="dialog"
        className={cn(
          ABOVE_ROW_LINK,
          "mt-1 flex w-full items-center justify-center gap-1.5 rounded-lg bg-[#fdf1d8] px-2 py-1.5 text-center text-[13px] font-semibold text-[#8a5a00] hover:brightness-95 disabled:opacity-70",
        )}
        disabled={loading}
      >
        {loading && <Loader2 aria-hidden className="size-3.5 animate-spin" />}
        Confirm order
      </button>
      {loaded && (
        <QuoteFee
          key={loaded.order.id}
          order={loaded.order}
          flags={loaded.codFlags}
          open
          onOpenChange={(next) => { if (!next) setLoaded(null); }}
        />
      )}
    </>
  );
}
