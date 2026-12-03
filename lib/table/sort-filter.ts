/**
 * Sorting and filtering for tables whose rows are all in memory. Pure, so the same rules apply to every table
 * and are tested once (`tests/table-sort-filter.test.ts`). Tables paged on the server sort and filter in SQL.
 */

export type SortDirection = "asc" | "desc";

export type SortValue = string | number | Date | null | undefined;

export interface FilterOption {
  value: string;
  label: string;
}

export interface ColumnDef<Row> {
  key: string;
  label: string;
  /** Present when the column can be sorted. */
  sortValue?: (row: Row) => SortValue;
  /** How the Sort dropdown names its direction; read off the values when left out. */
  sortKind?: "priority" | "text" | "date" | "number";
  /** Present when the search box looks in this column. */
  searchText?: (row: Row) => string | null | undefined;
  /** Present when the column has a dropdown filter of fixed values. */
  filter?: {
    label: string;
    /** Leave out to list every value the rows have, A–Z. */
    options?: FilterOption[];
    value: (row: Row) => string | null | undefined;
  };
}

export interface SortState {
  key: string;
  dir: SortDirection;
}

/** A field a list can be filtered on: a table column's filter, or a card view's. */
export interface FilterField<Row> {
  key: string;
  label: string;
  /** Leave out to list every value the rows have, A–Z. */
  options?: FilterOption[];
  value: (row: Row) => string | null | undefined;
}

/** Field key → the values ticked. A missing key or an empty list means Any. */
export type FilterChoices = Record<string, readonly string[]>;

export interface FilterState {
  q: string;
  filters: FilterChoices;
}

function comparable(value: SortValue): string | number | null {
  if (value === null || value === undefined || value === "") return null;
  if (value instanceof Date) {
    const time = value.getTime();
    return Number.isNaN(time) ? null : time;
  }
  if (typeof value === "number") return Number.isNaN(value) ? null : value;
  return value.toLocaleLowerCase();
}

const collator = new Intl.Collator("en", { numeric: true, sensitivity: "base" });

/** A stable sort by one column. Empty values always go last, whichever the direction. */
export function sortRows<Row>(
  rows: readonly Row[],
  columns: readonly ColumnDef<Row>[],
  sort: SortState | null,
): Row[] {
  const column = sort && columns.find((c) => c.key === sort.key);
  if (!sort || !column?.sortValue) return [...rows];

  const read = column.sortValue;
  const sign = sort.dir === "asc" ? 1 : -1;

  return rows
    .map((row, index) => ({ row, index, value: comparable(read(row)) }))
    .sort((a, b) => {
      if (a.value === null || b.value === null) {
        if (a.value === b.value) return a.index - b.index;
        return a.value === null ? 1 : -1;
      }
      const order =
        typeof a.value === "number" && typeof b.value === "number"
          ? a.value - b.value
          : collator.compare(String(a.value), String(b.value));
      return order !== 0 ? sign * order : a.index - b.index;
    })
    .map((entry) => entry.row);
}

/** Rows matching the search (any searchable column, ignoring case) and every chosen filter. */
export function filterRows<Row>(
  rows: readonly Row[],
  columns: readonly ColumnDef<Row>[],
  state: FilterState,
): Row[] {
  const needle = state.q.trim().toLocaleLowerCase();
  const searchable = columns.filter((c) => c.searchText);
  const fields = columns.flatMap((c) => (c.filter ? [{ key: c.key, ...c.filter }] : []));
  const matches = matcher(fields, state.filters);

  return rows.filter((row) => {
    if (
      needle &&
      !searchable.some((c) => (c.searchText!(row) ?? "").toLocaleLowerCase().includes(needle))
    ) {
      return false;
    }
    return matches(row);
  });
}

/** True when the row has one of the ticked values in every field that has any ticked (OR within, AND across). */
function matcher<Row>(fields: readonly FilterField<Row>[], choices: FilterChoices): (row: Row) => boolean {
  const active = fields.filter((f) => (choices[f.key]?.length ?? 0) > 0);
  return (row) => active.every((f) => choices[f.key]!.includes(f.value(row) ?? ""));
}

/** Rows matching every ticked filter field, for lists without columns (the card views). */
export function filterByFields<Row>(rows: readonly Row[], fields: readonly FilterField<Row>[], choices: FilterChoices): Row[] {
  const matches = matcher(fields, choices);
  return rows.filter(matches);
}

/** A field's choices: its fixed options, or else every distinct value in the rows, A–Z. */
export function fieldOptions<Row>(field: Pick<FilterField<Row>, "options" | "value">, rows: readonly Row[]): FilterOption[] {
  if (field.options) return field.options;
  const seen = new Set<string>();
  for (const row of rows) {
    const value = field.value(row);
    if (value) seen.add(value);
  }
  return [...seen].sort(collator.compare).map((value) => ({ value, label: value }));
}

/** The number of values ticked across every field. */
export function countChoices(choices: FilterChoices): number {
  return Object.values(choices).reduce((n, values) => n + values.length, 0);
}

/** A column's dropdown choices: its fixed options, or else every distinct value in the rows, A–Z. */
export function filterOptions<Row>(column: ColumnDef<Row>, rows: readonly Row[]): FilterOption[] {
  if (!column.filter) return [];
  return fieldOptions(column.filter, rows);
}

/**
 * A "Priority" sort value: the rank first (lower is more urgent), then the oldest first within a rank, as one number
 * so an ascending `sortRows` does both. Times stay well under 1e13 ms, so a rank never mixes with the next.
 */
export function rankThenOldest(rank: number, at?: Date | string | number | null): number {
  const time = at === null || at === undefined ? 0 : new Date(at).getTime();
  return rank * 1e13 + (Number.isNaN(time) ? 0 : time);
}

/** The sort after clicking a column: a new column starts descending, the same column flips. */
export function nextSort(current: SortState | null, key: string): SortState {
  if (current?.key === key) return { key, dir: current.dir === "desc" ? "asc" : "desc" };
  return { key, dir: "desc" };
}
