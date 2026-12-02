"use client";

import { ChevronDown, ListFilter } from "lucide-react";
import { Fragment, useState } from "react";

import {
  DropdownMenu,
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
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

export interface FilterGroup {
  key: string;
  label: string;
  options: FilterOption[];
  /** The values ticked; empty means Any. */
  selected: readonly string[];
  /** One value at a time (a radio group), for filters the server applies with a single value. */
  single?: boolean;
}

const ITEM = "cursor-pointer text-[13px] text-[#18181b] focus:bg-[#f3f0f7] data-[state=checked]:font-medium data-[state=checked]:text-[#5b2a86]";

/**
 * The one Filter dropdown for every table and card view: a funnel button that counts the ticked values, opening
 * a checkbox group per field (or a radio group for `single` fields) and Clear filters. The menu stays open while
 * values are ticked, so several can be chosen in one go.
 */
export function FilterMenu({
  groups,
  onChange,
  onClear,
  label = "Filter",
  className,
}: {
  groups: readonly FilterGroup[];
  onChange: (key: string, values: string[]) => void;
  onClear: () => void;
  /** The button's accessible name, when one page has two menus. */
  label?: string;
  className?: string;
}) {
  const shown = groups.filter((g) => g.options.length > 0 || g.selected.length > 0);
  const count = shown.reduce((n, g) => n + g.selected.length, 0);
  const active = count > 0;
  const keepOpen = (event: Event) => event.preventDefault();

  return (
    <DropdownMenu modal={false}>
      <DropdownMenuTrigger
        aria-label={active ? `${label}, ${count} on` : label}
        className={cn(
          "flex h-9 shrink-0 cursor-pointer items-center gap-2 rounded-md border px-3 text-sm font-medium leading-[normal] outline-none focus-visible:ring-2 focus-visible:ring-[#5b2a86]/40",
          active
            ? "border-[#5b2a86] bg-[#efe6f8] text-[#5b2a86]"
            : "border-[#e6e1ee] bg-white text-[#18181b] hover:bg-[#f9f7fc]",
          className,
        )}
      >
        <ListFilter aria-hidden className="size-4" />
        Filter
        {active && (
          <span aria-hidden className="rounded-full bg-[#5b2a86] px-1.5 text-[11px] font-semibold text-white">
            {count}
          </span>
        )}
        <ChevronDown aria-hidden className="size-3.5 opacity-60" />
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-64 border-[#e6e1ee] p-1">
        {shown.length === 0 && (
          <p className="px-2 py-1.5 text-[13px] text-[#71717a]">Nothing to filter yet.</p>
        )}
        {shown.map((group, index) => {
          // A value the address names that no row has stays listed, so it can be unticked.
          const extra = group.selected.filter((v) => !group.options.some((o) => o.value === v));
          const options = [...extra.map((value) => ({ value, label: value })), ...group.options];
          return (
            <Fragment key={group.key}>
              {index > 0 && <DropdownMenuSeparator className="bg-[#efecf3]" />}
              <DropdownMenuLabel className="px-2 pb-1 pt-1.5 text-[11px] font-semibold uppercase tracking-wide text-[#71717a]">
                {group.label}
              </DropdownMenuLabel>
              {group.single ? (
                <DropdownMenuRadioGroup
                  aria-label={group.label}
                  value={group.selected[0] ?? ""}
                  onValueChange={(v) => onChange(group.key, v === group.selected[0] ? [] : [v])}
                >
                  {options.map((o) => (
                    <DropdownMenuRadioItem key={o.value} value={o.value} onSelect={keepOpen} className={ITEM}>
                      {o.label}
                    </DropdownMenuRadioItem>
                  ))}
                </DropdownMenuRadioGroup>
              ) : (
                <div role="group" aria-label={group.label}>
                  {options.map((o) => {
                    const on = group.selected.includes(o.value);
                    return (
                      <DropdownMenuCheckboxItem
                        key={o.value}
                        checked={on}
                        onSelect={keepOpen}
                        onCheckedChange={(checked) =>
                          onChange(
                            group.key,
                            checked ? [...group.selected, o.value] : group.selected.filter((v) => v !== o.value),
                          )
                        }
                        className={ITEM}
                      >
                        {o.label}
                      </DropdownMenuCheckboxItem>
                    );
                  })}
                </div>
              )}
            </Fragment>
          );
        })}
        {active && (
          <>
            <DropdownMenuSeparator className="bg-[#efecf3]" />
            <DropdownMenuItem onSelect={onClear} className="cursor-pointer text-[13px] font-medium text-[#5b2a86] focus:bg-[#f3f0f7] focus:text-[#5b2a86]">
              Clear filters
            </DropdownMenuItem>
          </>
        )}
      </DropdownMenuContent>
    </DropdownMenu>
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

/** A Filter menu over in-memory rows, from field definitions and a `useFilterChoices` state. */
export function FieldFilterMenu<Row>({
  fields,
  rows,
  state,
  label,
}: {
  fields: readonly FilterField<Row>[];
  rows: readonly Row[];
  state: FilterChoicesState;
  label?: string;
}) {
  return <FilterMenu label={label} groups={fieldGroups(fields, rows, state.choices)} onChange={state.set} onClear={state.clear} />;
}
