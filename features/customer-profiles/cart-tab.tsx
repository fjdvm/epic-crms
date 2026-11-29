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
        <table className="w-full min-w-max whitespace-nowrap text-sm">
          <thead>
            <tr className="text-left text-xs text-muted-foreground">
              <th className="w-[40%] py-1 font-medium">Product</th>
              <th className="w-[20%] py-1 font-medium">Size</th>
              <th className="w-[15%] py-1 text-right font-medium">Qty</th>
              <th className="w-[25%] py-1 text-right font-medium">Price</th>
            </tr>
          </thead>
          <tbody>
            {cart.lines.map((l, i) => (
              <tr key={i}>
                <td className="py-1">{l.product}</td>
                <td className="py-1">{l.size}</td>
                <td className="py-1 text-right">{l.quantity}</td>
                <td className="py-1 text-right">{formatPesos(l.price)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="flex justify-between text-sm font-medium">
        <span>Cart total</span>
        <span>{formatPesos(cart.total)}</span>
      </p>
    </TabCard>
  );
}
