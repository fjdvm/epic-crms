"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { createContext, useContext, useOptimistic } from "react";
import { useTrackedTransition } from "@/hooks/use-loading-bar";

import { toggleVariants } from "@/components/ui/toggle-variants";
import { cn } from "@/lib/utils";

import { PERIOD_LABELS, PERIOD_PRESETS } from "./period";

interface PeriodState {
  preset: string;
  select: (preset: string) => void;
  basePath: string;
  /** The caller switches periods on the client, so the chips need no server prefetch. */
  client: boolean;
}

/** Period links look like the shadcn chip toggles but stay links, so they prefetch and open in a new tab. */
const CHIP = cn(toggleVariants({ variant: "chip" }));

const PeriodContext = createContext<PeriodState | null>(null);

function usePeriod() {
  const state = useContext(PeriodContext);
  if (!state) throw new Error("Period controls must sit inside PeriodNavigation");

  return state;
}

/**
 * Highlight the chosen period immediately. With `onSelect` the caller switches the period on the client (the Summary
 * and Delivery reports); without it, navigation reuses cached figures without forcing skeletons.
 */
export function PeriodNavigation({
  preset, basePath = "/dashboard", onSelect, children,
}: { preset: string; basePath?: string; onSelect?: (preset: string) => void; children: React.ReactNode }) {
  const router = useRouter();
  const [, startTransition] = useTrackedTransition();
  const [optimistic, setOptimistic] = useOptimistic(preset);

  const select = (next: string) => {
    startTransition(async () => {
      setOptimistic(next);
      await router.push(`${basePath}?period=${next}`);
    });
  };

  const value = onSelect
    ? { preset, select: onSelect, basePath, client: true }
    : { preset: optimistic, select, basePath, client: false };

  return <PeriodContext.Provider value={value}>{children}</PeriodContext.Provider>;
}

/**
 * Defaults to the Dashboard's periods; a page with its own set passes `presets` and `labels`. Printable reports live in
 * Settings › Reports (2026-12-08), so the pages have no Export button.
 * `prefetch={false}` leaves the chips on Next's default: only the loading skeleton is prefetched, so a page whose
 * data comes from a rate-limited service (Transactions reads Xendit) is read once per visit, not once per chip.
 */
export function PeriodPicker({
  presets = PERIOD_PRESETS, labels = PERIOD_LABELS, prefetch = true,
}: {
  presets?: readonly string[]; labels?: Record<string, string>; prefetch?: boolean;
} = {}) {
  const { preset, select, basePath, client } = usePeriod();

  return (
    <>
      <nav aria-label="Period" className="flex shrink-0 flex-nowrap gap-2">
        {presets.map((p) => (
          <Link
            key={p}
            href={`${basePath}?period=${p}`}
            prefetch={client ? false : prefetch || undefined}
            aria-current={p === preset ? "true" : undefined}
            data-state={p === preset ? "on" : "off"}
            onClick={(event) => {
              if (event.metaKey || event.ctrlKey || event.shiftKey || event.button !== 0) return;
              event.preventDefault();
              select(p);
            }}
            className={CHIP}
          >
            {labels[p]}
          </Link>
        ))}
      </nav>
    </>
  );
}
