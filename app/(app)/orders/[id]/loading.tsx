import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { BackButton } from "@/components/shared/back-button";
import { Skeleton } from "@/components/ui/skeleton";
import { CARD, CARD_TITLE } from "@/features/tickets/ticket-detail";

/** Static chrome renders as-is; only the Order's own data is skeleton. */
export default function Loading() {
  return (
    <div
      role="status"
      aria-label="Loading Order"
      className="flex h-[calc(100vh-4rem)] flex-col gap-5 overflow-hidden px-8 py-7"
    >
      <div className="shrink-0 space-y-2">
        <BackButton href="/orders" label="Orders" />
        <div className="space-y-2">
          <div className="flex flex-wrap items-center gap-3">
            <h1 className="flex items-center gap-2 text-2xl font-semibold leading-[normal] text-[#1f1a2e]">
              Order <Skeleton className="h-7 w-16" />
            </h1>
            <Skeleton className="h-6 w-24" />
          </div>
          <Skeleton className="h-4 w-72" />
        </div>
      </div>

      <section className={`${CARD} shrink-0`}>
        <h2 className={CARD_TITLE}>Order status</h2>
        <Skeleton className="h-10 w-full" />
      </section>

      <div className="grid min-h-0 flex-1 grid-cols-[minmax(0,1.6fr)_minmax(0,1fr)] grid-rows-[minmax(0,1fr)] gap-5">
        <div data-testid="loading-column" className="min-h-0 space-y-5 overflow-hidden">
          <section className={CARD}>
            <h2 className={CARD_TITLE}>Items</h2>
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Product</TableHead>
                  <TableHead>Size</TableHead>
                  <TableHead align="right">Qty</TableHead>
                  <TableHead className="pl-4">Stock</TableHead>
                  <TableHead align="right" className="pr-0">Price</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {Array.from({ length: 2 }, (_, i) => (
                  <TableRow key={i}>
                    <TableCell><Skeleton className="h-4 w-40" /></TableCell>
                    <TableCell><Skeleton className="h-4 w-20" /></TableCell>
                    <TableCell><Skeleton className="ml-auto h-4 w-6" /></TableCell>
                    <TableCell className="pl-4"><Skeleton className="h-5 w-24 rounded-full" /></TableCell>
                    <TableCell className="pr-0"><Skeleton className="ml-auto h-4 w-16" /></TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
            <dl className="ml-auto w-full max-w-[20rem] space-y-1 text-sm text-[#1f1a2e]">
              {["Subtotal", "Delivery fee", "Total"].map((label) => (
                <div key={label} className="flex justify-between">
                  <dt className="text-[#6e6680]">{label}</dt>
                  <dd><Skeleton className="h-4 w-16" /></dd>
                </div>
              ))}
            </dl>
          </section>

          <section className={CARD}>
            <div className="flex items-center justify-between">
              <h2 className={CARD_TITLE}>Payment</h2>
              <Skeleton className="h-6 w-16 rounded-full" />
            </div>
            <dl className="space-y-1 text-sm text-[#1f1a2e]">
              {["Method", "Amount", "Online payment"].map((label) => (
                <div key={label} className="flex justify-between">
                  <dt className="text-[#6e6680]">{label}</dt>
                  <dd><Skeleton className="h-4 w-28" /></dd>
                </div>
              ))}
            </dl>
          </section>

          <section className={CARD}>
            <Skeleton className="h-5 w-24" />
            <Skeleton className="h-4 w-2/3" />
          </section>
        </div>

        <div data-testid="loading-column" className="min-h-0 space-y-5 overflow-hidden">
          <section className={CARD}>
            <h2 className={CARD_TITLE}>Customer</h2>
            <Skeleton className="h-4 w-32" />
            <p className="mt-2 text-xs text-[#6e6680]">Senior/PWD</p>
            <Skeleton className="h-4 w-24" />
          </section>
          <section className={CARD}>
            <h2 className={CARD_TITLE}>Delivery address</h2>
            <Skeleton className="h-4 w-full" />
            <Skeleton className="h-4 w-1/2" />
          </section>
          <section className={CARD}>
            <Skeleton className="h-5 w-24" />
            {Array.from({ length: 3 }, (_, i) => (
              <div key={i} className="flex justify-between">
                <Skeleton className="h-4 w-20" />
                <Skeleton className="h-4 w-24" />
              </div>
            ))}
          </section>
        </div>
      </div>
    </div>
  );
}
