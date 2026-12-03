"use client";

import { useRouter } from "next/navigation";
import { useTrackedTransition } from "@/hooks/use-loading-bar";

import { SortMenu, type SortOption } from "@/components/shared/table-controls/sort-menu";
import type { SortDirection } from "@/lib/table/sort-filter";

/** The Customers list sorts on the server: the Sort dropdown links to the same address a column heading does. */
export const CUSTOMER_SORTS: readonly SortOption[] = [
  { key: "customerSince", label: "Customer since", kind: "date" },
  { key: "name", label: "Customer", kind: "text" },
  { key: "orders", label: "Orders", kind: "number" },
  { key: "totalSpent", label: "Total spent", kind: "number" },
  { key: "lastOrder", label: "Last order", kind: "date" },
];

export function CustomerSort({
  sort,
  direction,
  hrefs,
}: {
  sort: string;
  direction: SortDirection;
  /** "key:dir" → the list's address sorted that way. */
  hrefs: Record<string, string>;
}) {
  const router = useRouter();
  const [, startTransition] = useTrackedTransition();
  return (
    <SortMenu
      options={CUSTOMER_SORTS}
      value={{ key: sort, dir: direction }}
      defaultSort={{ key: "customerSince", dir: "desc" }}
      onChange={(next) => {
        const target = hrefs[`${next.key}:${next.dir}`];
        if (target) startTransition(() => router.push(target));
      }}
    />
  );
}
