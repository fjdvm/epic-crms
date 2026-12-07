import { LayoutGrid, List } from "lucide-react";

import { HeaderActions } from "@/components/layout/header-slot";
import { cn } from "@/lib/utils";

import { resolveView, type PageView } from "./view-preference";
import { ViewToggleLink } from "./view-toggle-link";

export type DeliveryView = PageView;

/** The URL's view, else the one the user last chose (the cookie), else the list. */
export function parseDeliveryView(value: string | string[] | undefined, remembered?: string): DeliveryView {
  return resolveView(value, remembered);
}

/**
 * List (the default) or the board of cards, shown in the header beside the bell. The choice is remembered, so Delivery opens in it next time; both links
 * name their view, since bare `/delivery` opens the remembered one. Links prefetch, so the other view is usually
 * there when clicked.
 */
export function DeliveryViewToggle({ view }: { view: DeliveryView }) {
  const cards = view === "cards";
  const option = "flex size-8 items-center justify-center rounded-md outline-none focus-visible:ring-2 focus-visible:ring-[#5b2a86]/40";
  const on = "bg-[#5b2a86] text-white";
  const off = "text-[#52525b] hover:bg-[#f3f0f7] hover:text-[#18181b]";
  return (
    <HeaderActions>
    <nav aria-label="Delivery view" className="flex shrink-0 gap-1 rounded-lg bg-white p-1">
      <ViewToggleLink page="delivery" view="list" href="/delivery?view=list" prefetch aria-label="List view" title="List view" aria-current={cards ? undefined : "page"} className={cn(option, cards ? off : on)}>
        <List aria-hidden className="size-4" />
      </ViewToggleLink>
      <ViewToggleLink page="delivery" view="cards" href="/delivery?view=cards" prefetch aria-label="Card view" title="Card view" aria-current={cards ? "page" : undefined} className={cn(option, cards ? on : off)}>
        <LayoutGrid aria-hidden className="size-4" />
      </ViewToggleLink>
    </nav>
    </HeaderActions>
  );
}
