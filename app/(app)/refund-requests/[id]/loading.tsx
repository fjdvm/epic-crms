import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { BackButton } from "@/components/shared/back-button";
import { Skeleton } from "@/components/ui/skeleton";
import { CARD, CARD_TITLE } from "@/features/tickets/ticket-detail";

/** Label rows with their values still loading, laid out as the page's `Row`s. */
function Rows({ labels }: { labels: string[] }) {
  return (
    <dl className="space-y-2 text-sm text-[#1f1a2e]">
      {labels.map((label) => (
        <div key={label} className="flex justify-between gap-4">
          <dt className="text-[#6e6680]">{label}</dt>
          <dd><Skeleton className="h-4 w-28" /></dd>
        </div>
      ))}
    </dl>
  );
}

/** Static chrome renders as-is; only the Return's own data is skeleton. The two columns match the page, so nothing moves when it arrives. */
export default function Loading() {
  return (
    <div
      role="status"
      aria-label="Loading Return"
      className="flex h-[calc(100vh-4rem)] flex-col gap-5 overflow-hidden px-8 py-7"
    >
      <div className="shrink-0 space-y-2">
        <BackButton href="/refund-requests" label="Refund requests" />
        <div className="space-y-2">
          <div className="flex flex-wrap items-center gap-3">
            <Skeleton className="h-8 w-28" />
            <Skeleton className="h-6 w-24" />
          </div>
          <Skeleton className="h-4 w-72" />
        </div>
      </div>

      <div className="grid min-h-0 flex-1 grid-cols-[minmax(0,1.6fr)_minmax(0,1fr)] grid-rows-[minmax(0,1fr)] gap-5">
        <div data-testid="loading-column" className="min-h-0 space-y-5 overflow-hidden pr-1 [scrollbar-gutter:stable]">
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
                    <TableCell><Skeleton className="h-4 w-24" /></TableCell>
                    <TableCell><Skeleton className="ml-auto h-4 w-6" /></TableCell>
                    <TableCell className="pr-0"><Skeleton className="ml-auto h-4 w-16" /></TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
            <dl className="ml-auto w-full max-w-[20rem] space-y-1 text-sm text-[#1f1a2e]">
              {["Items", "Delivery fee", "Refund amount"].map((label) => (
                <div key={label} className="flex justify-between">
                  <dt className="text-[#6e6680]">{label}</dt>
                  <dd><Skeleton className="h-4 w-16" /></dd>
                </div>
              ))}
            </dl>
          </section>

          <section className={CARD}>
            <h2 className={CARD_TITLE}>Reason</h2>
            <Rows labels={["Reason", "Resolution", "Goods", "Refund window"]} />
            <Skeleton className="h-10 w-full rounded-lg" />
          </section>

          <section className={CARD}>
            <h2 className={CARD_TITLE}>Evidence</h2>
            <div className="grid grid-cols-3 gap-4">
              {["Defect image", "Video", "Delivery photo"].map((label) => (
                <div key={label} className="space-y-1.5">
                  <p className="text-xs font-medium text-[#6e6680]">{label}</p>
                  <Skeleton className="h-40 w-full rounded-md" />
                </div>
              ))}
            </div>
          </section>
        </div>

        <div data-testid="loading-column" className="min-h-0 space-y-5 overflow-hidden pr-1 [scrollbar-gutter:stable]">
          <section className={CARD}>
            <h2 className={CARD_TITLE}>Lot codes</h2>
            {[0, 1].map((row) => (
              <div key={row} className="space-y-2 rounded-lg border border-[#e6e1ee] p-3">
                <div className="flex items-center justify-between gap-3">
                  <Skeleton className="h-4 w-40" />
                  <Skeleton className="h-5 w-24 rounded-full" />
                </div>
                <Skeleton className="h-6 w-32 rounded-md" />
              </div>
            ))}
          </section>
          <section className={CARD}>
            <h2 className={CARD_TITLE}>Order</h2>
            <Rows labels={["Payment method", "Customer"]} />
          </section>
          <section className={CARD}>
            <h2 className={CARD_TITLE}>Refund destination</h2>
            <Rows labels={["Method", "Account name", "Account number"]} />
          </section>
          <section className={CARD}>
            <h2 className={CARD_TITLE}>History</h2>
            {Array.from({ length: 3 }, (_, i) => (
              <div key={i} className="space-y-1">
                <Skeleton className="h-4 w-28" />
                <Skeleton className="h-3 w-48" />
              </div>
            ))}
          </section>
        </div>
      </div>
    </div>
  );
}
