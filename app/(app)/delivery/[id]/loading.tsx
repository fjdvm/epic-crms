import { BackButton } from "@/components/shared/back-button";
import { Skeleton } from "@/components/ui/skeleton";
import { CARD, CARD_TITLE } from "@/features/tickets/ticket-detail";

/** Static chrome renders as-is; the map and the delivery's own data are skeleton. */
export default function Loading() {
  return (
    <div role="status" aria-label="Loading delivery" className="flex h-[calc(100vh-4rem)] flex-col gap-5 overflow-hidden px-8 py-7">
      <div className="shrink-0 space-y-2">
        <BackButton href="/delivery" label="Delivery" />
        <h1 className="flex items-center gap-2 text-2xl font-semibold leading-[normal] text-[#1f1a2e]">
          Delivery of Order <Skeleton className="h-7 w-16" />
        </h1>
        <Skeleton className="h-4 w-40" />
      </div>
      <div className="grid min-h-0 flex-1 grid-cols-[minmax(0,3fr)_minmax(340px,2fr)] gap-5">
        <Skeleton className="h-full min-h-[320px] w-full rounded-xl" />
        <div className="space-y-5">
          {["Progress", "Courier", "Proof of delivery"].map((title) => (
            <section key={title} className={CARD}>
              <h2 className={CARD_TITLE}>{title}</h2>
              <Skeleton className="h-4 w-3/4" />
              <Skeleton className="h-4 w-1/2" />
            </section>
          ))}
        </div>
      </div>
    </div>
  );
}
