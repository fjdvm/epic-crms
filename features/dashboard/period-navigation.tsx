"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { createContext, useContext, useOptimistic } from "react";
import { useTrackedTransition } from "@/hooks/use-loading-bar";

import { toggleVariants } from "@/components/ui/toggle-variants";
import { cn } from "@/lib/utils";

import { DashboardExportButton } from "./export-button";
import { PERIOD_LABELS, PERIOD_PRESETS, type PeriodPreset } from "./period";

interface PeriodState {
  preset: string;
  select: (preset: string) => void;
  basePath: string;
}

/** Period links look like the shadcn chip toggles but stay links, so they prefetch and open in a new tab. */
const CHIP = cn(toggleVariants({ variant: "chip" }));

const PeriodContext = createContext<PeriodState | null>(null);

function usePeriod() {
  const state = useContext(PeriodContext);
  if (!state) throw new Error("Period controls must sit inside PeriodNavigation");

  return state;
}

/** Highlight the chosen period immediately; let navigation reuse cached figures without forcing skeletons. */
export function PeriodNavigation({
  preset, basePath = "/dashboard", children,
}: { preset: string; basePath?: string; children: React.ReactNode }) {
  const router = useRouter();
  const [, startTransition] = useTrackedTransition();
  const [optimistic, setOptimistic] = useOptimistic(preset);

  const select = (next: string) => {
    startTransition(async () => {
      setOptimistic(next);
      await router.push(`${basePath}?period=${next}`);
    });
  };

  return <PeriodContext.Provider value={{ preset: optimistic, select, basePath }}>{children}</PeriodContext.Provider>;
}

/**
 * Defaults to the Dashboard's periods and the Dashboard PDF; a page with its own set passes `presets` and `labels`, and
 * its own PDF as `exportPath` (called with `?period=` the chosen period) and `exportLabel`.
 * `prefetch={false}` leaves the chips on Next's default: only the loading skeleton is prefetched, so a page whose
 * data comes from a rate-limited service (Transactions reads Xendit) is read once per visit, not once per chip.
 */
export function PeriodPicker({
  exportable = true, presets = PERIOD_PRESETS, labels = PERIOD_LABELS, prefetch = true, exportPath, exportLabel,
}: {
  exportable?: boolean; presets?: readonly string[]; labels?: Record<string, string>; prefetch?: boolean;
  exportPath?: string; exportLabel?: string;
} = {}) {
  const { preset, select, basePath } = usePeriod();

  return (
    <>
      <nav aria-label="Period" className="flex shrink-0 flex-nowrap gap-2">
        {presets.map((p) => (
          <Link
            key={p}
            href={`${basePath}?period=${p}`}
            prefetch={prefetch || undefined}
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
      {exportable && (
        <DashboardExportButton period={preset as PeriodPreset} label={exportLabel}
          endpoint={exportPath && `${exportPath}?period=${encodeURIComponent(preset)}`} />
      )}
    </>
  );
}
