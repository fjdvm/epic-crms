"use client";

import { useState } from "react";

import type { SortDirection, SortState, SortValue } from "@/lib/table/sort-filter";

import { ViewDropdown } from "./view-dropdown";

/** The key of the "needs attention" sort every list opens with. */
export const PRIORITY = "priority";

/** What a sort compares, which says how its direction reads: "(A–Z)", "(newest)", "(highest)". */
export type SortKind = "priority" | "text" | "date" | "number";

export interface SortOption {
  key: string;
  label: string;
  /** Leave out to read it off the rows' first value (or Priority by its key). */
  kind?: SortKind;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any -- any row type; only read to tell the kind
  sortValue?: (row: any) => SortValue;
}

const HINTS: Record<Exclude<SortKind, "priority">, Record<SortDirection, string>> = {
  text: { asc: "A–Z", desc: "Z–A" },
  date: { asc: "oldest", desc: "newest" },
  number: { asc: "lowest", desc: "highest" },
};

const ISO_DATE = /^\d{4}-\d{2}-\d{2}/;

/** The kind of a sort option: given, Priority by its key, or read off the first row that has a value. */
export function sortKind(option: SortOption, rows: readonly unknown[] = []): SortKind {
  if (option.kind) return option.kind;
  if (option.key === PRIORITY) return "priority";
  if (!option.sortValue) return "text";
  for (const row of rows) {
    const value = option.sortValue(row);
    if (value === null || value === undefined || value === "") continue;
    if (value instanceof Date) return "date";
    if (typeof value === "number") return "number";
    return ISO_DATE.test(value) ? "date" : "text";
  }
  return "text";
}

/** How a column heading's sort reads on the Sort button: "Priority", "Customer (A–Z)", "Date (newest)". */
export function sortLabel(label: string, kind: SortKind, dir: SortDirection): string {
  if (kind === "priority") return dir === "asc" ? label : `${label} (least urgent)`;
  return `${label} (${HINTS[kind][dir]})`;
}

const encode = (sort: SortState) => `${sort.key}:${sort.dir}`;

interface Choice extends SortState {
  label: string;
}

/**
 * The Sort dropdown's rows, always in this order: Newest, Priority, Oldest (owner's decision, 2026-12-04). Newest
 * and Oldest sort by the list's main date (`dateKey`, else its first date option); Priority by the `priority`
 * option. A row the list has no option for is left out.
 */
export function sortChoices(options: readonly SortOption[], rows: readonly unknown[] = [], dateKey?: string): Choice[] {
  const date = dateKey ? options.find((o) => o.key === dateKey) : options.find((o) => sortKind(o, rows) === "date");
  const priority = options.find((o) => o.key === PRIORITY);
  return [
    ...(date ? [{ key: date.key, dir: "desc" as const, label: "Newest" }] : []),
    ...(priority ? [{ key: priority.key, dir: "asc" as const, label: priority.label }] : []),
    ...(date ? [{ key: date.key, dir: "asc" as const, label: "Oldest" }] : []),
  ];
}

/**
 * The one Sort dropdown, beside the filters: "Sort: Priority ⌄", offering only Newest, Priority and Oldest. A
 * table's column headings still sort any column; such a sort shows on the button ("Sort: Total (highest)") with
 * no row ticked. Highlighted while the sort is not the list's default. A list with fewer than two of the three
 * rows has no dropdown.
 */
export function SortMenu({
  options,
  value,
  defaultSort,
  onChange,
  rows,
  dateKey,
}: {
  options: readonly SortOption[];
  value: SortState | null;
  defaultSort?: SortState | null;
  onChange: (sort: SortState) => void;
  /** The rows being sorted, so each option's kind can be read off its values. */
  rows?: readonly unknown[];
  /** The option Newest and Oldest sort by; the first date option when left out. */
  dateKey?: string;
}) {
  const choices = sortChoices(options, rows, dateKey);
  if (choices.length < 2) return null;
  const chosen = value ? choices.find((c) => c.key === value.key && c.dir === value.dir) : undefined;
  const heading = value && !chosen ? options.find((o) => o.key === value.key) : undefined;
  const display = chosen ? chosen.label : heading && value ? sortLabel(heading.label, sortKind(heading, rows), value.dir) : "None";
  const changed = Boolean(value) && (value?.key !== defaultSort?.key || value?.dir !== defaultSort?.dir);

  return (
    <ViewDropdown
      label="Sort"
      align="end"
      value={chosen ? encode(chosen) : ""}
      display={display}
      changed={changed}
      options={choices.map((c) => ({ value: encode(c), label: c.label }))}
      onChoose={(picked) => {
        const choice = choices.find((c) => encode(c) === picked);
        if (choice) onChange({ key: choice.key, dir: choice.dir });
      }}
    />
  );
}

/** A sort held in the page, for card views and lists without `useTableState`. */
export function useSortState(defaultSort: SortState) {
  const [sort, setSort] = useState<SortState>(defaultSort);
  return { sort, setSort, defaultSort };
}

export type SortStateHook = ReturnType<typeof useSortState>;

export const PRIORITY_SORT: SortState = { key: PRIORITY, dir: "asc" };
