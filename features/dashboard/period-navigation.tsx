"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { createContext, useContext, useOptimistic, useState } from "react";
import { useTrackedTransition } from "@/hooks/use-loading-bar";

import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { toggleVariants } from "@/components/ui/toggle-variants";

import { rangeKey, rangeProblem, splitPeriodKey } from "./period";

interface PeriodState {
  preset: string;
  select: (preset: string) => void;
  basePath: string;
}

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
    ? { preset, select: onSelect, basePath }
    : { preset: optimistic, select, basePath };

  return <PeriodContext.Provider value={value}>{children}</PeriodContext.Provider>;
}

/**
 * The period as a From–To date range (owner's request, 2026-12-12), both dates included, in Philippine time. A
 * complete, valid pick switches the period at once; a bad one says why and keeps the current figures. Printable
 * reports live in Settings › Reports (2026-12-08), so the pages have no Export button.
 */
export function PeriodPicker() {
  const { preset, select } = usePeriod();
  const current = splitPeriodKey(preset);
  const [shown, setShown] = useState(preset);
  const [from, setFrom] = useState(current?.from ?? "");
  const [to, setTo] = useState(current?.to ?? "");
  // Back, forward or a link moved the period: show its dates.
  if (shown !== preset) {
    setShown(preset);
    setFrom(current?.from ?? "");
    setTo(current?.to ?? "");
  }
  const now = new Date();
  const today = new Date(now.getTime() + 8 * 3_600_000).toISOString().slice(0, 10);
  const problem = from || to ? rangeProblem(from, to, now) : null;

  const change = (nextFrom: string, nextTo: string) => {
    setFrom(nextFrom);
    setTo(nextTo);
    const key = rangeKey(nextFrom, nextTo);
    if (!rangeProblem(nextFrom, nextTo, new Date()) && key !== preset) select(key);
  };

  return (
    <div role="group" aria-label="Period" className="flex shrink-0 flex-col items-end gap-1">
      <div className="flex items-center gap-2">
        <Label htmlFor="period-from" className="text-[13px] font-medium text-[#6e6680]">From</Label>
        <Input id="period-from" type="date" value={from} max={to || today} aria-invalid={problem ? true : undefined}
          onChange={(event) => change(event.target.value, to)} className="h-9 w-40" />
        <Label htmlFor="period-to" className="text-[13px] font-medium text-[#6e6680]">To</Label>
        <Input id="period-to" type="date" value={to} min={from || undefined} max={today} aria-invalid={problem ? true : undefined}
          onChange={(event) => change(from, event.target.value)} className="h-9 w-40" />
      </div>
      {problem ? <p role="alert" className="text-xs text-destructive">{problem}</p> : null}
    </div>
  );
}

/** The From–To picker's loading shape, sized to match so nothing shifts. */
export function PeriodPickerSkeleton() {
  return (
    <div aria-hidden className="flex shrink-0 items-center gap-2">
      <span className="text-[13px] font-medium text-[#6e6680]">From</span>
      <span className="h-9 w-40 rounded-md border border-[#e4e4e7] bg-white" />
      <span className="text-[13px] font-medium text-[#6e6680]">To</span>
      <span className="h-9 w-40 rounded-md border border-[#e4e4e7] bg-white" />
    </div>
  );
}

/**
 * Fixed choices for a page that cannot take any date range: AI insights reads the morning's stored 7- and 30-day
 * runs, so it keeps two choices. Links, so they prefetch and open in a new tab.
 */
export function PeriodChoices({ presets, labels }: { presets: readonly string[]; labels: Record<string, string> }) {
  const { preset, select, basePath } = usePeriod();

  return (
    <nav aria-label="Period" className="flex shrink-0 flex-nowrap gap-2">
      {presets.map((p) => (
        <Link
          key={p}
          href={`${basePath}?period=${p}`}
          aria-current={p === preset ? "true" : undefined}
          data-state={p === preset ? "on" : "off"}
          onClick={(event) => {
            if (event.metaKey || event.ctrlKey || event.shiftKey || event.button !== 0) return;
            event.preventDefault();
            select(p);
          }}
          className={toggleVariants({ variant: "chip" })}
        >
          {labels[p]}
        </Link>
      ))}
    </nav>
  );
}
