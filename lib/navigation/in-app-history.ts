"use client";

import { useEffect, useRef } from "react";
import { usePathname } from "next/navigation";

/**
 * Whether this tab has moved between CREOMS pages since it loaded. The Back button reads it: with in-app history it
 * goes back (keeping the list's filters and page), without it (bookmark, new tab, link from an email) it opens the
 * parent page, so it never leaves CREOMS. Kept in memory only; a full reload starts over, as the history check should.
 */
let moved = false;

export function hasInAppHistory(): boolean {
  return moved;
}

/** Test hook: forget the history, as a fresh tab would. */
export function resetInAppHistory(): void {
  moved = false;
}

/** Mounted once in the app shell: the first pathname change after load means there is a CREOMS page to go back to. */
export function useTrackInAppHistory(): void {
  const pathname = usePathname();
  const first = useRef(pathname);
  useEffect(() => {
    if (pathname !== first.current) moved = true;
  }, [pathname]);
}
