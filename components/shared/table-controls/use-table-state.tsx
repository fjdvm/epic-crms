"use client";

import { useMemo, useState } from "react";

import {
  filterOptions,
  filterRows,
  nextSort,
  sortRows,
  type ColumnDef,
  type FilterChoices,
  type SortState,
} from "@/lib/table/sort-filter";
import { SearchX } from "lucide-react";

import { EmptyState } from "@/components/shared/empty-state";

import { ariaSort, SortHeader } from "./sort-header";
import { FilterMenu } from "./filter-menu";
import { SortMenu } from "./sort-menu";
import { ClearFilters, ListToolbar, SearchBox, ToolbarRow } from "./table-toolbar";

const NO_SORTS: readonly never[] = [];

export interface TableState<Row> {
  /** The rows after search, filters and sort. */
  rows: Row[];
  /** How many rows there are before search and filters. */
  total: number;
  sort: SortState | null;
  sortBy: (key: string) => void;
  setSort: (sort: SortState | null) => void;
  /** The sort the table opens with, which the Sort menu marks as the default. */
  defaultSort: SortState | null;
  /** Sort-only definitions, such as Priority, that have no column heading. */
  sorts: readonly ColumnDef<Row>[];
  /** What the search box shows; it applies as it is typed. */
  query: string;
  setQuery: (value: string) => void;
  /** Column key → the values ticked in the Filter menu. */
  filters: FilterChoices;
  setFilter: (key: string, values: readonly string[]) => void;
  filtered: boolean;
  clear: () => void;
  columns: readonly ColumnDef<Row>[];
  source: readonly Row[];
  /** The sort the Sort dropdown's Newest and Oldest use. */
  dateKey?: string;
}

/**
 * Sort, search and filter for a table whose rows are all in memory. Nothing goes to the server, so every
 * change, each keystroke included, shows in the same frame.
 */
export function useTableState<Row>(
  source: readonly Row[],
  columns: readonly ColumnDef<Row>[],
  options: {
    initialSort?: SortState | null;
    initialQuery?: string;
    sorts?: readonly ColumnDef<Row>[];
    /** The sort the Sort dropdown's Newest and Oldest use; the first date column when left out. */
    dateKey?: string;
  } = {},
): TableState<Row> {
  const sorts = options.sorts ?? NO_SORTS;
  const defaultSort = options.initialSort ?? null;
  const [sort, setSort] = useState<SortState | null>(defaultSort);
  const [query, setQuery] = useState(options.initialQuery ?? "");
  const [filters, setFilters] = useState<FilterChoices>({});

  const rows = useMemo(
    () => sortRows(filterRows(source, columns, { q: query, filters }), [...sorts, ...columns], sort),
    [source, columns, sorts, query, filters, sort],
  );

  return {
    rows,
    total: source.length,
    sort,
    sortBy: (key) => setSort((current) => nextSort(current, key)),
    setSort,
    defaultSort,
    sorts,
    query,
    setQuery,
    filters,
    setFilter: (key, values) =>
      setFilters((current) => {
        const next = { ...current };
        if (values.length === 0) delete next[key];
        else next[key] = values;
        return next;
      }),
    filtered: Boolean(query.trim()) || Object.keys(filters).length > 0,
    clear: () => {
      setQuery("");
      setFilters({});
    },
    columns,
    source,
    dateKey: options.dateKey,
  };
}

/**
 * The filter dropdowns for a `useTableState` table: one per filterable column. Their Clear is the toolbar's
 * (`TableToolbar`), which also empties the search; standing alone (beside tabs) they bring their own.
 */
export function TableFilterMenu<Row>({ state, clear = true }: { state: TableState<Row>; clear?: boolean }) {
  const columns = state.columns.filter((c) => c.filter);
  if (columns.length === 0) return null;
  return (
    <FilterMenu
      clear={clear}
      groups={columns.map((c) => ({
        key: c.key,
        label: c.filter!.label,
        options: filterOptions(c, state.source),
        selected: state.filters[c.key] ?? [],
      }))}
      onChange={(key, values) => state.setFilter(key, values)}
      onClear={() => columns.forEach((c) => state.setFilter(c.key, []))}
    />
  );
}

/**
 * The Sort menu for a `useTableState` table: Newest, Priority and Oldest, read off its sort-only definitions and
 * sortable columns (which it also needs to name a column heading's sort on the button).
 */
export function TableSortMenu<Row>({ state }: { state: TableState<Row> }) {
  const options = [...state.sorts, ...state.columns]
    .filter((c) => c.sortValue)
    .map((c) => ({ key: c.key, label: c.label, kind: c.sortKind, sortValue: c.sortValue }));
  return <SortMenu options={options} rows={state.source} value={state.sort} defaultSort={state.defaultSort} onChange={state.setSort} dateKey={state.dateKey} />;
}

/**
 * Search, the Filter menu, and Clear filters, for a table run by `useTableState`. Pass `menu={false}` when the
 * page shows `TableFilterMenu` elsewhere (beside its tabs).
 */
export function TableToolbar<Row>({
  state,
  label,
  searchLabel,
  placeholder,
  menu = true,
  split = false,
  children,
}: {
  state: TableState<Row>;
  label: string;
  searchLabel: string;
  placeholder: string;
  menu?: boolean;
  /** The list pages' layout (`ListToolbar`): search on the left, filters and Sort on the right, above the tabs. */
  split?: boolean;
  /** Extra controls placed after the filters. */
  children?: React.ReactNode;
}) {
  const searchable = state.columns.some((c) => c.searchText);

  if (split) {
    return (
      <ListToolbar
        label={label}
        search={searchable && (
          <SearchBox label={searchLabel} placeholder={placeholder} value={state.query} onChange={state.setQuery} className="max-w-none" />
        )}
      >
        {menu && <TableFilterMenu state={state} clear={false} />}
        {menu && <TableSortMenu state={state} />}
        {children}
        {state.filtered && <ClearFilters onClear={state.clear} />}
      </ListToolbar>
    );
  }

  return (
    <ToolbarRow label={label}>
      {searchable && (
        <SearchBox label={searchLabel} placeholder={placeholder} value={state.query} onChange={state.setQuery} />
      )}
      {menu && <TableFilterMenu state={state} clear={false} />}
      {menu && <TableSortMenu state={state} />}
      {children}
      {state.filtered && <ClearFilters onClear={state.clear} />}
    </ToolbarRow>
  );
}

/** A heading for a column of a `useTableState` table: sortable when the column has a `sortValue`. */
export function StateSortHeader<Row>({
  state,
  columnKey,
  align,
  className,
}: {
  state: TableState<Row>;
  columnKey: string;
  align?: "left" | "right";
  className?: string;
}) {
  const column = state.columns.find((c) => c.key === columnKey);
  if (!column) return null;
  if (!column.sortValue) return <span className={className}>{column.label}</span>;

  const active = state.sort?.key === columnKey;

  return (
    <SortHeader
      label={column.label}
      active={active}
      direction={active ? state.sort!.dir : undefined}
      onSort={() => state.sortBy(columnKey)}
      align={align}
      className={className}
    />
  );
}

/** `aria-sort` for a `useTableState` column heading cell. */
export function stateAriaSort<Row>(state: TableState<Row>, columnKey: string) {
  const column = state.columns.find((c) => c.key === columnKey);
  if (!column?.sortValue) return undefined;
  const active = state.sort?.key === columnKey;
  return ariaSort(active, active ? state.sort!.dir : undefined);
}

/** The line under a filtered table with no matches. */
export function NoMatches({
  noun,
  onClear,
  className,
}: {
  noun: string;
  onClear: () => void;
  className?: string;
}) {
  return (
    <EmptyState
      bare
      icon={SearchX}
      className={className}
      title={`No ${noun} match.`}
      description="Try other words or fewer filters."
      action={<button type="button" onClick={onClear} className="cursor-pointer font-medium text-[#5b2a86]">Clear filters</button>}
    />
  );
}
