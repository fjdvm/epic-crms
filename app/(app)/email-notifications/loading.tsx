import { Skeleton } from "@/components/ui/skeleton";

/** The title renders as-is; the switches mirror the page's list. */
export default function Loading() {
  return (
    <div role="status" aria-label="Loading Email notifications" className="flex h-[calc(100vh-4rem)] flex-col gap-5 overflow-hidden px-8 py-7">
      <div className="shrink-0 space-y-1">
        <h1 className="text-2xl font-semibold leading-[normal] text-[#1f1a2e]">Email notifications</h1>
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
