import { Star } from "lucide-react";

import { cn } from "@/lib/utils";

/** A Customer's rating as that many yellow stars (2 / 5 shows two stars); the count is read out for screen readers. */
export function StarRating({ rating, className }: { rating: number; className?: string }) {
  const stars = Math.max(0, Math.min(5, Math.round(rating)));
  return (
    <span role="img" aria-label={`${stars} out of 5 stars`} title={`${stars} / 5`} className={cn("inline-flex items-center gap-0.5", className)}>
      {Array.from({ length: stars }, (_, i) => (
        <Star key={i} aria-hidden className="size-4 fill-[#f5b301] text-[#f5b301]" />
      ))}
    </span>
  );
}
