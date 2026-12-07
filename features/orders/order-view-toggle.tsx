import { LayoutGrid, List } from "lucide-react";

import { HeaderActions } from "@/components/layout/header-slot";
import { cn } from "@/lib/utils";

import type { OrderTab } from "./orders";
import { ViewToggleLink } from "./view-toggle-link";

/** How the Orders page shows its Orders: the table (the default) or the board of cards. */
export type OrderView = "list" | "cards";

export interface OrderListParams {
  tab: OrderTab;
  page: number;
  /** Left out, the table. */
  view?: OrderView;
}

/**
 * The Orders page URL for these params, leaving out each default. A `view` in `change` is always written, even the
 * list: bare `/orders` opens the view the user last chose, so the toggle has to name the one it means.
 */
export function href(params: OrderListParams, change: Partial<OrderListParams>): string {
  const next = { ...params, ...change };
  const query = new URLSearchParams();

  if (next.view === "cards" || change.view) query.set("view", next.view ?? "list");
  if (next.tab !== "all") query.set("tab", next.tab);
  if (next.page > 1) query.set("page", String(next.page));

  const text = query.toString();

  return text ? `/orders?${text}` : "/orders";
}

/**
 * List or Cards, shown in the header beside the bell. Both stay on the Orders page: Cards is `/orders?view=cards`, and List goes back to the table on the
 * tab that was open. The choice is remembered, so the Orders page opens in it next time. Links prefetch, so the
 * other view is usually already there when clicked.
 */
export function ViewToggle({ params }: { params: OrderListParams }) {
  const cards = params.view === "cards";
  const option = "flex size-8 items-center justify-center rounded-md outline-none focus-visible:ring-2 focus-visible:ring-[#5b2a86]/40";
  const on = "bg-[#5b2a86] text-white";
  const off = "text-[#52525b] hover:bg-[#f3f0f7] hover:text-[#18181b]";

  return (
    <HeaderActions>
    <nav aria-label="Orders view" className="flex shrink-0 gap-1 rounded-lg bg-white p-1">
      <ViewToggleLink page="orders" view="list" href={href(params, { view: "list", page: 1 })} prefetch aria-label="List view" title="List view"
        aria-current={cards ? undefined : "page"} className={cn(option, cards ? off : on)}>
        <List aria-hidden className="size-4" />
      </ViewToggleLink>
      <ViewToggleLink page="orders" view="cards" href={href(params, { view: "cards", page: 1 })} prefetch aria-label="Card view" title="Card view"
        aria-current={cards ? "page" : undefined} className={cn(option, cards ? on : off)}>
        <LayoutGrid aria-hidden className="size-4" />
      </ViewToggleLink>
    </nav>
    </HeaderActions>
  );
}
