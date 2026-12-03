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

/** The way a sort first runs: Priority and names from the top, dates and amounts from the largest. */
export const firstDirection = (kind: SortKind): SortDirection => (kind === "priority" || kind === "text" ? "asc" : "desc");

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

/** How a sort reads in the list and on the button: "Priority", "Customer (A–Z)", "Date (newest)". */
export function sortLabel(label: string, kind: SortKind, dir: SortDirection): string {
  if (kind === "priority") return dir === "asc" ? label : `${label} (least urgent)`;
  return `${label} (${HINTS[kind][dir]})`;
}

const encode = (sort: SortState) => `${sort.key}:${sort.dir}`;

/**
 * The one Sort dropdown, beside the filters: "Sort: Priority ⌄", opening one flat list where each row names its
 * direction. A table's column headings change the same sort; a heading's reversed sort shows on the button
 * ("Sort: Date (oldest)") with no row ticked. Highlighted while the sort is not the list's default.
 */
export function SortMenu({
  options,
  value,
  defaultSort,
  onChange,
  rows,
}: {
  options: readonly SortOption[];
  value: SortState | null;
  defaultSort?: SortState | null;
  onChange: (sort: SortState) => void;
  /** The rows being sorted, so each option's kind can be read off its values. */
  rows?: readonly unknown[];
}) {
  const choices = options.map((o) => {
    const kind = sortKind(o, rows);
    return { key: o.key, label: o.label, kind, dir: firstDirection(kind) };
  });
  const current = choices.find((c) => c.key === value?.key);
  const changed = Boolean(value) && (value?.key !== defaultSort?.key || value?.dir !== defaultSort?.dir);

  return (
    <ViewDropdown
      label="Sort"
      align="end"
      value={value ? encode(value) : ""}
      display={current && value ? sortLabel(current.label, current.kind, value.dir) : "None"}
      changed={changed}
      options={choices.map((c) => ({ value: encode(c), label: sortLabel(c.label, c.kind, c.dir) }))}
      onChoose={(chosen) => {
        const choice = choices.find((c) => encode(c) === chosen);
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
