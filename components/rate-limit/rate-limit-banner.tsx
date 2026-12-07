"use client";

import { TriangleAlert, X } from "lucide-react";
import { useEffect, useState } from "react";

import { Alert, AlertDescription } from "@/components/ui/alert";
import { announceRateLimit, bannerCopy, noticeFromResponse, RATE_LIMITED_EVENT, type RateLimitNotice } from "@/lib/rate-limit/notice";

let fetchWatched = false;

/**
 * Wraps `window.fetch` once so any 429, from an API route or a Server Action, raises the banner. The response itself
 * is handed back untouched.
 */
function watchFetch() {
  if (fetchWatched || typeof window === "undefined") return;
  fetchWatched = true;
  const original = window.fetch.bind(window);
  window.fetch = async (...args: Parameters<typeof fetch>) => {
    const response = await original(...args);
    if (response.status === 429) {
      void noticeFromResponse(response).then((notice) => notice && announceRateLimit(notice));
    }
    return response;
  };
}

type Shown = { notice: RateLimitNotice; until: number };

/** A strip under the header when the person has hit a limit, counting down to when they can try again. */
export function RateLimitBanner() {
  const [shown, setShown] = useState<Shown | null>(null);
  const [now, setNow] = useState(() => Date.now());

  useEffect(() => {
    watchFetch();
    const onLimited = (event: Event) => {
      const notice = (event as CustomEvent<RateLimitNotice>).detail;
      const started = Date.now();
      setNow(started);
      setShown({ notice, until: started + (notice.retryAfter ?? 0) * 1000 });
    };
    window.addEventListener(RATE_LIMITED_EVENT, onLimited);
    return () => window.removeEventListener(RATE_LIMITED_EVENT, onLimited);
  }, []);

  const counting = shown !== null && (shown.notice.scope === "burst" || shown.notice.scope === "ai_minute");

  // A local countdown clock; it never touches the network.
  useEffect(() => {
    if (!counting) return;
    const tick = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(tick);
  }, [counting]);

  if (!shown) return null;
  const secondsLeft = Math.max(0, Math.ceil((shown.until - now) / 1000));
  if (counting && secondsLeft === 0) return null;

  return (
    <div className="px-lg pt-sm" role="status" aria-live="polite">
      <Alert className="border-amber-300 bg-amber-50 text-amber-950 pr-10">
        <TriangleAlert aria-hidden />
        <AlertDescription className="text-amber-950">{bannerCopy(shown.notice, secondsLeft)}</AlertDescription>
        <button aria-label="Dismiss" className="absolute right-2 top-1/2 -translate-y-1/2 rounded-full p-1 hover:bg-amber-100" onClick={() => setShown(null)} type="button">
          <X aria-hidden className="size-4" />
        </button>
      </Alert>
    </div>
  );
}
