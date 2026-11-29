"use client";

import { ChevronLeft, ChevronRight } from "lucide-react";

import type { ClientPagination } from "@/components/shared/table-pagination";

/**
 * The pager pinned to the bottom of each fixed-height AI insights panel. It always shows, even on a single page, so
 * the panel never changes height when the list grows or shrinks.
 */
export function PanelPager({ label, pagination }: { label: string; pagination: ClientPagination<unknown> }) {
  const { page, totalPages, total, rangeStart, rangeEnd, goPrev, goNext } = pagination;
  return (
    <nav aria-label={label} className="flex shrink-0 items-center justify-between gap-2 border-t border-[#f0edf4] pt-3 text-xs text-[#71717a]">
      <span className="tabular-nums">{total === 0 ? "0 of 0" : `${rangeStart}–${rangeEnd} of ${total}`}</span>
      <div className="flex items-center gap-1">
        <button type="button" aria-label="Previous page" disabled={page <= 1} onClick={goPrev}
          className="rounded-lg p-1.5 text-[#52525b] hover:bg-[#f5f0fa] disabled:opacity-40 disabled:hover:bg-transparent">
          <ChevronLeft className="size-4" aria-hidden />
        </button>
        <span className="tabular-nums">Page {page} of {totalPages}</span>
        <button type="button" aria-label="Next page" disabled={page >= totalPages} onClick={goNext}
          className="rounded-lg p-1.5 text-[#52525b] hover:bg-[#f5f0fa] disabled:opacity-40 disabled:hover:bg-transparent">
          <ChevronRight className="size-4" aria-hidden />
        </button>
      </div>
    </nav>
  );
}
