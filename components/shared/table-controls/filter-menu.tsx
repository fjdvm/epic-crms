"use client";

import { useState } from "react";

import {
  countChoices,
  fieldOptions,
  type FilterChoices,
  type FilterField,
  type FilterOption,
} from "@/lib/table/sort-filter";

import { ClearFilters } from "./table-toolbar";
import { ViewDropdown } from "./view-dropdown";

export interface FilterGroup {
  key: string;
  label: string;
  options: FilterOption[];
  /** The value chosen; empty means All. */
  selected: readonly string[];
}

/** The row value for "no filter" on a field's dropdown. */
const ALL = "";

/**
 * The filters for every table and card view: one "Field: All ⌄" dropdown per field (the HRMS look), each a flat
 * list with "All" first and a check on the chosen value. One value per field; fields combine (AND). "Clear filters"
 * shows while any is set, unless the page already has one (`clear={false}`).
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
  const active = shown.some((g) => g.selected.length > 0);

  return (
    <>
      {shown.map((group) => {
        // A value the address names that no row has stays listed, so it can be seen and cleared.
        const extra = group.selected.filter((v) => !group.options.some((o) => o.value === v));
        const options = [...extra.map((value) => ({ value, label: value })), ...group.options];
        const chosen = group.selected[0] ?? ALL;
        return (
          <ViewDropdown
            key={group.key}
            label={group.label}
            value={chosen}
            changed={chosen !== ALL}
            options={[{ value: ALL, label: "All" }, ...options]}
            onChoose={(value) => onChange(group.key, value === ALL ? [] : [value])}
          />
        );
      })}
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
