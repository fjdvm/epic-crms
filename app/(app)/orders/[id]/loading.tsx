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

      <div className="grid min-h-0 flex-1 grid-cols-[minmax(0,1.1fr)_minmax(0,1.25fr)_minmax(0,0.85fr)] grid-rows-[minmax(0,1fr)] gap-5">
        <div className="min-h-0 space-y-5 overflow-hidden">
          <section className={CARD}>
            <h2 className={CARD_TITLE}>Items</h2>
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Product</TableHead>
                  <TableHead>Size</TableHead>
                  <TableHead align="right">Qty</TableHead>
                  <TableHead align="right" className="pr-0">Price</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {Array.from({ length: 2 }, (_, i) => (
                  <TableRow key={i}>
                    <TableCell><Skeleton className="h-4 w-40" /></TableCell>
                    <TableCell><Skeleton className="h-4 w-10" /></TableCell>
                    <TableCell><Skeleton className="ml-auto h-4 w-6" /></TableCell>
                    <TableCell className="pr-0"><Skeleton className="ml-auto h-4 w-16" /></TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
            <dl className="ml-auto w-full max-w-[20rem] space-y-1 text-sm text-[#1f1a2e]">
              {["Subtotal", "Total"].map((label) => (
                <div key={label} className="flex justify-between">
                  <dt className="text-[#6e6680]">{label}</dt>
                  <dd><Skeleton className="h-4 w-16" /></dd>
                </div>
              ))}
            </dl>
          </section>
          <section className={CARD}>
            <Skeleton className="h-5 w-32" />
            <Skeleton className="h-4 w-3/4" />
          </section>
        </div>

        <div className="min-h-0 space-y-5 overflow-hidden">
          <section className={CARD}>
            <div className="flex items-center justify-between">
              <h2 className={CARD_TITLE}>Payment</h2>
              <Skeleton className="h-6 w-20" />
            </div>
            <dl className="space-y-1 text-sm text-[#1f1a2e]">
              {["Method", "Amount"].map((label) => (
                <div key={label} className="flex justify-between">
                  <dt className="text-[#6e6680]">{label}</dt>
                  <dd><Skeleton className="h-4 w-20" /></dd>
                </div>
              ))}
            </dl>
          </section>
        </div>

        <div className="min-h-0 space-y-5 overflow-hidden">
          <section className={CARD}>
            <h2 className={CARD_TITLE}>Customer</h2>
            <Skeleton className="h-4 w-32" />
          </section>
        </div>
      </div>
    </div>
  );
}
