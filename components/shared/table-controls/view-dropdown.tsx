"use client";

import { Check, ChevronDown } from "lucide-react";

import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { cn } from "@/lib/utils";

export interface ViewOption {
  value: string;
  label: string;
}

/**
 * The toolbar's "Label: value ⌄" dropdown (the HRMS Employees look): one flat list with a check on the chosen row.
 * Every Sort and Filter on CREOMS lists is one of these. Choosing a row applies it and closes the list. Highlighted
 * while it is not the list's default, so a narrowed or re-sorted list is easy to spot.
 */
export function ViewDropdown({
  label,
  value,
  options,
  onChoose,
  display,
  changed = false,
  align = "start",
  className,
}: {
  label: string;
  value: string;
  options: readonly ViewOption[];
  onChoose: (value: string) => void;
  /** What the button shows when the value has no row of its own (a column heading's reversed sort). */
  display?: string;
  /** True while the choice is not the default. */
  changed?: boolean;
  align?: "start" | "end";
  className?: string;
}) {
  const current = display ?? options.find((o) => o.value === value)?.label ?? "";

  return (
    <DropdownMenu modal={false}>
      <DropdownMenuTrigger
        aria-label={`${label}: ${current}`}
        className={cn(
          "flex h-9 max-w-[260px] shrink-0 cursor-pointer items-center gap-1.5 rounded-lg border bg-white px-3 text-sm leading-[normal] outline-none",
          "focus-visible:ring-2 focus-visible:ring-[#5b2a86]/40 data-[state=open]:border-[#5b2a86] data-[state=open]:ring-1 data-[state=open]:ring-[#5b2a86]",
          changed ? "border-[#5b2a86] bg-[#faf7fd]" : "border-[#e6e1ee] hover:bg-[#f9f7fc]",
          className,
        )}
      >
        <span className="shrink-0 text-[#71717a]">{label}:</span>
        <span className="truncate font-medium text-[#18181b]">{current}</span>
        <ChevronDown aria-hidden className="size-4 shrink-0 text-[#71717a]" />
      </DropdownMenuTrigger>
      <DropdownMenuContent align={align} aria-label={label} className="flex w-[220px] flex-col gap-[2px] rounded-[10px] border-[#e6e1ee] p-[6px]">
        {options.map((option) => {
          const chosen = option.value === value;
          return (
            <DropdownMenuItem
              key={option.value}
              role="menuitemradio"
              aria-checked={chosen}
              onSelect={() => onChoose(option.value)}
              className={cn(
                "cursor-pointer gap-[10px] rounded-[6px] px-[10px] py-[9px] text-sm text-[#18181b] focus:bg-[#f3f0f7]",
                chosen && "bg-[#f3f0f7] font-medium",
              )}
            >
              <span className="truncate">{option.label}</span>
              <Check aria-hidden className={cn("ml-auto size-4 text-[#5b2a86]", !chosen && "opacity-0")} />
            </DropdownMenuItem>
          );
        })}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
