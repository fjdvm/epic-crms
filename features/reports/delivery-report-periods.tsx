"use client";

import { createContext, Suspense, use, useContext } from "react";

import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { PeriodNavigation } from "@/features/dashboard/period-navigation";
import { PERIOD_PRESETS, type PeriodPreset } from "@/features/dashboard/period";
import { fetchPeriodJson, tracked, usePeriodStore } from "@/features/dashboard/period-store";

import type { FulfilmentReport } from "./fulfilment-report";
import { FulfilmentReportSkeleton, FulfilmentReportView } from "./fulfilment-report-view";

const ReportContext = createContext<Promise<FulfilmentReport | null> | null>(null);

/**
 * A report read, and whether it worked: an unavailable report is read again on the next click. A promise from the
 * server page arrives as a React thenable whose `then` returns nothing, so it is wrapped before chaining.
 */
function settle(report: Promise<FulfilmentReport | null>) {
  return { value: tracked(report), settled: Promise.resolve(report).then((result) => result?.ok === true, () => false) };
}

/**
 * Delivery reports switched on the client: the chosen period shows at once from the cache, the other periods are
 * prefetched once, and a click never re-renders the page or shows its skeleton.
 */
export function DeliveryReportPeriods({ preset: initial, report, children }: {
  preset: PeriodPreset;
  report: Promise<FulfilmentReport>;
  children: React.ReactNode;
}) {
  const { preset, value, select } = usePeriodStore<Promise<FulfilmentReport | null>>({
    preset: initial,
    presets: PERIOD_PRESETS,
    initialLoad: () => settle(report),
    load: (next) => settle(fetchPeriodJson<FulfilmentReport>(`/api/delivery/reports?period=${next}`)),
  });

  return (
    <PeriodNavigation preset={preset} basePath="/delivery/reports" onSelect={select}>
      <ReportContext.Provider value={value ?? null}>{children}</ReportContext.Provider>
    </PeriodNavigation>
  );
}

function Report({ report }: { report: Promise<FulfilmentReport | null> }) {
  const result = use(report);
  if (result?.ok) return <FulfilmentReportView figures={result.figures} />;

  return (
    <Alert variant="destructive">
      <AlertTitle>Delivery reports are temporarily unavailable</AlertTitle>
      <AlertDescription>CREOMS could not read the store&apos;s Orders. Reload to try again.</AlertDescription>
    </Alert>
  );
}

/** The figures for the chosen period; only they show a skeleton while a period is still loading. */
export function DeliveryReportFigures() {
  const report = useContext(ReportContext);
  if (!report) return <FulfilmentReportSkeleton />;

  return <Suspense fallback={<FulfilmentReportSkeleton />}><Report report={report} /></Suspense>;
}
