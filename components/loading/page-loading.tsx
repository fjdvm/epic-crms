import { Skeleton } from "@/components/ui/skeleton";

/** The skeleton shown while moving between CREOMS pages, used by every route's loading file. */
export function PageLoading() {
  return (
    <div role="status" aria-label="Loading page" className="p-md sm:p-lg space-y-md">
      <Skeleton className="h-8 w-48" />
      <Skeleton className="h-10 w-full max-w-[28rem]" />
      <div className="space-y-sm">
        {Array.from({ length: 6 }, (_, i) => (
          <Skeleton key={i} className="h-12 w-full" />
        ))}
      </div>
    </div>
  );
}
