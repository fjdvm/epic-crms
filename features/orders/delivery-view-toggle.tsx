import Link from "next/link";
import { LayoutGrid, List } from "lucide-react";

import { cn } from "@/lib/utils";

export type DeliveryView = "list" | "cards";

export function parseDeliveryView(value: string | string[] | undefined): DeliveryView {
  return value === "cards" ? "cards" : "list";
}

/** List (the default) or the board of cards. Links prefetch, so the other view is usually there when clicked. */
export function DeliveryViewToggle({ view }: { view: DeliveryView }) {
  const cards = view === "cards";
  const option = "flex size-8 items-center justify-center rounded-md outline-none focus-visible:ring-2 focus-visible:ring-[#5b2a86]/40";
  const on = "bg-[#5b2a86] text-white";
  const off = "text-[#52525b] hover:bg-[#f3f0f7] hover:text-[#18181b]";
  return (
    <nav aria-label="Delivery view" className="flex shrink-0 gap-1 rounded-lg border border-[#e6e1ee] bg-white p-1">
      <Link href="/delivery" prefetch aria-label="List view" title="List view" aria-current={cards ? undefined : "page"} className={cn(option, cards ? off : on)}>
        <List aria-hidden className="size-4" />
      </Link>
      <Link href="/delivery?view=cards" prefetch aria-label="Card view" title="Card view" aria-current={cards ? "page" : undefined} className={cn(option, cards ? on : off)}>
        <LayoutGrid aria-hidden className="size-4" />
      </Link>
    </nav>
  );
}
