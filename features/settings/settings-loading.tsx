import { Skeleton } from "@/components/ui/skeleton";

function CardSkeleton({ tall = false }: { tall?: boolean }) {
  return (
    <div data-testid="settings-card-skeleton" className="flex flex-col gap-3 rounded-xl border border-[#e6e1ee] bg-white p-5">
      <Skeleton className="h-5 w-48" />
      <Skeleton className="h-4 w-2/3" />
      <Skeleton className={tall ? "h-40 w-full" : "h-9 w-full"} />
    </div>
  );
}

/** A tab's body while it loads: its heading as-is, then the cards it shows (two to a row, or one wide card). */
export function SettingsTabLoading({ title, cards, wide = false }: { title: string; cards: number; wide?: boolean }) {
  return (
    <div role="status" aria-label={`Loading ${title}`} className="space-y-4">
      <div className="space-y-1">
        <h2 className="text-lg font-semibold text-[#1f1a2e]">{title}</h2>
        <Skeleton className="h-4 w-2/3" />
      </div>
      {wide
        ? <CardSkeleton tall />
        : <div className="grid grid-cols-2 gap-5">{Array.from({ length: cards }, (_, i) => <CardSkeleton key={i} />)}</div>}
    </div>
  );
}

/** The Email notifications tab while it loads: the switches' list. */
export function EmailSettingsLoading() {
  return (
    <div role="status" aria-label="Loading Email notifications" className="space-y-4">
      <div className="space-y-1">
        <h2 className="text-lg font-semibold text-[#1f1a2e]">Email notifications</h2>
        <Skeleton className="h-4 w-2/3" />
      </div>
      <div className="max-w-[48rem] divide-y divide-[#e6e1ee] rounded-xl border border-[#e6e1ee] bg-white">
        {[0, 1, 2, 3].map((i) => (
          <div key={i} data-testid="email-category-skeleton" className="flex items-center justify-between gap-6 px-5 py-4">
            <div className="flex-1 space-y-2"><Skeleton className="h-4 w-40" /><Skeleton className="h-4 w-2/3" /></div>
            <Skeleton className="h-6 w-11 rounded-full" />
          </div>
        ))}
      </div>
    </div>
  );
}
