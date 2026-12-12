"use client";

import { Check, ChevronDown, ListFilter } from "lucide-react";
import { useState } from "react";

import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { cn } from "@/lib/utils";

import {
  countChoices,
  fieldOptions,
  type FilterChoices,
  type FilterField,
  type FilterOption,
} from "@/lib/table/sort-filter";

import { ClearFilters } from "./table-toolbar";

export interface FilterGroup {
  key: string;
  label: string;
  options: FilterOption[];
  /** The value chosen; empty means All. */
  selected: readonly string[];
}

/** The row value for "no filter" on a field. */
const ALL = "";

/** What the Filter button shows: "All", the one value chosen, or how many fields are narrowed. */
export function filterSummary(groups: readonly FilterGroup[]): string {
  const chosen = groups.filter((g) => g.selected.length > 0);
  if (chosen.length === 0) return "All";
  if (chosen.length > 1) return `${chosen.length} applied`;
  const [group] = chosen;
  return group.options.find((o) => o.value === group.selected[0])?.label ?? group.selected[0];
}

/**
 * The one Filter dropdown for every table and card view (owner's request, 2026-12-12: a list has only a Filter and a
 * Sort dropdown): "Filter: All ⌄" opens one list with a section per field, "All" first and a check on the chosen
 * value. One value per field; fields combine (AND). The list stays open while choosing, so several fields can be set
 * at once. "Clear filters" shows while any is set, unless the page already has one (`clear={false}`).
 */
export function FilterMenu({
  groups,
  onChange,
  onClear,
  clear = true,
}: {
  groups: readonly FilterGroup[];
  onChange: (key: string, values: string[]) => void;
  onClear: () => void;
  clear?: boolean;
}) {
  const shown = groups.filter((g) => g.options.length > 0 || g.selected.length > 0);
  if (shown.length === 0) return null;
  const active = shown.some((g) => g.selected.length > 0);
  const summary = filterSummary(shown);

  return (
    <>
      <DropdownMenu modal={false}>
        <DropdownMenuTrigger
          aria-label={`Filter: ${summary}`}
          className={cn(
            "flex h-9 max-w-[260px] shrink-0 cursor-pointer items-center gap-1.5 rounded-lg border bg-white px-3 text-sm leading-[normal] outline-none",
            "focus-visible:ring-2 focus-visible:ring-[#5b2a86]/40 data-[state=open]:border-[#5b2a86] data-[state=open]:ring-1 data-[state=open]:ring-[#5b2a86]",
            active ? "border-[#5b2a86] bg-[#faf7fd]" : "border-[#e6e1ee] hover:bg-[#f9f7fc]",
          )}
        >
          <ListFilter aria-hidden className="size-4 shrink-0 text-[#71717a]" />
          <span className="shrink-0 text-[#71717a]">Filter:</span>
          <span className="truncate font-medium text-[#18181b]">{summary}</span>
          <ChevronDown aria-hidden className="size-4 shrink-0 text-[#71717a]" />
        </DropdownMenuTrigger>
        <DropdownMenuContent
          align="end"
          aria-label="Filter"
          className="flex max-h-[min(70vh,520px)] w-[260px] flex-col gap-[2px] overflow-y-auto rounded-[10px] border-[#e6e1ee] p-[6px]"
        >
          {shown.map((group, index) => {
            // A value the address names that no row has stays listed, so it can be seen and cleared.
            const extra = group.selected.filter((v) => !group.options.some((o) => o.value === v));
            const options = [{ value: ALL, label: "All" }, ...extra.map((value) => ({ value, label: value })), ...group.options];
            const chosen = group.selected[0] ?? ALL;
            return (
              <DropdownMenuGroup key={group.key} aria-label={group.label} className="flex flex-col gap-[2px]">
                {index > 0 && <DropdownMenuSeparator className="my-1 bg-[#efeaf5]" />}
                <DropdownMenuLabel className="px-[10px] pb-0.5 pt-1.5 text-xs font-semibold uppercase tracking-wide text-[#71717a]">
                  {group.label}
                </DropdownMenuLabel>
                {options.map((option) => {
                  const on = option.value === chosen;
                  return (
                    <DropdownMenuItem
                      key={option.value}
                      role="menuitemradio"
                      aria-checked={on}
                      onSelect={(event) => {
                        event.preventDefault();
                        if (!on) onChange(group.key, option.value === ALL ? [] : [option.value]);
                      }}
                      className={cn(
                        "cursor-pointer gap-[10px] rounded-[6px] px-[10px] py-[8px] text-sm text-[#18181b] focus:bg-[#f3f0f7]",
                        on && "bg-[#f3f0f7] font-medium",
                      )}
                    >
                      <span className="truncate">{option.label}</span>
                      <Check aria-hidden className={cn("ml-auto size-4 text-[#5b2a86]", !on && "opacity-0")} />
                    </DropdownMenuItem>
                  );
                })}
              </DropdownMenuGroup>
            );
          })}
        </DropdownMenuContent>
      </DropdownMenu>
      {clear && active && <ClearFilters onClear={onClear} />}
    </>
  );
}

/** The ticked values of a filter menu, held in the page (the card views and lists run in the browser). */
export function useFilterChoices(initial: FilterChoices = {}) {
  const [choices, setChoices] = useState<FilterChoices>(initial);
  return {
    choices,
    set: (key: string, values: string[]) =>
      setChoices((current) => {
        const next = { ...current };
        if (values.length === 0) delete next[key];
        else next[key] = values;
        return next;
      }),
    clear: () => setChoices({}),
    count: countChoices(choices),
  };
}

export type FilterChoicesState = ReturnType<typeof useFilterChoices>;

/** Filter groups for fields read off in-memory rows; options are listed from all the rows, not the filtered ones. */
export function fieldGroups<Row>(fields: readonly FilterField<Row>[], rows: readonly Row[], choices: FilterChoices): FilterGroup[] {
  return fields.map((f) => ({ key: f.key, label: f.label, options: fieldOptions(f, rows), selected: choices[f.key] ?? [] }));
}

/** The filter dropdowns over in-memory rows, from field definitions and a `useFilterChoices` state. */
export function FieldFilterMenu<Row>({
  fields,
  rows,
  state,
}: {
  fields: readonly FilterField<Row>[];
  rows: readonly Row[];
  state: FilterChoicesState;
}) {
  return <FilterMenu groups={fieldGroups(fields, rows, state.choices)} onChange={state.set} onClear={state.clear} />;
}
