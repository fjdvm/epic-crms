import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";

import { formatPesos } from "./format";
import { TabCard } from "./tab-card";
import type { Cart } from "./cart";
import { EmptyState } from "@/components/shared/empty-state";

export function CartTab({ cart }: { cart: Cart }) {
  if (cart.lines.length === 0) {
    return (
      <TabCard title="Cart">
        <EmptyState bare title="This customer's cart is empty." />
      </TabCard>
    );
  }

  return (
    <TabCard title="Cart">
      <div className="overflow-x-auto">
        <Table className="min-w-max whitespace-nowrap">
          <TableHeader>
            <TableRow>
              <TableHead className="w-[40%]">Product</TableHead>
              <TableHead className="w-[20%]">Size</TableHead>
              <TableHead align="right" className="w-[15%]">Qty</TableHead>
              <TableHead align="right" className="w-[25%] pr-0">Price</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {cart.lines.map((l, i) => (
              <TableRow key={i}>
                <TableCell>{l.product}</TableCell>
                <TableCell>{l.size}</TableCell>
                <TableCell align="right">{l.quantity}</TableCell>
                <TableCell align="right" className="pr-0">{formatPesos(l.price)}</TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </div>
      <p className="flex justify-between text-sm font-medium">
        <span>Cart total</span>
        <span>{formatPesos(cart.total)}</span>
      </p>
    </TabCard>
  );
}
