import { TableHead } from "@/components/ui/table";

import { StateSortHeader, stateAriaSort, type TableState } from "./use-table-state";

/** A header cell that sorts its column, with `aria-sort`, in the shared table look. */
export function SortableHead<Row>({ state, columnKey, align = "left", className }: {
  state: TableState<Row>; columnKey: string; align?: "left" | "right"; className?: string;
}) {
  return (
    <TableHead align={align} aria-sort={stateAriaSort(state, columnKey)} className={className}>
      <StateSortHeader state={state} columnKey={columnKey} align={align} />
    </TableHead>
  );
}
