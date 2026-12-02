"use client";

import { ArrowUpDown, ChevronDown } from "lucide-react";
import { useState } from "react";

import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { cn } from "@/lib/utils";
import type { SortDirection, SortState } from "@/lib/table/sort-filter";

/** The key of the "needs attention" sort every list opens with. */
export const PRIORITY = "priority";

export interface SortOption {
  key: string;
  label: string;
}

const ITEM = "cursor-pointer text-[13px] text-[#18181b] focus:bg-[#f3f0f7] data-[state=checked]:font-medium data-[state=checked]:text-[#5b2a86]";
const HEADING = "px-2 pb-1 pt-1.5 text-[11px] font-semibold uppercase tracking-wide text-[#71717a]";

/** Priority ascends from the most urgent; anything else starts descending, like a column heading's first click. */
const firstDirection = (key: string): SortDirection => (key === PRIORITY ? "asc" : "desc");

function directionLabels(key: string | undefined): Record<SortDirection, string> {
  return key === PRIORITY
    ? { asc: "Most urgent first", desc: "Least urgent first" }
    : { asc: "Ascending", desc: "Descending" };
}

/**
 * The one Sort dropdown, beside the Filter menu: what to sort by, then which way. A table's column headings change
 * the same sort, so the two always agree. Highlighted while the sort is not the list's default.
 */
export function SortMenu({
  options,
  value,
  defaultSort,
  onChange,
}: {
  options: readonly SortOption[];
  value: SortState | null;
  defaultSort?: SortState | null;
  onChange: (sort: SortState) => void;
}) {
  const current = options.find((o) => o.key === value?.key);
  const changed = Boolean(value) && (value?.key !== defaultSort?.key || value?.dir !== defaultSort?.dir);
  const labels = directionLabels(value?.key);
  const keepOpen = (event: Event) => event.preventDefault();

  return (
    <DropdownMenu modal={false}>
      <DropdownMenuTrigger
        aria-label={current ? `Sort: ${current.label}, ${labels[value!.dir]}` : "Sort"}
        className={cn(
          "flex h-9 shrink-0 cursor-pointer items-center gap-2 rounded-md border px-3 text-sm font-medium leading-[normal] outline-none focus-visible:ring-2 focus-visible:ring-[#5b2a86]/40",
          changed
            ? "border-[#5b2a86] bg-[#efe6f8] text-[#5b2a86]"
            : "border-[#e6e1ee] bg-white text-[#18181b] hover:bg-[#f9f7fc]",
        )}
      >
        <ArrowUpDown aria-hidden className="size-4" />
        {current ? `Sort: ${current.label}` : "Sort"}
        <ChevronDown aria-hidden className="size-3.5 opacity-60" />
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-60 border-[#e6e1ee] p-1">
        <DropdownMenuLabel className={HEADING}>Sort by</DropdownMenuLabel>
        <DropdownMenuRadioGroup
          aria-label="Sort by"
          value={value?.key ?? ""}
          onValueChange={(key) => key !== value?.key && onChange({ key, dir: firstDirection(key) })}
        >
          {options.map((o) => (
            <DropdownMenuRadioItem key={o.key} value={o.key} onSelect={keepOpen} className={ITEM}>
              {o.label}
            </DropdownMenuRadioItem>
          ))}
        </DropdownMenuRadioGroup>
        {value && (
          <>
            <DropdownMenuSeparator className="bg-[#efecf3]" />
            <DropdownMenuLabel className={HEADING}>Order</DropdownMenuLabel>
            <DropdownMenuRadioGroup
              aria-label="Order"
              value={value.dir}
              onValueChange={(dir) => onChange({ key: value.key, dir: dir as SortDirection })}
            >
              {(["asc", "desc"] as const).map((dir) => (
                <DropdownMenuRadioItem key={dir} value={dir} onSelect={keepOpen} className={ITEM}>
                  {labels[dir]}
                </DropdownMenuRadioItem>
              ))}
            </DropdownMenuRadioGroup>
          </>
        )}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

/** A sort held in the page, for card views and lists without `useTableState`. */
export function useSortState(defaultSort: SortState) {
  const [sort, setSort] = useState<SortState>(defaultSort);
  return { sort, setSort, defaultSort };
}

export type SortStateHook = ReturnType<typeof useSortState>;

export const PRIORITY_SORT: SortState = { key: PRIORITY, dir: "asc" };
